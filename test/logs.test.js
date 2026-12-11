// -----------------------------------------------------------------------------
// What the container writes at the default level (info): the life of the
// purifiers and of Gladys, never one line per reading, and a repeated failure
// once. No access token nor decrypted payload at any level.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GladysApiError } from '@gladysassistant/integration-sdk';
import { FEATURE_KEYS } from '../src/devices.js';
import { A3, FakeRabbit, TOKEN, createAll, createWorld, featureId } from './helpers/world.js';

/** Everything written on stdout and stderr while `fn` runs, at `level`. */
async function capture(t, fn, level = 'info') {
  const lines = [];
  const previous = process.env.LOG_LEVEL;
  process.env.LOG_LEVEL = level;
  // Only the logger's lines ("[2026-...Z] [INFO] ..."); the rest (the test
  // reporter writes on stdout too) goes through.
  const original = { stdout: process.stdout.write, stderr: process.stderr.write };
  const writer = (stream) =>
    function write(chunk, ...rest) {
      const text = String(chunk);
      if (/^\[\d{4}-/.test(text)) {
        lines.push(...text.split('\n').filter(Boolean));
        return true;
      }
      return original[stream].call(process[stream], chunk, ...rest);
    };
  const stdout = t.mock.method(process.stdout, 'write', writer('stdout'));
  const stderr = t.mock.method(process.stderr, 'write', writer('stderr'));
  try {
    await fn();
  } finally {
    stdout.mock.restore();
    stderr.mock.restore();
    process.env.LOG_LEVEL = previous;
  }
  return lines;
}

async function createdWorld(t, options) {
  const world = await createWorld(options);
  t.after(() => world.app.stop());
  await createAll(world);
  return world;
}

test('logs: normal reads, with changes, write nothing at the info level', async (t) => {
  const device = new FakeRabbit(A3, '192.0.2.10');
  const world = await createdWorld(t, { devices: [device] });
  const lines = await capture(t, async () => {
    for (const pm25 of [5, 8, 12, 12]) {
      device.state.pm_sensor = [1, pm25, 20];
      await world.hub.pollAll();
    }
  });
  assert.equal(world.fake.lastState(featureId(world.gladys, device, FEATURE_KEYS.PM25)), 12);
  assert.deepEqual(lines, []);
});

test('logs: a command from the user is one line', async (t) => {
  const device = new FakeRabbit(A3, '192.0.2.10');
  const world = await createdWorld(t, { devices: [device] });
  const purifier = world.fake.discoveredDevices[0];
  const lines = await capture(t, async () => {
    await world.fake.setValue(
      purifier,
      { external_id: featureId(world.gladys, device, FEATURE_KEYS.MODE) },
      'auto',
    );
    await world.hub.idle();
  });
  assert.equal(lines.length, 1, lines.join('\n'));
  assert.match(lines[0], /\[INFO\].*Rabbit Air A3: mode → auto/);
});

test('logs: Gladys refusing the states is said once, and its return once', async (t) => {
  const device = new FakeRabbit(A3, '192.0.2.10');
  const world = await createdWorld(t, { devices: [device] });
  const refusal = t.mock.method(world.gladys, 'publishChangedStates', async () => {
    throw new GladysApiError(503, 'SERVICE_UNAVAILABLE', 'Gladys is restarting');
  });
  const failing = await capture(t, async () => {
    for (const pm25 of [20, 30, 40, 50]) {
      device.state.pm_sensor = [1, pm25, 60];
      await world.hub.pollAll().catch((err) => world.hub.backgroundFailed(err));
    }
    await world.hub.idle();
  });
  assert.equal(failing.length, 1, failing.join('\n'));
  assert.match(failing[0], /\[WARN\].*Gladys does not take the purifier updates/);

  refusal.mock.restore();
  const back = await capture(t, async () => {
    await world.hub.pollAll();
    await world.hub.pollAll();
  });
  assert.equal(back.length, 1, back.join('\n'));
  assert.match(back[0], /\[INFO\].*Gladys takes the purifier updates again/);
  assert.equal(world.fake.lastState(featureId(world.gladys, device, FEATURE_KEYS.PM25)), 50);
});

test('logs: a purifier going away and coming back is one line each way', async (t) => {
  const device = new FakeRabbit(A3, '192.0.2.10');
  const world = await createdWorld(t, { devices: [device] });
  device.online = false;
  const away = await capture(t, async () => {
    for (let read = 0; read < 5; read += 1) {
      await world.hub.pollAll();
    }
  });
  assert.equal(away.length, 1, away.join('\n'));
  assert.match(away[0], /\[WARN\].*Purifier 1 at 192\.0\.2\.10 does not answer/);
  device.online = true;
  const back = await capture(t, () => world.hub.pollAll());
  assert.equal(back.length, 1, back.join('\n'));
  assert.match(back[0], /\[INFO\].*answers again/);
});

test('logs: no access token nor decrypted state, even at the debug level', async (t) => {
  const device = new FakeRabbit(A3, '192.0.2.10');
  const lines = await capture(
    t,
    async () => {
      const world = await createWorld({ devices: [device] });
      t.after(() => world.app.stop());
      await createAll(world);
      device.refuse = 1;
      await world.hub
        .switchPower(world.fake.discoveredDevices[0].external_id, false)
        .catch(() => {});
      device.online = false;
      await world.hub.pollAll();
      await world.hub.pollAll();
    },
    'debug',
  );
  const text = lines.join('\n');
  assert.ok(lines.length > 0, 'the debug level shows the details');
  assert.ok(!text.toLowerCase().includes(TOKEN), 'access token');
  assert.ok(!text.includes('pm_sensor'), 'decrypted state');
});
