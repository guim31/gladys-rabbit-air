// -----------------------------------------------------------------------------
// Integration configuration: defaults (they mirror the `default` values of the
// manifest `config_schema`, see test/manifest.test.js) and normalization, so
// the rest of the code never deals with strings, blanks or `undefined`.
//
// Up to three purifiers, each an address and its access token (a `secret`
// field, never logged).
// -----------------------------------------------------------------------------

import { RABBIT_PORT, isToken } from './rabbit/protocol.js';

export const LANGUAGES = ['en', 'fr', 'de', 'es'];

export const SLOTS = [1, 2, 3];

// Seconds between two reads of every purifier (`poll_interval` options).
export const POLL_INTERVALS = [10, 15, 30, 60, 120];

export const DEFAULT_CONFIG = {
  purifier_1_host: '',
  purifier_2_host: '',
  purifier_3_host: '',
  poll_interval: '30',
  language: 'fr',
};

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})(?::(\d{1,5}))?$/;

/**
 * An IPv4 address, with an optional port (a test device). Null when invalid.
 * @param {unknown} raw
 * @returns {{ host: string, port: number } | null}
 */
export function parseHost(raw) {
  const match = typeof raw === 'string' ? raw.trim().match(IPV4) : null;
  if (!match || !match.slice(1, 5).every((part) => Number(part) <= 255)) {
    return null;
  }
  const port = match[5] === undefined ? RABBIT_PORT : Number(match[5]);
  if (port < 1 || port > 65535) {
    return null;
  }
  // Leading zeros would make another string for the same address.
  return { host: match.slice(1, 5).map(Number).join('.'), port };
}

const pick = (value, allowed, fallback) => {
  const number = Number(value);
  return allowed.includes(number) ? number : Number(fallback);
};

/**
 * @param {Record<string, unknown>} raw the configuration returned by the SDK
 * @returns {{ purifiers: Array<{ slot: number, host: string, port: number, token: string }>,
 *   problems: Array<{ slot: number, problem: 'host' | 'token' }>, pollSeconds: number,
 *   language: string }}
 */
export function normalizeConfig(raw = {}) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const purifiers = [];
  const problems = [];
  for (const slot of SLOTS) {
    const hostText = String(source[`purifier_${slot}_host`] ?? '').trim();
    const token = String(source[`purifier_${slot}_token`] ?? '')
      .trim()
      .replace(/[\s-]/g, '');
    if (!hostText && !token) {
      continue;
    }
    const address = parseHost(hostText);
    if (!address) {
      problems.push({ slot, problem: 'host' });
    } else if (!isToken(token)) {
      problems.push({ slot, problem: 'token' });
    } else if (
      !purifiers.some((known) => known.host === address.host && known.port === address.port)
    ) {
      purifiers.push({ slot, ...address, token: token.toLowerCase() });
    }
  }
  return {
    purifiers,
    problems,
    pollSeconds: pick(source.poll_interval, POLL_INTERVALS, DEFAULT_CONFIG.poll_interval),
    language: LANGUAGES.includes(source.language) ? source.language : DEFAULT_CONFIG.language,
  };
}
