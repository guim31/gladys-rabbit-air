// -----------------------------------------------------------------------------
// The whole integration against the SDK's fake Gladys and fake purifiers that
// speak the real protocol: discovery, states, commands, the hub's own timer,
// a purifier that stops answering, the boost, the maintenance trigger, the
// check action, a restart, a configuration change.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FEATURE_KEYS } from '../src/devices.js';
import { OTHER_TOKEN } from './helpers/fakeRabbit.js';
import {
  A2,
  A3,
  FakeRabbit,
  createAll,
  createWorld,
  deviceExternalId,
  featureId,
} from './helpers/world.js';

async function createdWorld(t, options) {
  const world = await createWorld(options);
  t.after(() => world.app.stop());
  await createAll(world);
  return world;
}

const featureKeys = (device) =>
  device.features.map((feature) => feature.external_id.split(':').pop());
const findDevice = (world, device) =>
  world.fake.discoveredDevices.find(
    (candidate) => candidate.external_id === deviceExternalId(world.gladys, device),
  );
const findFeature = (world, device, key) =>
  findDevice(world, device).features.find(
    (feature) => feature.external_id === featureId(world.gladys, device, key),
  );
const last = (world, device, key) => world.fake.lastState(featureId(world.gladys, device, key));

test('discovery: one device per purifier, keyed on its MAC, with what its model reports', async (t) => {
  const a2 = new FakeRabbit(A2, '192.0.2.10');
  const a3 = new FakeRabbit(A3, '192.0.2.11');
  const world = await createWorld({ devices: [a2, a3] });
  t.after(() => world.app.stop());
  const devices = world.fake.discoveredDevices;
  assert.equal(devices.length, 2);
  assert.equal(findDevice(world, a2).name, 'Rabbit Air MinusA2');
  assert.equal(findDevice(world, a3).model, 'A3');
  assert.match(findDevice(world, a3).external_id, /purifier:02005e1000a3$/);
  assert.deepEqual(featureKeys(findDevice(world, a2)), [
    'power',
    'mode',
    'fan-speed',
    'pollution-level',
    'room-lit',
    'filter-life',
    'filter-replacement',
    'ionizer',
    'indicator-lights',
  ]);
  assert.deepEqual(featureKeys(findDevice(world, a3)), [
    'power',
    'mode',
    'fan-speed',
    'pollution-level',
    'pm25',
    'pm10',
    'odor-level',
    'room-lit',
    'filter-life',
    'filter-replacement',
    'pre-filter-cleaning',
    'ionizer',
    'child-lock',
    'indicator-lights',
  ]);
  // The pollen mode is a MinusA2 one.
  const modes = (device) =>
    findFeature(world, device, FEATURE_KEYS.MODE).supported_options.map((option) => option.value);
  assert.deepEqual(modes(a2), ['auto', 'manual', 'pollen']);
  assert.deepEqual(modes(a3), ['auto', 'manual']);
  assert.equal(findDevice(world, a3).should_poll, false);
  assert.equal(findDevice(world, a3).params[0].value, '192.0.2.11');
  assert.deepEqual(world.fake.connectionStatus, { connected: true });
  // Nothing is created yet: no state is sent.
  assert.equal(world.fake.states.length, 0);
});

test('a created purifier gets all its states, its transport and a widget refresh', async (t) => {
  const a3 = new FakeRabbit(A3, '192.0.2.10');
  const world = await createdWorld(t, { devices: [a3] });
  assert.equal(last(world, a3, FEATURE_KEYS.POWER), 1);
  assert.equal(last(world, a3, FEATURE_KEYS.MODE), 'manual');
  assert.equal(last(world, a3, FEATURE_KEYS.SPEED), 4);
  // quality 3 (good, purple light) is pollution level 2.
  assert.equal(last(world, a3, FEATURE_KEYS.POLLUTION), 2);
  assert.equal(last(world, a3, FEATURE_KEYS.PM25), 29);
  assert.equal(last(world, a3, FEATURE_KEYS.PM10), 31);
  // The gas sensor preheats (0): no odor value yet.
  assert.equal(last(world, a3, FEATURE_KEYS.ODOR), undefined);
  assert.equal(last(world, a3, FEATURE_KEYS.FILTER_LIFE), 100);
  assert.equal(last(world, a3, FEATURE_KEYS.LIGHTS), 'on');
  assert.equal(last(world, a3, FEATURE_KEYS.CHILD_LOCK), 0);
  assert.deepEqual(world.fake.transports.at(-1), {
    device_external_id: deviceExternalId(world.gladys, a3),
    transport: 'local',
  });
  assert.ok(world.fake.widgetRefreshes.includes('purifier'));
});

test('only changes are published at the next read', async (t) => {
  const a3 = new FakeRabbit(A3, '192.0.2.10');
  const world = await createdWorld(t, { devices: [a3] });
  const before = world.fake.states.length;
  await world.hub.pollAll();
  assert.equal(world.fake.states.length, before);
  a3.state.pm_sensor = [20, 41, 45];
  a3.state.gas = 3;
  await world.hub.pollAll();
  assert.equal(world.fake.states.length, before + 3);
  assert.equal(last(world, a3, FEATURE_KEYS.PM25), 41);
  assert.equal(last(world, a3, FEATURE_KEYS.ODOR), 3);
});

test('the hub reads the purifiers on its own timer, without onPoll', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const a3 = new FakeRabbit(A3, '192.0.2.10');
  const world = await createdWorld(t, { devices: [a3], timers: true });
  a3.state.pm_sensor = [1, 2, 3];
  const reads = a3.received.length;
  t.mock.timers.tick(30_000);
  await world.hub.idle();
  assert.ok(a3.received.length > reads, 'the purifier was read');
  assert.equal(last(world, a3, FEATURE_KEYS.PM25), 2);
});

test('commands: power, mode, speed, ionizer, lock, lights; the state follows', async (t) => {
  const a2 = new FakeRabbit(A2, '192.0.2.10');
  const world = await createdWorld(t, { devices: [a2] });
  const device = findDevice(world, a2);
  const set = async (key, value) => {
    const ack = await world.fake.setValue(device, findFeature(world, a2, key), value);
    await world.hub.idle();
    return ack;
  };
  assert.equal((await set(FEATURE_KEYS.POWER, 0)).success, true);
  assert.deepEqual(a2.writes.at(-1), { power: false });
  assert.equal(last(world, a2, FEATURE_KEYS.POWER), 0);

  await set(FEATURE_KEYS.MODE, 'pollen');
  assert.deepEqual(a2.writes.at(-1), { power: true, mode: 1 });
  assert.equal(last(world, a2, FEATURE_KEYS.MODE), 'pollen');

  // A speed is the manual mode; 0 (super silent) cannot be set: silent.
  await set(FEATURE_KEYS.SPEED, 0);
  assert.deepEqual(a2.writes.at(-1), { power: true, mode: 2, speed: 1 });
  assert.equal(last(world, a2, FEATURE_KEYS.MODE), 'manual');
  assert.equal(last(world, a2, FEATURE_KEYS.SPEED), 1);

  await set(FEATURE_KEYS.IONIZER, 1);
  assert.deepEqual(a2.writes.at(-1), { ionizer: true });
  await set(FEATURE_KEYS.LIGHTS, 'off');
  assert.deepEqual(a2.writes.at(-1), { all_light_off: 0 });
  assert.equal(last(world, a2, FEATURE_KEYS.LIGHTS), 'off');

  // The auto mode: the purifier picks its speed, read back after the command.
  await set(FEATURE_KEYS.MODE, 'auto');
  assert.equal(last(world, a2, FEATURE_KEYS.SPEED), 0);
});

test('a value the purifier does not take is not sent, and fails in red', async (t) => {
  const a3 = new FakeRabbit(A3, '192.0.2.10');
  const world = await createdWorld(t, { devices: [a3] });
  const ack = await world.fake.setValue(
    findDevice(world, a3),
    findFeature(world, a3, FEATURE_KEYS.MODE),
    'pollen',
  );
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /ne prend pas ce réglage/);
  assert.deepEqual(a3.writes, []);
});

test('a command the purifier refuses is red, and the purifier stays reachable', async (t) => {
  const a3 = new FakeRabbit(A3, '192.0.2.10');
  const world = await createdWorld(t, { devices: [a3] });
  const transports = world.fake.transports.length;
  a3.refuse = 1;
  const ack = await world.fake.setValue(
    findDevice(world, a3),
    findFeature(world, a3, FEATURE_KEYS.POWER),
    0,
  );
  assert.equal(ack.success, false);
  assert.match(ack.error.en, /refused the command/);
  assert.equal(world.fake.transports.length, transports, 'no unreachable badge');
  assert.deepEqual(world.fake.connectionStatus, { connected: true });
});

test('a Gladys failure at start still starts the reading timer', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const a3 = new FakeRabbit(A3, '192.0.2.10');
  const world = await createWorld({ devices: [a3], timers: true, connect: false });
  t.after(() => world.app.stop());
  const refusal = t.mock.method(world.gladys, 'publishDiscoveredDevices', async () => {
    throw new Error('Gladys is restarting');
  });
  await world.gladys.connect();
  await world.app.ready;
  refusal.mock.restore();
  assert.equal(world.fake.connectionStatus.connected, false, 'initialization failed');
  const reads = a3.received.length;
  t.mock.timers.tick(30_000);
  await world.hub.idle();
  assert.ok(a3.received.length > reads, 'the timer reads the purifier');
  assert.equal(world.fake.discoveredDevices.length, 1);
  assert.deepEqual(world.fake.connectionStatus, { connected: true });
});

test('a refused trigger event goes again at the next read', async (t) => {
  const a3 = new FakeRabbit(A3, '192.0.2.10');
  const world = await createdWorld(t, { devices: [a3] });
  a3.state.filter_replacement = true;
  const refusal = t.mock.method(world.gladys, 'publishSceneEvent', async () => {
    throw new Error('Gladys is restarting');
  });
  await world.hub.pollAll().catch(() => {});
  refusal.mock.restore();
  await world.hub.pollAll();
  assert.deepEqual(
    world.fake.sceneEvents.map((event) => event.data.item),
    ['filter-replacement'],
  );
});

test('a command to a purifier that does not answer fails in red', async (t) => {
  const a3 = new FakeRabbit(A3, '192.0.2.10');
  const world = await createdWorld(t, { devices: [a3] });
  a3.online = false;
  const ack = await world.fake.setValue(
    findDevice(world, a3),
    findFeature(world, a3, FEATURE_KEYS.POWER),
    0,
  );
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /ne répond pas/);
  assert.equal(world.fake.transports.at(-1).transport, 'unreachable');
});

test('a purifier that stops answering is unreachable, then local again', async (t) => {
  const a3 = new FakeRabbit(A3, '192.0.2.10');
  const world = await createdWorld(t, { devices: [a3] });
  a3.online = false;
  await world.hub.pollAll();
  assert.equal(world.fake.transports.at(-1).transport, 'unreachable');
  assert.equal(world.fake.connectionStatus.connected, false);
  assert.match(world.fake.connectionStatus.message.fr, /Aucun purificateur/);
  assert.deepEqual(Object.keys(world.fake.connectionStatus.message), ['en', 'fr', 'de', 'es']);
  a3.online = true;
  await world.hub.pollAll();
  assert.equal(world.fake.transports.at(-1).transport, 'local');
  assert.deepEqual(world.fake.connectionStatus, { connected: true });
});

test('no purifier configured: the connection status says what to do', async (t) => {
  const world = await createWorld({ devices: [] });
  t.after(() => world.app.stop());
  assert.equal(world.fake.connectionStatus.connected, false);
  assert.match(world.fake.connectionStatus.message.en, /access token/);
  const ack = await world.fake.action('check', {});
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /jeton d'accès/);
});

test('check: one line per slot, red when nothing answers', async (t) => {
  const a3 = new FakeRabbit(A3, '192.0.2.10');
  const world = await createWorld({
    devices: [a3],
    config: { purifier_2_host: 'nope', purifier_3_host: '192.0.2.12', purifier_3_token: 'x' },
  });
  t.after(() => world.app.stop());
  let ack = await world.fake.action('check', {});
  assert.equal(ack.success, true, JSON.stringify(ack.error));
  const report = ack.data?.message ?? ack.data;
  assert.match(JSON.stringify(report), /3 purifier\(s\) configured, 1 answering/);
  a3.online = false;
  ack = await world.fake.action('check', {});
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /Purificateur 1 · 192\.0\.2\.10: pas de réponse/);
});

test('a wrong token: the purifier is not found, the check says why', async (t) => {
  const a3 = new FakeRabbit(A3, '192.0.2.10');
  a3.answerGarbage = true;
  const world = await createWorld({
    devices: [a3],
    config: { purifier_1_token: OTHER_TOKEN },
  });
  t.after(() => world.app.stop());
  assert.equal(world.fake.discoveredDevices.length, 0);
  const ack = await world.fake.action('check', {});
  assert.equal(ack.success, false);
  assert.match(ack.error.en, /access token does not match/);
});

test('boost: turbo, then back to the previous mode and speed', async (t) => {
  let now = Date.UTC(2026, 0, 15, 8, 0, 0);
  const a3 = new FakeRabbit(A3, '192.0.2.10');
  const world = await createdWorld(t, { devices: [a3], now: () => now });
  const device = deviceExternalId(world.gladys, a3);
  const ack = await world.fake.sceneAction('boost', { device, minutes: 20 });
  assert.equal(ack.success, true);
  assert.equal(ack.data.outputs.until, new Date(now + 20 * 60_000).toISOString());
  assert.deepEqual(a3.writes.at(-1), { power: true, mode: 2, speed: 5 });
  await world.hub.pollAll();
  assert.equal(a3.writes.length, 1, 'not over yet');
  now += 21 * 60_000;
  await world.hub.pollAll();
  await world.hub.idle();
  assert.deepEqual(a3.writes.at(-1), { power: true, mode: 2, speed: 4 });
  assert.equal(world.hub.boosts.size, 0);
});

test('boost: an end refused by the purifier is tried again at the next read', async (t) => {
  let now = Date.UTC(2026, 0, 15, 8, 0, 0);
  const a3 = new FakeRabbit(A3, '192.0.2.10');
  const world = await createdWorld(t, { devices: [a3], now: () => now });
  await world.fake.sceneAction('boost', { device: deviceExternalId(world.gladys, a3), minutes: 5 });
  await world.hub.idle();
  now += 6 * 60_000;
  // The read goes through, the command that ends the boost is refused once.
  const answer = a3.answer.bind(a3);
  let refusals = 1;
  a3.answer = (request) =>
    request.data && refusals-- > 0 ? { id: request.id, error: 1 } : answer(request);
  await world.hub.pollAll();
  await world.hub.idle();
  assert.equal(world.hub.boosts.size, 1, 'kept while the purifier stays in turbo');
  assert.equal(world.hub.boosts.get(a3.mac).timer, null, 'no timer loop: the next read retries');
  await world.hub.pollAll();
  await world.hub.idle();
  assert.deepEqual(a3.writes.at(-1), { power: true, mode: 2, speed: 4 });
  assert.equal(world.hub.boosts.size, 0);
});

test('boost: someone changed the purifier meanwhile, it is left alone', async (t) => {
  let now = Date.UTC(2026, 0, 15, 8, 0, 0);
  const a3 = new FakeRabbit(A3, '192.0.2.10');
  const world = await createdWorld(t, { devices: [a3], now: () => now });
  await world.fake.sceneAction('boost', { device: deviceExternalId(world.gladys, a3), minutes: 5 });
  a3.state.mode = 0;
  a3.state.speed = 2;
  now += 6 * 60_000;
  await world.hub.pollAll();
  assert.equal(a3.writes.length, 1);
  assert.equal(world.hub.boosts.size, 0);
});

test('boost: an unknown device or a silent purifier fails in red', async (t) => {
  const a3 = new FakeRabbit(A3, '192.0.2.10');
  const world = await createdWorld(t, { devices: [a3] });
  let ack = await world.fake.sceneAction('boost', { device: 'nope', minutes: 5 });
  assert.equal(ack.success, false);
  assert.match(ack.error.fr, /inconnu/);
  a3.online = false;
  ack = await world.fake.sceneAction('boost', {
    device: deviceExternalId(world.gladys, a3),
    minutes: 5,
  });
  assert.equal(ack.success, false);
  assert.match(ack.error.de, /antwortet nicht/);
  assert.equal(world.hub.boosts.size, 0);
});

test('maintenance trigger: once per item, again after it was done', async (t) => {
  const a3 = new FakeRabbit(A3, '192.0.2.10');
  const world = await createdWorld(t, { devices: [a3], config: { language: 'fr' } });
  assert.equal(world.fake.sceneEvents.length, 0);
  a3.state.filter_replacement = true;
  a3.state.error = 1;
  await world.hub.pollAll();
  await world.hub.pollAll();
  assert.deepEqual(
    world.fake.sceneEvents.map((event) => event.data.item),
    ['filter-replacement', 'fault'],
  );
  const [filter, fault] = world.fake.sceneEvents;
  assert.equal(filter.key, 'maintenance_needed');
  assert.equal(filter.data.device, deviceExternalId(world.gladys, a3));
  assert.equal(filter.data.message, 'Rabbit Air A3: Filtre à remplacer');
  assert.equal(
    fault.data.message,
    'Rabbit Air A3: Panne signalée par le purificateur (capteur de poussière)',
  );
  a3.state.filter_replacement = false;
  await world.hub.pollAll();
  a3.state.filter_replacement = true;
  await world.hub.pollAll();
  assert.equal(world.fake.sceneEvents.length, 3);
});

test('a restart publishes the known purifiers before they answer, and keeps the alerts', async (t) => {
  const a3 = new FakeRabbit(A3, '192.0.2.10');
  a3.state.filter_cleaning = true;
  const first = await createWorld({ devices: [a3] });
  await createAll(first);
  assert.equal(first.fake.sceneEvents.length, 1);
  const created = first.fake.discoveredDevices;
  await first.app.stop();

  a3.online = false;
  const second = await createWorld({ devices: [a3], dataDir: first.dataDir, created });
  t.after(() => second.app.stop());
  assert.equal(second.fake.discoveredDevices.length, 1);
  assert.equal(second.fake.transports.at(-1).transport, 'unreachable');
  a3.online = true;
  await second.hub.pollAll();
  assert.equal(second.fake.sceneEvents.length, 0, 'not fired again');
  assert.equal(second.fake.transports.at(-1).transport, 'local');
});

test('configuration change: new names language, a new token, a removed purifier', async (t) => {
  const a3 = new FakeRabbit(A3, '192.0.2.10');
  const world = await createWorld({ devices: [a3] });
  t.after(() => world.app.stop());
  assert.equal(findFeature(world, a3, FEATURE_KEYS.POWER).name, 'Power');
  const base = { ...world.gladys.fake.config };
  await world.fake.configUpdated({ ...base, language: 'fr' });
  await world.hub.idle();
  assert.equal(findFeature(world, a3, FEATURE_KEYS.POWER).name, 'Marche / arrêt');
  await world.fake.configUpdated({ ...base, purifier_1_token: OTHER_TOKEN });
  await world.hub.idle();
  assert.equal(world.fake.connectionStatus.connected, false);
  await world.fake.configUpdated({ ...base, purifier_1_host: '', purifier_1_token: '' });
  await world.hub.idle();
  assert.match(world.fake.connectionStatus.message.en, /Enter the IP address/);
});
