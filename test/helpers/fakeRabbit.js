// -----------------------------------------------------------------------------
// A fake Rabbit Air purifier that speaks the real protocol: it decrypts each
// datagram with its own access token (AES-128-CBC, IV at the end), answers
// commands 9 (clock), 4 (state, read or write) and 255 (info) encrypted the
// same way, and ignores what it cannot decrypt. States and infos come from
// the fixtures of python-rabbitair (test/fixtures/rabbit).
//
// `createNetwork(devices).createSocket` replaces dgram.createSocket in the
// tests; tools/fake-rabbit.mjs puts one on a real UDP port.
// -----------------------------------------------------------------------------

import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { decrypt, encrypt, tokenKey } from '../../src/rabbit/protocol.js';

const FIXTURES = new URL('../fixtures/rabbit/', import.meta.url);

export const FIXTURE_NAMES = ['minusa2', 'a3'];
export const TOKEN = '0123456789abcdef0123456789abcdef';
export const OTHER_TOKEN = 'fedcba9876543210fedcba9876543210';

export function loadFixture(name) {
  return JSON.parse(readFileSync(new URL(`${name}.json`, FIXTURES), 'utf8'));
}

// Settings a purifier takes (python-rabbitair's set_state).
const WRITABLE = new Set([
  'power',
  'mode',
  'speed',
  'sensitivity',
  'ionizer',
  'moodlight',
  'filter_cleaning',
  'filter_replacement',
  'all_light_off',
  'lock',
  'timer_mode',
  'timer',
]);

export class FakeRabbit {
  /**
   * @param {string} fixture `minusa2` or `a3`
   * @param {string} host IPv4 address
   * @param {object} [options]
   * @param {string} [options.token] its access token
   * @param {number} [options.port]
   */
  constructor(fixture, host, { token = TOKEN, port = 9009 } = {}) {
    const { state, info } = loadFixture(fixture);
    this.state = state;
    this.info = info;
    this.host = host;
    this.port = port;
    this.key = tokenKey(token);
    this.online = true;
    // Datagrams to ignore before answering again (UDP loss).
    this.drop = 0;
    // Requests to refuse with an `error` answer.
    this.refuse = 0;
    // Answer undecryptable datagrams with garbage (a device that does not
    // take this token but still talks), instead of staying silent.
    this.answerGarbage = false;
    this.clock = 103431;
    this.received = [];
    this.writes = [];
  }

  get mac() {
    return this.info.mac.toLowerCase().replace(/:/g, '');
  }

  /** The datagrams to send back for one received datagram. */
  handle(datagram) {
    if (!this.online) {
      return [];
    }
    const request = decrypt(this.key, datagram);
    if (!request) {
      return this.answerGarbage ? [encrypt(Buffer.alloc(16, 7), { id: 0 })] : [];
    }
    this.received.push(request);
    if (this.drop > 0) {
      this.drop -= 1;
      return [];
    }
    const answer = this.answer(request);
    return [encrypt(this.key, answer)];
  }

  answer(request) {
    const { id, cmd } = request;
    if (this.refuse > 0) {
      this.refuse -= 1;
      return { id, error: 1 };
    }
    if (cmd !== 9 && !Number.isInteger(request.ts)) {
      return { id, error: 2 };
    }
    switch (cmd) {
      case 9:
        this.clock += 1;
        return { id, data: { v: 1, ts: this.clock } };
      case 4:
        if (request.data) {
          this.writes.push(request.data);
          for (const [key, value] of Object.entries(request.data)) {
            if (WRITABLE.has(key)) {
              this.state[key] = value;
            }
          }
          // The auto mode picks its own speed.
          if (request.data.mode === 0 && request.data.speed === undefined) {
            this.state.speed = 0;
          }
          return { id };
        }
        return { id, data: { ...this.state } };
      case 255:
        return { id, data: { ...this.info } };
      default:
        return { id, error: 3 };
    }
  }
}

/** An in-memory UDP network: connected sockets that reach the fake purifiers. */
export function createNetwork(devices) {
  const network = {
    devices,
    sockets: [],
    byAddress: (host, port) =>
      network.devices.find((device) => device.host === host && device.port === port),
    createSocket() {
      const socket = new EventEmitter();
      socket.closed = false;
      socket.connect = (port, host, callback) => {
        socket.remote = { host, port };
        setImmediate(callback);
      };
      socket.close = () => {
        socket.closed = true;
      };
      socket.send = (data, callback) => {
        setImmediate(() => callback?.(null));
        const device = network.byAddress(socket.remote.host, socket.remote.port);
        if (!device) {
          return;
        }
        for (const reply of device.handle(Buffer.from(data))) {
          setImmediate(() => {
            if (!socket.closed) {
              socket.emit('message', reply);
            }
          });
        }
      };
      network.sockets.push(socket);
      return socket;
    },
  };
  return network;
}
