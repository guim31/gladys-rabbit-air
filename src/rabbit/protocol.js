// -----------------------------------------------------------------------------
// The Rabbit Air local protocol (MinusA2 second generation, A3, BioGS 2.0), as
// implemented by the manufacturer's own library python-rabbitair (Apache-2.0,
// https://github.com/rabbit-air/python-rabbitair), which Home Assistant uses.
//
// One UDP datagram per message, port 9009. A message is compact JSON
// ({"id","cmd","ts","data"}), PKCS#7 padded, encrypted with AES-128-CBC: the
// key is the 16-byte access token shown in the Rabbit Air app, a random IV is
// appended after the ciphertext. Answers come back the same way, with the
// request id. `ts` is the device clock in seconds, obtained once by command 9
// and then advanced with a monotonic clock.
// -----------------------------------------------------------------------------

import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

export const RABBIT_PORT = 9009;

export const COMMANDS = { STATE: 4, TIME: 9, INFO: 255 };

export const MODELS = { 1: 'MinusA2', 2: 'BioGS 2.0', 3: 'A3' };
export const MODEL_IDS = { MINUS_A2: 1, BIOGS: 2, A3: 3 };

// `mode` values.
export const MODES = { auto: 0, pollen: 1, manual: 2 };

// `speed` values: 0 (super silent) is chosen by the auto mode only, it cannot
// be set.
export const SPEEDS = { SUPER_SILENT: 0, SILENT: 1, TURBO: 5 };

// `all_light_off` values (the indicator lights).
export const LIGHTS = { off: 0, on: 1, auto: 2 };

// `error` values.
export const ERRORS = {
  0: 'none',
  1: 'dust-sensor',
  2: 'gas-sensor',
  3: 'gas-and-dust-sensors',
  4: 'fan-low',
  5: 'nfc',
  8: 'hall-sensor',
};

const TOKEN = /^[0-9a-f]{32}$/i;

/** True when `token` looks like an access token: 32 hexadecimal characters. */
export const isToken = (token) => typeof token === 'string' && TOKEN.test(token.trim());

/**
 * The AES key of an access token.
 * @param {string} token 32 hexadecimal characters, any case
 */
export function tokenKey(token) {
  if (!isToken(token)) {
    throw new TypeError('The access token must be 32 hexadecimal characters');
  }
  return Buffer.from(token.trim(), 'hex');
}

/**
 * Encrypt one message: ciphertext followed by its IV.
 * @param {Buffer} key
 * @param {object} message
 * @param {Buffer} [iv] fixed IV, for the tests
 */
export function encrypt(key, message, iv = randomBytes(16)) {
  const cipher = createCipheriv('aes-128-cbc', key, iv);
  const plain = Buffer.from(JSON.stringify(message));
  return Buffer.concat([cipher.update(plain), cipher.final(), iv]);
}

/**
 * Decrypt one datagram. Returns null when it is not ours: wrong key (bad
 * padding or not JSON), truncated, or garbage.
 * @param {Buffer} key
 * @param {Buffer} datagram
 * @returns {object|null}
 */
export function decrypt(key, datagram) {
  if (!Buffer.isBuffer(datagram) || datagram.length < 32 || datagram.length % 16 !== 0) {
    return null;
  }
  try {
    const iv = datagram.subarray(datagram.length - 16);
    const decipher = createDecipheriv('aes-128-cbc', key, iv);
    const plain = Buffer.concat([
      decipher.update(datagram.subarray(0, datagram.length - 16)),
      decipher.final(),
    ]);
    const message = JSON.parse(plain.toString('utf8'));
    return message && typeof message === 'object' && !Array.isArray(message) ? message : null;
  } catch {
    return null;
  }
}
