// -----------------------------------------------------------------------------
// The purifiers: one link per configured purifier (address, token, UDP
// client), one record per purifier seen (keyed on its MAC address). Reads them
// on its own timer, publishes discovery and changed states, sends the
// commands, runs the boosts and fires the maintenance trigger.
// -----------------------------------------------------------------------------

import { GladysApiError, createLogger } from '@gladysassistant/integration-sdk';
import { normalizeConfig } from './config.js';
import {
  FEATURE_KEYS,
  UnsupportedError,
  applyCommand,
  buildDevice,
  commandFor,
  deviceIdOf,
  deviceIds,
  deviceName,
  deviceValues,
  featureSpecs,
  readingsOf,
} from './devices.js';
import { ProblemLog } from './problems.js';
import { MODES, SPEEDS } from './rabbit/protocol.js';
import { RabbitClient } from './rabbit/client.js';
import {
  ACTION_TEXT,
  ActionFailure,
  CONNECTION_TEXT,
  MAINTENANCE_TEXT,
  maintenanceMessage,
  unreachableMessage,
} from './texts.js';

const logger = createLogger({ name: 'rabbit-air' });

export const WIDGET_KEY = 'purifier';
export const TRIGGER = 'maintenance_needed';
export const BOOST_ACTION = 'boost';
export const BOOST_MINUTES = { min: 5, max: 240, default: 30 };

export const HUB_TIMINGS = {
  // Unchanged values are published again after this long (Gladys shows "no
  // recent value" after 48 h).
  heartbeatMs: 6 * 3600 * 1000,
  // The purifier applies a command within its one-second cycle: read it
  // again after this long (Home Assistant waits 2 s too).
  settleMs: 2000,
};

const STRUCTURE = (state) =>
  JSON.stringify(
    featureSpecs(state ?? {}, 'en').map((spec) => [spec.key, spec.supported_options?.length]),
  );

const describe = (err) => err?.message ?? String(err);
const isGladysFailure = (err) => err instanceof GladysApiError || err?.name === 'GladysApiError';

export class RabbitHub {
  /**
   * @param {object} options
   * @param {object} options.gladys GladysIntegration (or the SDK's fake)
   * @param {object} options.store persistence (src/store.js)
   * @param {(link: object) => RabbitClient} [options.createClient] client factory (tests)
   * @param {boolean} [options.timers] periodic timers (off in tests)
   * @param {object} [options.timings] HUB_TIMINGS overrides
   * @param {() => number} [options.now] wall clock in ms (tests)
   */
  constructor({ gladys, store, createClient, timers = true, timings, now } = {}) {
    this.gladys = gladys;
    this.store = store;
    this.createClient = createClient ?? ((link) => new RabbitClient(link));
    this.timersEnabled = timers;
    this.timings = { ...HUB_TIMINGS, ...timings };
    this.now = now ?? (() => Date.now());
    this.config = normalizeConfig({});
    /** @type {Map<string, object>} purifiers, by device id (MAC address) */
    this.records = new Map();
    /** @type {Map<string, object>} one link per configured purifier, by "host:port" */
    this.links = new Map();
    /** @type {Map<string, object>} running boosts, by device id */
    this.boosts = new Map();
    this.pending = new Set();
    this.pollTimer = null;
    this.polling = null;
    this.stopped = false;
    this.problems = new ProblemLog(logger);
  }

  // --- Lifecycle -------------------------------------------------------------

  async start(config) {
    this.config = config;
    await this.restore();
    this.syncLinks();
    try {
      await this.readAll();
      await this.publishEverything();
    } finally {
      // A Gladys hiccup at start must not leave the purifiers unread.
      this.startTimers();
    }
  }

  /** Gladys came back (restart, network): it may have lost what was published. */
  async resync(config) {
    this.config = config;
    this.gladys.forgetPublishedStates();
    if (!this.pollTimer) {
      this.startTimers();
    }
    await this.publishEverything();
    this.gladysRecovered();
  }

  async reconfigure(config) {
    const previous = this.config;
    this.config = config;
    this.syncLinks();
    await this.readAll();
    await this.save();
    if (previous.pollSeconds !== config.pollSeconds) {
      this.startTimers();
    }
    // New purifiers, or names in another language for the Discovery list.
    await this.publishEverything();
  }

  async publishEverything() {
    await this.publishDevices();
    await this.publishAllStates();
    await this.publishTransports();
    await this.publishConnectionStatus();
    this.requestWidgetRefresh();
  }

  startTimers() {
    if (!this.timersEnabled || this.stopped) {
      return;
    }
    clearInterval(this.pollTimer);
    this.pollTimer = setInterval(() => this.track(this.pollAll()), this.config.pollSeconds * 1000);
  }

  async stop() {
    this.stopped = true;
    clearInterval(this.pollTimer);
    for (const boost of this.boosts.values()) {
      clearTimeout(boost.timer);
    }
    await this.idle();
    await Promise.all([...this.links.values()].map((link) => link.client.close()));
    await this.store.flush();
  }

  /** Keep track of background work, so the tests (and stop) can wait for it. */
  track(promise) {
    const tracked = Promise.resolve(promise)
      .catch((err) => this.backgroundFailed(err))
      .finally(() => this.pending.delete(tracked));
    this.pending.add(tracked);
    return tracked;
  }

  backgroundFailed(err) {
    if (isGladysFailure(err)) {
      this.problems.fail('gladys', `Gladys does not take the purifier updates: ${describe(err)}`);
    } else {
      this.problems.fail(`bug:${describe(err)}`, 'Background task failed', 'error', err);
    }
  }

  gladysRecovered() {
    this.problems.recover('gladys', 'Gladys takes the purifier updates again');
  }

  async idle() {
    while (this.pending.size > 0) {
      await Promise.all([...this.pending]);
    }
  }

  // --- Persistence -----------------------------------------------------------

  async restore() {
    const data = await this.store.load();
    for (const [deviceId, saved] of Object.entries(data.devices ?? {})) {
      if (!/^[0-9a-z_]{6,64}$/.test(deviceId) || typeof saved?.host !== 'string') {
        continue;
      }
      if (!saved.state || typeof saved.state !== 'object') {
        continue;
      }
      this.records.set(deviceId, {
        deviceId,
        host: saved.host,
        port: Number(saved.port) || undefined,
        firmware: typeof saved.firmware === 'string' ? saved.firmware : null,
        state: saved.state,
        reachable: null,
        alerts: new Set(Array.isArray(saved.alerts) ? saved.alerts : []),
      });
    }
    for (const [deviceId, saved] of Object.entries(data.boosts ?? {})) {
      if (this.records.has(deviceId) && Number.isFinite(saved?.until)) {
        this.scheduleBoost(deviceId, { until: saved.until, restore: saved.restore ?? {} });
      }
    }
  }

  save() {
    const devices = {};
    for (const record of this.records.values()) {
      devices[record.deviceId] = {
        host: record.host,
        port: record.port,
        firmware: record.firmware,
        state: record.state,
        alerts: [...record.alerts],
      };
    }
    const boosts = {};
    for (const [deviceId, boost] of this.boosts) {
      boosts[deviceId] = { until: boost.until, restore: boost.restore };
    }
    return this.store.save({ devices, boosts });
  }

  // --- Links and records -----------------------------------------------------

  /** One link per configured purifier; a new client when the address or the token changed. */
  syncLinks() {
    const wanted = new Map(
      this.config.purifiers.map((purifier) => [`${purifier.host}:${purifier.port}`, purifier]),
    );
    for (const [key, link] of this.links) {
      const purifier = wanted.get(key);
      if (!purifier || purifier.token !== link.token) {
        this.track(link.client.close());
        this.problems.recover(`link:${key}`);
        this.links.delete(key);
        const record = !purifier && link.deviceId ? this.records.get(link.deviceId) : null;
        if (record && record.reachable !== false) {
          // No longer in the configuration: no longer read, so no longer "local".
          record.reachable = false;
          this.track(this.publishTransports([record]));
        }
      } else {
        link.slot = purifier.slot;
      }
    }
    for (const [key, purifier] of wanted) {
      if (this.links.has(key)) {
        continue;
      }
      const link = { key, ...purifier, deviceId: null, identified: false, problem: null };
      // Until it answers, the purifier last seen at this address.
      const known = [...this.records.values()].find(
        (record) => record.host === purifier.host && (record.port ?? 9009) === purifier.port,
      );
      link.deviceId = known?.deviceId ?? null;
      link.client = this.createClient(link);
      this.links.set(key, link);
    }
  }

  linkOf(record) {
    return [...this.links.values()].find((link) => link.deviceId === record.deviceId) ?? null;
  }

  /** The records of the configured purifiers. */
  linkedRecords() {
    return [...this.links.values()]
      .map((link) => (link.deviceId ? this.records.get(link.deviceId) : null))
      .filter(Boolean);
  }

  resolveDevice(externalId) {
    if (typeof externalId !== 'string') {
      return null;
    }
    return (
      [...this.records.values()].find(
        (record) => deviceIds(this.gladys, record.deviceId).device === externalId,
      ) ?? null
    );
  }

  /** The record of a Gladys device external id, or a red failure. */
  require(externalId) {
    const record = this.resolveDevice(externalId);
    if (!record || !this.linkOf(record)) {
      throw new ActionFailure(ACTION_TEXT.unknownDevice);
    }
    return record;
  }

  gladysDevice(record) {
    const external = deviceIds(this.gladys, record.deviceId).device;
    return (this.gladys.devices ?? []).find((device) => device.external_id === external) ?? null;
  }

  isCreated(record) {
    return this.gladysDevice(record) !== null;
  }

  /** The name given in Gladys, else "Rabbit Air A3". */
  label(record) {
    return this.gladysDevice(record)?.name || deviceName(record.state);
  }

  // --- Reading ---------------------------------------------------------------

  async readAll() {
    await Promise.all([...this.links.values()].map((link) => this.refresh(link)));
  }

  pollAll() {
    if (!this.polling) {
      this.polling = this.readAll().finally(() => {
        this.polling = null;
      });
    }
    return this.polling;
  }

  /** Read one purifier (its identity first, once), publish what changed. */
  async refresh(link) {
    if (this.stopped || this.links.get(link.key) !== link) {
      return;
    }
    let state;
    try {
      if (!link.identified) {
        const info = await link.client.getInfo();
        const deviceId = deviceIdOf(info);
        if (!deviceId) {
          throw Object.assign(new Error(`${link.host} sent no MAC address`), { code: 'PROTOCOL' });
        }
        link.deviceId = deviceId;
        link.firmware = typeof info.mcu === 'string' ? info.mcu : null;
        link.identified = true;
      }
      state = await link.client.getState();
    } catch (err) {
      await this.linkFailed(link, err);
      return;
    }
    link.lastRead = this.now();
    await this.applyState(link, state);
  }

  async applyState(link, state) {
    let record = this.records.get(link.deviceId);
    const isNew = !record;
    if (isNew) {
      record = { deviceId: link.deviceId, alerts: new Set(), reachable: null };
      this.records.set(link.deviceId, record);
      logger.info(`Found ${deviceName(state)} at ${link.host}`);
    } else if (record.reachable === false) {
      logger.info(`${this.label(record)} answers again at ${link.host}`);
    }
    this.problems.recover(`link:${link.key}`);
    link.problem = null;
    const structureChanged = isNew || STRUCTURE(record.state) !== STRUCTURE(state);
    const moved = record.host !== link.host || record.port !== link.port;
    const wasReachable = record.reachable;
    Object.assign(record, {
      host: link.host,
      port: link.port,
      firmware: link.firmware ?? record.firmware ?? null,
      state,
      reachable: true,
    });
    if (structureChanged || moved || this.devicesDirty) {
      await this.save();
      await this.publishDevices();
    }
    if (wasReachable !== true) {
      await this.publishTransports([record]);
    }
    if (wasReachable !== true || this.statusDirty) {
      await this.publishConnectionStatus();
    }
    const changed = await this.publishStates(record);
    await this.checkMaintenance(record);
    await this.checkBoost(record);
    if (changed > 0 || wasReachable !== true) {
      this.requestWidgetRefresh();
    }
  }

  async linkFailed(link, err) {
    if (this.links.get(link.key) !== link) {
      // A link replaced by a configuration change: its failures are not news.
      return;
    }
    link.problem = err?.code ?? 'unknown';
    this.problems.fail(
      `link:${link.key}`,
      `Purifier ${link.slot} at ${link.host} does not answer: ${describe(err)}`,
    );
    const record = link.deviceId ? this.records.get(link.deviceId) : null;
    if (record && record.reachable !== false) {
      record.reachable = false;
      await this.publishTransports([record]);
      await this.publishConnectionStatus();
      this.requestWidgetRefresh();
    } else if (!record && !link.failedOnce) {
      // Said once per link: the status does not change at every failed read.
      link.failedOnce = true;
      await this.publishConnectionStatus();
    }
  }

  // --- Publishing ------------------------------------------------------------

  async publishDevices() {
    const devices = this.linkedRecords()
      .filter((record) => record.state)
      .map((record) => buildDevice(this.gladys, record, this.config.language));
    if (devices.length > 0) {
      // Until Gladys took them, every read tries again.
      this.devicesDirty = true;
      await this.gladys.publishDiscoveredDevices(devices);
      this.devicesDirty = false;
    }
  }

  /** Publish what changed for one purifier, if the user created it. Resolves with the count. */
  async publishStates(record) {
    if (!record.state || !this.isCreated(record)) {
      return 0;
    }
    const ids = deviceIds(this.gladys, record.deviceId);
    const values = deviceValues(record.state);
    const states = Object.entries(values).map(([key, value]) =>
      typeof value === 'object'
        ? { device_feature_external_id: ids.feature(key), text: value.text }
        : { device_feature_external_id: ids.feature(key), state: value },
    );
    const result = await this.gladys.publishChangedStates(states, {
      heartbeat: this.timings.heartbeatMs,
    });
    this.gladysRecovered();
    return result?.count ?? 0;
  }

  async publishAllStates() {
    for (const record of this.linkedRecords()) {
      try {
        await this.publishStates(record);
      } catch (err) {
        this.backgroundFailed(err);
      }
    }
  }

  /**
   * The user added a device: the states sent before were dropped by Gladys,
   * and so was the transport badge. Send everything again, nudge the widget.
   */
  async onDeviceCreated(device) {
    const record = this.resolveDevice(device?.external_id);
    if (!record) {
      return;
    }
    // Forgotten, so every value goes again (and is remembered for the next reads).
    this.gladys.forgetPublishedStates(device.external_id);
    await this.publishStates(record);
    await this.publishTransports([record]);
    await this.checkMaintenance(record);
    this.requestWidgetRefresh();
  }

  async publishTransports(records = this.linkedRecords()) {
    const entries = records
      .filter((record) => this.isCreated(record) && record.reachable !== null)
      .map((record) => ({
        external_id: deviceIds(this.gladys, record.deviceId).device,
        transport: record.reachable ? 'local' : 'unreachable',
      }));
    if (entries.length > 0) {
      await this.gladys.publishTransports(entries);
    }
  }

  async publishConnectionStatus() {
    // Until Gladys took it (or after a failed start), every read sends it again.
    this.statusDirty = true;
    if (this.links.size === 0) {
      await this.gladys.setConnectionStatus(false, CONNECTION_TEXT.noPurifier);
    } else if (!this.linkedRecords().some((record) => record.reachable === true)) {
      await this.gladys.setConnectionStatus(false, CONNECTION_TEXT.noAnswer);
    } else {
      await this.gladys.setConnectionStatus(true);
    }
    this.statusDirty = false;
  }

  requestWidgetRefresh() {
    this.gladys.requestWidgetRefresh(WIDGET_KEY);
  }

  // --- Commands --------------------------------------------------------------

  /** Send settings to a purifier; a failure is a red ActionFailure. */
  async send(record, data) {
    const link = this.linkOf(record);
    if (!link) {
      throw new ActionFailure(ACTION_TEXT.unknownDevice);
    }
    try {
      await link.client.setState(data);
    } catch (err) {
      // An `error` answer is a refusal from a purifier that is there.
      if (err?.code === 'PROTOCOL') {
        throw new ActionFailure(ACTION_TEXT.refused);
      }
      await this.linkFailed(link, err);
      throw new ActionFailure(unreachableMessage(err?.code));
    }
    // Shown at once; the purifier is read again once it applied the change
    // (one setting often moves others: the mode changes the speed).
    record.state = applyCommand(record.state, data);
    this.track(
      new Promise((resolve) => {
        setTimeout(resolve, this.timings.settleMs);
      }).then(() => this.refresh(link)),
    );
    // The command went through: a Gladys hiccup is not the user's failure.
    try {
      await this.publishStates(record);
    } catch (err) {
      this.backgroundFailed(err);
    }
    this.requestWidgetRefresh();
  }

  async setValue(device, feature, value) {
    const record = this.require(device?.external_id);
    const ids = deviceIds(this.gladys, record.deviceId);
    const key = Object.values(FEATURE_KEYS).find(
      (candidate) => ids.feature(candidate) === feature?.external_id,
    );
    let data;
    try {
      data = commandFor(record.state, key, value);
    } catch (err) {
      if (err instanceof UnsupportedError) {
        logger.warn(`${this.label(record)}: ${err.message}`);
        throw new ActionFailure(ACTION_TEXT.unsupported);
      }
      throw err;
    }
    logger.info(`${this.label(record)}: ${key} → ${value}`);
    if ('power' in data || 'mode' in data || 'speed' in data) {
      // The user took over: the boost does not put anything back.
      this.cancelBoost(record.deviceId);
    }
    await this.send(record, data);
  }

  async switchPower(deviceExternalId, on) {
    const record = this.require(deviceExternalId);
    logger.info(`${this.label(record)}: power → ${on ? 'on' : 'off'}`);
    this.cancelBoost(record.deviceId);
    await this.send(record, { power: on });
  }

  /** `auto`, or `silent` (manual mode, speed 1). */
  async setPreset(deviceExternalId, preset) {
    const record = this.require(deviceExternalId);
    logger.info(`${this.label(record)}: ${preset}`);
    this.cancelBoost(record.deviceId);
    await this.send(
      record,
      preset === 'silent'
        ? { power: true, mode: MODES.manual, speed: SPEEDS.SILENT }
        : { power: true, mode: MODES.auto },
    );
  }

  // --- Boost -----------------------------------------------------------------

  isTurbo(state) {
    return state?.power === true && state.mode === MODES.manual && state.speed === SPEEDS.TURBO;
  }

  async startBoost(deviceExternalId, minutes) {
    const record = this.require(deviceExternalId);
    const duration = Math.round(Number(minutes));
    const span = Number.isFinite(duration)
      ? Math.min(BOOST_MINUTES.max, Math.max(BOOST_MINUTES.min, duration))
      : BOOST_MINUTES.default;
    const running = this.boosts.get(record.deviceId);
    const readings = readingsOf(record.state ?? {});
    // A boost on a boost keeps the first state to put back.
    const restore = running?.restore ?? {
      power: readings.power === true,
      mode: readings.mode ?? 'auto',
      speed: readings.speed ?? null,
    };
    await this.send(record, { power: true, mode: MODES.manual, speed: SPEEDS.TURBO });
    const until = this.now() + span * 60 * 1000;
    this.scheduleBoost(record.deviceId, { until, restore });
    logger.info(`${this.label(record)}: boost for ${span} min`);
    await this.save();
    return new Date(until);
  }

  scheduleBoost(deviceId, { until, restore }) {
    this.cancelBoost(deviceId, { save: false });
    const boost = { until, restore, timer: null };
    if (this.timersEnabled) {
      boost.timer = setTimeout(
        () => {
          const record = this.records.get(deviceId);
          const link = record ? this.linkOf(record) : null;
          if (link) {
            // The read ends the boost (checkBoost).
            this.track(this.refresh(link));
          }
        },
        Math.max(0, until - this.now()) + 500,
      );
    }
    this.boosts.set(deviceId, boost);
  }

  cancelBoost(deviceId, { save = true } = {}) {
    const boost = this.boosts.get(deviceId);
    if (!boost) {
      return;
    }
    clearTimeout(boost.timer);
    this.boosts.delete(deviceId);
    if (save) {
      this.track(this.save());
    }
  }

  /** At each read: a boost that is over puts the purifier back, if still in turbo. */
  async checkBoost(record) {
    const boost = this.boosts.get(record.deviceId);
    if (!boost || this.now() < boost.until) {
      return;
    }
    this.cancelBoost(record.deviceId);
    if (!this.isTurbo(record.state)) {
      // Someone changed it meanwhile (the app, the buttons): leave it.
      return;
    }
    const { restore } = boost;
    let data;
    if (!restore.power) {
      data = { power: false };
    } else if (restore.mode === 'manual' && restore.speed >= SPEEDS.SILENT) {
      data = { power: true, mode: MODES.manual, speed: restore.speed };
    } else {
      data = { power: true, mode: MODES[restore.mode] ?? MODES.auto };
    }
    if (boost.retry) {
      logger.debug(`${this.label(record)}: ending the boost again`);
    } else {
      logger.info(`${this.label(record)}: boost over`);
    }
    try {
      await this.send(record, data);
    } catch {
      // Still in turbo: try again at the next normal read, without a timer
      // (its end is already past) and without a new info line.
      this.boosts.set(record.deviceId, { ...boost, timer: null, retry: true });
      await this.save();
    }
  }

  // --- Maintenance trigger ---------------------------------------------------

  /** What the purifier asks for now: item → fault name (or null). */
  maintenanceOf(record) {
    const readings = readingsOf(record.state ?? {});
    const items = new Map();
    if (readings.filterReplacement) {
      items.set('filter-replacement', null);
    }
    if (readings.filterCleaning) {
      items.set('pre-filter-cleaning', null);
    }
    if (readings.fault) {
      items.set('fault', readings.fault);
    }
    return items;
  }

  /** Fire the trigger once per item, until the purifier no longer asks. */
  async checkMaintenance(record) {
    if (!this.isCreated(record)) {
      return;
    }
    const items = this.maintenanceOf(record);
    let dirty = false;
    for (const item of [...record.alerts]) {
      if (!items.has(item)) {
        record.alerts.delete(item);
        dirty = true;
      }
    }
    for (const [item, fault] of items) {
      if (record.alerts.has(item)) {
        continue;
      }
      logger.info(
        `${this.label(record)}: ${MAINTENANCE_TEXT.en[item]}${fault ? ` (${fault})` : ''}`,
      );
      await this.gladys.publishSceneEvent(TRIGGER, {
        device: deviceIds(this.gladys, record.deviceId).device,
        item,
        message: maintenanceMessage(this.label(record), item, fault, this.config.language),
      });
      // Remembered once Gladys took it: a refused event goes again at the next read.
      record.alerts.add(item);
      dirty = true;
    }
    if (dirty) {
      await this.save();
      this.requestWidgetRefresh();
    }
  }

  // --- Check action ----------------------------------------------------------

  /** Read every purifier now: one entry per configured slot. */
  async check() {
    await this.readAll();
    await this.publishEverything();
    const slots = [
      ...this.config.problems.map(({ slot, problem }) => ({ slot, problem })),
      ...[...this.links.values()].map((link) => {
        const record = link.deviceId ? this.records.get(link.deviceId) : null;
        return {
          slot: link.slot,
          host: link.host,
          problem: link.problem ?? (record ? null : 'unknown'),
          label: record ? this.label(record) : null,
        };
      }),
    ].sort((a, b) => a.slot - b.slot);
    return { slots };
  }
}
