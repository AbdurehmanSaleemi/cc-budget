'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const pricing = require('../lib/pricing');

test('base rates include the three current models', () => {
  assert.equal(pricing.BASE_RATES['claude-opus-4-8'].input, 5.0);
  assert.equal(pricing.BASE_RATES['claude-opus-4-8'].output, 25.0);
  assert.equal(pricing.BASE_RATES['claude-sonnet-4-6'].input, 3.0);
  assert.equal(pricing.BASE_RATES['claude-haiku-4-5'].output, 5.0);
});

test('cache rates are derived from input via documented multipliers', () => {
  const { rates } = pricing.getRates('claude-opus-4-8');
  assert.equal(rates.cacheWrite5m, 6.25); // 5.0 * 1.25
  assert.equal(rates.cacheWrite1h, 10.0); // 5.0 * 2
  assert.equal(rates.cacheRead, 0.5); // 5.0 * 0.1

  const sonnet = pricing.getRates('claude-sonnet-4-6').rates;
  assert.equal(sonnet.cacheRead, 0.3); // 3.0 * 0.1 — no float noise
});

test('resolveModelKey matches dated and bracketed ids by prefix', () => {
  assert.deepEqual(pricing.resolveModelKey('claude-haiku-4-5-20251001'), {
    key: 'claude-haiku-4-5',
    isFallback: false,
  });
  assert.deepEqual(pricing.resolveModelKey('claude-opus-4-8[1m]'), {
    key: 'claude-opus-4-8',
    isFallback: false,
  });
});

test('unknown model ids fall back to Opus and flag it', () => {
  const { key, isFallback } = pricing.resolveModelKey('claude-future-9-9');
  assert.equal(key, 'claude-opus-4-8');
  assert.equal(isFallback, true);

  const undef = pricing.resolveModelKey(undefined);
  assert.equal(undef.isFallback, true);
});

test('costFor multiplies token counts by rates and divides by 1M', () => {
  // 1M input + 1M output on Sonnet = $3 + $15 = $18
  const r = pricing.costFor('claude-sonnet-4-6', { input: 1e6, output: 1e6 });
  assert.equal(r.cost, 18.0);
  assert.equal(r.isFallback, false);
});

test('costFor includes cache write (5m) and cache read tokens', () => {
  // Opus: 1M cacheWrite5m ($6.25) + 1M cacheRead ($0.50) = $6.75
  const r = pricing.costFor('claude-opus-4-8', {
    cacheWrite: 1e6,
    cacheRead: 1e6,
  });
  assert.equal(r.cost, 6.75);
});

test('costFor on unknown model uses fallback rates and reports it', () => {
  const r = pricing.costFor('mystery', { input: 1e6 });
  assert.equal(r.cost, 5.0); // Opus input rate
  assert.equal(r.isFallback, true);
  assert.equal(r.model, 'claude-opus-4-8');
});
