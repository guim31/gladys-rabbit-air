// -----------------------------------------------------------------------------
// The encryption, pinned to the reference implementation: the datagrams of
// test/fixtures/rabbit/frames.json were produced by python-rabbitair's own
// Client._encrypt (fixed IVs). Same bytes out, same messages back.
// -----------------------------------------------------------------------------

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { decrypt, encrypt, isToken, tokenKey } from '../src/rabbit/protocol.js';

const reference = JSON.parse(
  await readFile(new URL('./fixtures/rabbit/frames.json', import.meta.url), 'utf8'),
);
const key = tokenKey(reference.token);

test('encrypt produces the datagrams of python-rabbitair, byte for byte', () => {
  for (const frame of reference.frames) {
    const datagram = encrypt(key, frame.message, Buffer.from(frame.iv, 'hex'));
    assert.equal(datagram.toString('hex'), frame.datagram, JSON.stringify(frame.message));
  }
});

test('decrypt reads the datagrams of python-rabbitair', () => {
  for (const frame of reference.frames) {
    assert.deepEqual(decrypt(key, Buffer.from(frame.datagram, 'hex')), frame.message);
  }
});

test('decrypt returns null for another token, a truncated datagram or garbage', () => {
  const datagram = Buffer.from(reference.frames[2].datagram, 'hex');
  assert.equal(decrypt(tokenKey('fedcba9876543210fedcba9876543210'), datagram), null);
  assert.equal(decrypt(key, datagram.subarray(0, datagram.length - 1)), null);
  assert.equal(decrypt(key, datagram.subarray(0, 16)), null);
  assert.equal(decrypt(key, Buffer.alloc(48, 1)), null);
  assert.equal(decrypt(key, 'text'), null);
  // A JSON array or a string is not a message.
  assert.equal(decrypt(key, encrypt(key, [1, 2])), null);
});

test('tokens: 32 hexadecimal characters, any case', () => {
  assert.equal(isToken(reference.token), true);
  assert.equal(isToken(reference.token.toLowerCase()), true);
  assert.equal(isToken(reference.token.slice(0, 30)), false);
  assert.equal(isToken(reference.token + reference.token), false);
  assert.equal(isToken(reference.token.replace('1', 'x')), false);
  assert.equal(isToken(undefined), false);
  assert.throws(() => tokenKey('nope'), TypeError);
});
