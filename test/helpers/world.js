// -----------------------------------------------------------------------------
// A complete test world: the SDK's fake Gladys, fake purifiers on a fake UDP
// network, and a temporary /data, with the integration wired on top through
// registerHandlers. No timer runs unless asked: the tests read the purifiers
// with `world.hub.pollAll()`.
// -----------------------------------------------------------------------------

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFakeGladys } from '@gladysassistant/integration-sdk/testing';
import { registerHandlers } from '../../src/app.js';
import { Store } from '../../src/store.js';
import { FakeRabbit, TOKEN, createNetwork } from './fakeRabbit.js';

// The integration logs every device found; keep the test output readable.
process.env.LOG_LEVEL ??= 'silent';

// Fast retries: a purifier that does not answer fails in 3 × 40 ms.
export const FAST_CLIENT = { timeoutMs: 40, tries: 3 };

export const A2 = 'minusa2';
export const A3 = 'a3';

/** The configuration fields of fake purifiers, in slots 1, 2, 3. */
export function configOf(devices, token = TOKEN) {
  const config = {};
  devices.forEach((device, index) => {
    config[`purifier_${index + 1}_host`] =
      device.port === 9009 ? device.host : `${device.host}:${device.port}`;
    config[`purifier_${index + 1}_token`] = token;
  });
  return config;
}

/**
 * @param {object} [options]
 * @param {FakeRabbit[]} [options.devices] the fake purifiers of the network
 * @param {object} [options.config] raw integration config (slots default to the devices)
 * @param {Array} [options.created] devices already created in Gladys
 * @param {boolean} [options.timers] the hub's own timers (off: the tests poll)
 */
export async function createWorld({
  devices = [new FakeRabbit(A3, '192.0.2.10')],
  config = {},
  created = [],
  connect = true,
  dataDir = mkdtempSync(join(tmpdir(), 'gladys-rabbit-air-')),
  timings = { settleMs: 0 },
  timers = false,
  now,
} = {}) {
  const network = createNetwork(devices);
  const gladys = createFakeGladys({
    config: { language: 'en', ...configOf(devices), ...config },
    devices: created,
  });
  const app = registerHandlers(gladys, {
    store: new Store(dataDir),
    createSocket: network.createSocket,
    clientTimings: FAST_CLIENT,
    timers,
    timings,
    now,
  });
  if (connect) {
    await gladys.connect();
    await app.ready;
  }
  return { gladys, fake: gladys.fake, network, app, hub: app.hub, dataDir };
}

export const deviceExternalId = (gladys, device) =>
  gladys.externalIds('purifier', device.mac).device;
export const featureId = (gladys, device, key) =>
  gladys.externalIds('purifier', device.mac).feature(key);

/** Add every discovered device in Gladys, as the user would. */
export async function createAll(world) {
  for (const device of world.fake.discoveredDevices) {
    await world.fake.deviceCreated(device);
  }
  await world.hub.idle();
}

/** Let the pending datagrams and handlers run. */
export async function settle(world, rounds = 5) {
  for (let round = 0; round < rounds; round += 1) {
    await new Promise((resolve) => setImmediate(resolve));
    await world.hub.idle();
  }
}

export { FakeRabbit, TOKEN };
