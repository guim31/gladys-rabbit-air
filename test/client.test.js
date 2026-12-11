// -----------------------------------------------------------------------------
// The UDP client against a fake purifier that speaks the real protocol: the
// clock request first, then the timestamped request; retries on loss; a
// token that does not match, a purifier that does not answer, a refusal.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ProtocolError,
  RabbitClient,
  TimeoutError,
  TokenMismatchError,
} from '../src/rabbit/client.js';
import { FakeRabbit, OTHER_TOKEN, TOKEN, createNetwork } from './helpers/fakeRabbit.js';
import { FAST_CLIENT } from './helpers/world.js';

function setup({ token = TOKEN, clock } = {}) {
  const device = new FakeRabbit('a3', '192.0.2.10');
  const network = createNetwork([device]);
  const client = new RabbitClient({
    host: device.host,
    token,
    createSocket: network.createSocket,
    timings: FAST_CLIENT,
    clock,
  });
  return { device, network, client };
}

test('reads the state and the info, asking the device clock once', async (t) => {
  let seconds = 50;
  const { device, client } = setup({ clock: () => seconds });
  t.after(() => client.close());
  const state = await client.getState();
  assert.equal(state.model, 3);
  assert.deepEqual(state.pm_sensor, [19, 29, 31]);
  seconds += 10;
  const info = await client.getInfo();
  assert.equal(info.mac, '02:00:5E:10:00:A3');
  assert.deepEqual(
    device.received.map((request) => request.cmd),
    [9, 4, 255],
  );
  // The timestamp follows the device clock: 103432 at the first request,
  // ten seconds later at the second.
  assert.equal(device.received[1].ts, 103432);
  assert.equal(device.received[2].ts, 103442);
  assert.notEqual(device.received[1].id, device.received[2].id);
});

test('writes settings with command 4 and its data', async (t) => {
  const { device, client } = setup();
  t.after(() => client.close());
  await client.setState({ power: true, mode: 2, speed: 5 });
  assert.deepEqual(device.writes, [{ power: true, mode: 2, speed: 5 }]);
  assert.equal(device.state.speed, 5);
});

test('a lost datagram is sent again', async (t) => {
  const { device, client } = setup();
  t.after(() => client.close());
  device.drop = 2;
  const state = await client.getState();
  assert.equal(state.model, 3);
});

test('no answer at all: TimeoutError after three tries, then a fresh start', async (t) => {
  const { device, network, client } = setup();
  t.after(() => client.close());
  device.online = false;
  await assert.rejects(client.getState(), TimeoutError);
  assert.equal(network.sockets[0].closed, true, 'the socket is dropped');
  device.online = true;
  const state = await client.getState();
  assert.equal(state.model, 3);
  assert.equal(network.sockets.length, 2);
  // The clock is asked again on the new socket (the offline device read nothing).
  assert.deepEqual(
    device.received.map((request) => request.cmd),
    [9, 4],
  );
});

test('a token the device does not take: silence is a timeout, garbage a mismatch', async (t) => {
  const { device, client } = setup({ token: OTHER_TOKEN });
  t.after(() => client.close());
  await assert.rejects(client.getState(), (err) => err.code === 'TIMEOUT');
  assert.equal(device.received.length, 0, 'the device cannot read it');
  device.answerGarbage = true;
  await assert.rejects(client.getState(), TokenMismatchError);
});

test('an error answer is a ProtocolError and keeps the session', async (t) => {
  const { device, network, client } = setup();
  t.after(() => client.close());
  await client.getState();
  device.refuse = 1;
  await assert.rejects(client.setState({ power: false }), ProtocolError);
  assert.equal(network.sockets[0].closed, false);
  await client.setState({ power: false });
  assert.equal(device.state.power, false);
});

test('requests run one after the other', async (t) => {
  const { device, client } = setup();
  t.after(() => client.close());
  const results = await Promise.all([client.getState(), client.getInfo(), client.getState()]);
  assert.equal(results.length, 3);
  assert.deepEqual(
    device.received.map((request) => request.cmd),
    [9, 4, 255, 4],
  );
});

test('a closed client refuses new requests', async () => {
  const { client } = setup();
  await client.close();
  await assert.rejects(client.getState(), /closed/);
});
