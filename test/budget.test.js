'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseBudget, parseScaledNumber, computeStatus, WARN_THRESHOLD } = require('../lib/budget');

test('parses USD with $ marker', () => {
  assert.deepEqual(parseBudget('$5'), { kind: 'usd', usd: 5 });
  assert.deepEqual(parseBudget('$2.50'), { kind: 'usd', usd: 2.5 });
});

test('parses USD with word markers', () => {
  assert.deepEqual(parseBudget('5 usd'), { kind: 'usd', usd: 5 });
  assert.deepEqual(parseBudget('10 dollars'), { kind: 'usd', usd: 10 });
});

test('parses tokens with k/m suffixes', () => {
  assert.deepEqual(parseBudget('500k tokens'), { kind: 'tokens', tokens: 500000 });
  assert.deepEqual(parseBudget('2m tokens'), { kind: 'tokens', tokens: 2000000 });
});

test('bare number defaults to tokens', () => {
  assert.deepEqual(parseBudget('500000'), { kind: 'tokens', tokens: 500000 });
});

test('parseScaledNumber handles scale suffixes and decimals', () => {
  assert.equal(parseScaledNumber('500k'), 500000);
  assert.equal(parseScaledNumber('2.5m'), 2500000);
  assert.equal(parseScaledNumber('5'), 5);
  assert.equal(parseScaledNumber('nope'), null);
});

test('rejects empty, non-numeric, non-positive, and ambiguous input', () => {
  assert.throws(() => parseBudget(''), /No budget amount/);
  assert.throws(() => parseBudget('lots'), /Could not parse/);
  assert.throws(() => parseBudget('$0'), /greater than zero/);
  assert.throws(() => parseBudget('$5 in tokens'), /ambiguous/);
  assert.throws(() => parseBudget(null), /must be a string/);
});

test('computeStatus reports no-budget cleanly', () => {
  const s = computeStatus(null, { costUsd: 1 });
  assert.equal(s.hasBudget, false);
  assert.equal(s.over, false);
  assert.equal(s.warn, false);
});

test('computeStatus computes USD spend, remaining, and fraction', () => {
  const s = computeStatus({ kind: 'usd', usd: 5 }, { costUsd: 2 });
  assert.equal(s.spent, 2);
  assert.equal(s.remaining, 3);
  assert.equal(s.fraction, 0.4);
  assert.equal(s.over, false);
  assert.equal(s.warn, false);
});

test('computeStatus flags warn at the threshold and over past the limit', () => {
  const warn = computeStatus({ kind: 'usd', usd: 5 }, { costUsd: 5 * WARN_THRESHOLD });
  assert.equal(warn.warn, true);
  assert.equal(warn.over, false);

  const over = computeStatus({ kind: 'tokens', tokens: 1000 }, { tokens: 1200 });
  assert.equal(over.over, true);
  assert.equal(over.warn, true);
  assert.equal(over.remaining, -200);
});

test('computeStatus uses the right spend field per budget kind', () => {
  const tokenBudget = computeStatus({ kind: 'tokens', tokens: 1000 }, { costUsd: 999, tokens: 100 });
  assert.equal(tokenBudget.spent, 100); // ignores costUsd
});
