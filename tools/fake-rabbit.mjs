#!/usr/bin/env node
// -----------------------------------------------------------------------------
// A fake Rabbit Air purifier on a real UDP port, for trying the integration
// (or its Docker image) without the hardware:
//
//   node tools/fake-rabbit.mjs [a3|minusa2] [port] [token]
//
// It speaks the real encrypted protocol (test/helpers/fakeRabbit.js), with the
// sample state of python-rabbitair, and logs each command it receives.
// -----------------------------------------------------------------------------

import dgram from 'node:dgram';
import { FakeRabbit, TOKEN } from '../test/helpers/fakeRabbit.js';

const [fixture = 'a3', port = '9009', token = TOKEN] = process.argv.slice(2);
const device = new FakeRabbit(fixture, '0.0.0.0', { token, port: Number(port) });
const socket = dgram.createSocket('udp4');

socket.on('message', (datagram, remote) => {
  const before = device.received.length;
  for (const reply of device.handle(datagram)) {
    socket.send(reply, remote.port, remote.address);
  }
  const request = device.received[before];
  console.log(
    request
      ? `${remote.address}:${remote.port} cmd ${request.cmd}${request.data ? ` ${JSON.stringify(request.data)}` : ''}`
      : `${remote.address}:${remote.port} undecryptable datagram (${datagram.length} bytes)`,
  );
});
socket.bind(Number(port), () => {
  console.log(`Fake Rabbit Air ${fixture} on UDP ${port}, MAC ${device.info.mac}`);
});
