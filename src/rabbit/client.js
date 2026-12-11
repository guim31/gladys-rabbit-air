// -----------------------------------------------------------------------------
// One Rabbit Air purifier over UDP (see protocol.js). Same behaviour as
// python-rabbitair's UdpClient: one request at a time, an answer within 2 s or
// the same datagram again, three tries; the device clock is fetched once
// (command 9) and advanced with a monotonic clock; any failure but an error
// answer drops the socket and the clock, the next request starts over.
// -----------------------------------------------------------------------------

import dgram from 'node:dgram';
import { randomInt } from 'node:crypto';
import { COMMANDS, RABBIT_PORT, decrypt, encrypt, tokenKey } from './protocol.js';

export const CLIENT_TIMINGS = { timeoutMs: 2000, tries: 3 };

/** No answer at all: address, power, network, or a token the device ignores. */
export class TimeoutError extends Error {
  constructor(host) {
    super(`No answer from ${host}`);
    this.name = 'TimeoutError';
    this.code = 'TIMEOUT';
  }
}

/** Datagrams came back but none could be decrypted: the token does not match. */
export class TokenMismatchError extends Error {
  constructor(host) {
    super(`${host} answers, but not with this access token`);
    this.name = 'TokenMismatchError';
    this.code = 'TOKEN';
  }
}

/** The device understood the request and refused it (`error` in the answer). */
export class ProtocolError extends Error {
  constructor(host, error) {
    super(`${host} refused the request (error ${JSON.stringify(error)})`);
    this.name = 'ProtocolError';
    this.code = 'PROTOCOL';
  }
}

const monotonicSeconds = () => performance.now() / 1000;

export class RabbitClient {
  /**
   * @param {object} options
   * @param {string} options.host IPv4 address
   * @param {number} [options.port]
   * @param {string} options.token 32 hexadecimal characters
   * @param {() => object} [options.createSocket] a dgram-like socket (tests)
   * @param {() => number} [options.clock] monotonic seconds (tests)
   * @param {object} [options.timings] CLIENT_TIMINGS overrides
   */
  constructor({ host, port = RABBIT_PORT, token, createSocket, clock, timings } = {}) {
    this.host = host;
    this.port = port;
    this.key = tokenKey(token);
    this.createSocket = createSocket ?? (() => dgram.createSocket('udp4'));
    this.clock = clock ?? monotonicSeconds;
    this.timings = { ...CLIENT_TIMINGS, ...timings };
    this.nextId = randomInt(0x1000000);
    this.socket = null;
    this.connecting = null;
    this.tsOffset = null;
    this.waiter = null;
    this.queue = Promise.resolve();
    this.closed = false;
  }

  /** The current state (command 4 without data). */
  async getState() {
    const answer = await this.command({ cmd: COMMANDS.STATE });
    return answer.data ?? {};
  }

  /** Name, MAC address, firmware, uptimes (command 255). */
  async getInfo() {
    const answer = await this.command({ cmd: COMMANDS.INFO });
    return answer.data ?? {};
  }

  /** Change some settings: `{ power, mode, speed, ionizer, all_light_off, lock }`. */
  async setState(data) {
    await this.command({ cmd: COMMANDS.STATE, data });
  }

  /** One request, after the previous ones. Resolves with the whole answer. */
  command(request) {
    const run = this.queue.then(() => this.run(request));
    this.queue = run.catch(() => {});
    return run;
  }

  async run(request) {
    if (this.closed) {
      throw new Error('Client closed');
    }
    try {
      await this.open();
      const message = { ...request };
      if (this.tsOffset === null) {
        const answer = await this.exchange({ id: this.takeId(), cmd: COMMANDS.TIME });
        const ts = Number(answer.data?.ts);
        if (!Number.isFinite(ts)) {
          throw new ProtocolError(this.host, 'no ts');
        }
        this.tsOffset = ts - this.clock();
        message.ts = ts;
      } else {
        message.ts = Math.round(this.clock() + this.tsOffset);
      }
      message.id = this.takeId();
      return await this.exchange(message);
    } catch (err) {
      if (!(err instanceof ProtocolError)) {
        this.drop();
      }
      throw err;
    }
  }

  takeId() {
    const id = this.nextId;
    this.nextId = (this.nextId + 1) % 0x100000000;
    return id;
  }

  open() {
    if (this.socket) {
      return Promise.resolve();
    }
    if (!this.connecting) {
      this.connecting = new Promise((resolve, reject) => {
        const socket = this.createSocket();
        socket.on('message', (datagram) => this.receive(socket, datagram));
        socket.on('error', (err) => {
          if (this.socket === socket || this.connecting) {
            this.waiter?.fail(err);
          }
          reject(err);
        });
        socket.connect(this.port, this.host, () => {
          this.socket = socket;
          resolve();
        });
      }).finally(() => {
        this.connecting = null;
      });
    }
    return this.connecting;
  }

  receive(socket, datagram) {
    if (socket !== this.socket || !this.waiter) {
      return;
    }
    const answer = decrypt(this.key, datagram);
    if (!answer) {
      this.waiter.undecryptable += 1;
      return;
    }
    // Late answers to an earlier try, or garbage: ignored, like the library.
    if (answer.id === this.waiter.id) {
      this.waiter.done(answer);
    }
  }

  /** Send, wait, resend: resolves with the answer carrying `message.id`. */
  async exchange(message) {
    const datagram = encrypt(this.key, message);
    let undecryptable = 0;
    for (let attempt = 0; attempt < this.timings.tries; attempt += 1) {
      const answer = await new Promise((resolve, reject) => {
        const timer = setTimeout(() => finish(null), this.timings.timeoutMs);
        const waiter = {
          id: message.id,
          undecryptable: 0,
          done: (value) => finish(value),
          fail: (err) => {
            clearTimeout(timer);
            // A late send error must not clear the waiter of the next try.
            if (this.waiter === waiter) {
              this.waiter = null;
            }
            reject(err);
          },
        };
        const finish = (value) => {
          clearTimeout(timer);
          undecryptable += waiter.undecryptable;
          if (this.waiter === waiter) {
            this.waiter = null;
          }
          resolve(value);
        };
        this.waiter = waiter;
        this.socket.send(datagram, (err) => {
          if (err) {
            waiter.fail(err);
          }
        });
      });
      if (answer) {
        if (answer.error) {
          throw new ProtocolError(this.host, answer.error);
        }
        return answer;
      }
    }
    throw undecryptable > 0 ? new TokenMismatchError(this.host) : new TimeoutError(this.host);
  }

  /** Forget the socket and the device clock: the next request starts over. */
  drop() {
    const socket = this.socket;
    this.socket = null;
    this.tsOffset = null;
    if (socket) {
      try {
        socket.close();
      } catch {
        // Already closed.
      }
    }
  }

  async close() {
    this.closed = true;
    await this.queue;
    this.drop();
  }
}
