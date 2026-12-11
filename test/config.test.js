import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CONFIG, normalizeConfig, parseHost } from '../src/config.js';

const TOKEN = '0123456789ABCDEF0123456789ABCDEF';

test('defaults: no purifier, 30 s, French names', () => {
  const config = normalizeConfig({});
  assert.deepEqual(config, { purifiers: [], problems: [], pollSeconds: 30, language: 'fr' });
  assert.deepEqual(normalizeConfig(undefined), config);
  assert.deepEqual(normalizeConfig(DEFAULT_CONFIG), config);
});

test('slots: address and token, cleaned; problems reported per slot', () => {
  const config = normalizeConfig({
    purifier_1_host: ' 192.0.2.10 ',
    purifier_1_token: '01234567-89AB CDEF0123456789ABCDEF',
    purifier_2_host: '192.0.2.300',
    purifier_2_token: TOKEN,
    purifier_3_host: '192.0.2.12',
    purifier_3_token: 'abc',
    poll_interval: '120',
    language: 'de',
  });
  assert.deepEqual(config.purifiers, [
    { slot: 1, host: '192.0.2.10', port: 9009, token: TOKEN.toLowerCase() },
  ]);
  assert.deepEqual(config.problems, [
    { slot: 2, problem: 'host' },
    { slot: 3, problem: 'token' },
  ]);
  assert.equal(config.pollSeconds, 120);
  assert.equal(config.language, 'de');
});

test('the same purifier twice is kept once; unknown interval and language fall back', () => {
  const config = normalizeConfig({
    purifier_1_host: '192.0.2.10',
    purifier_1_token: TOKEN,
    purifier_2_host: '192.0.2.010',
    purifier_2_token: TOKEN,
    poll_interval: '7',
    language: 'it',
  });
  assert.equal(config.purifiers.length, 1);
  assert.equal(config.pollSeconds, 30);
  assert.equal(config.language, 'fr');
});

test('parseHost: IPv4 with an optional port', () => {
  assert.deepEqual(parseHost('192.0.2.1'), { host: '192.0.2.1', port: 9009 });
  assert.deepEqual(parseHost('192.0.2.1:19009'), { host: '192.0.2.1', port: 19009 });
  for (const bad of ['', 'rabbit.local', '192.0.2', '192.0.2.1:0', '192.0.2.1:70000', null]) {
    assert.equal(parseHost(bad), null, String(bad));
  }
});
