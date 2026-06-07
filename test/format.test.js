'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { computeStatus } = require('../lib/budget');
const fmt = require('../lib/format');

/** Strip ANSI so assertions read on the visible text. */
function plain(s) {
  // eslint-disable-next-line no-control-regex
  return s.replace(/\x1b\[[0-9]*m/g, '');
}

test('formatTokens is compact', () => {
  assert.equal(fmt.formatTokens(500), '500');
  assert.equal(fmt.formatTokens(1500), '1.5k');
  assert.equal(fmt.formatTokens(2_000_000), '2.0M');
});

test('color thresholds: green < 80%, yellow 80-100%, red > 100%', () => {
  assert.equal(fmt.colorForFraction(0.5), fmt.ANSI.green);
  assert.equal(fmt.colorForFraction(0.8), fmt.ANSI.yellow);
  assert.equal(fmt.colorForFraction(1.5), fmt.ANSI.red);
});

test('statusline segment shows spend/limit/percent for USD', () => {
  const status = computeStatus({ kind: 'usd', usd: 5 }, { costUsd: 0.42 });
  assert.equal(plain(fmt.statuslineSegment(status, { costUsd: 0.42 })), '💰 $0.42 / $5.00 · 8%');
});

test('statusline segment shows token budget compactly', () => {
  const status = computeStatus({ kind: 'tokens', tokens: 500000 }, { tokens: 250000 });
  assert.equal(plain(fmt.statuslineSegment(status, {})), '💰 250.0k / 500.0k tok · 50%');
});

test('statusline segment falls back to spend-only when no budget', () => {
  const status = computeStatus(null, {});
  assert.equal(plain(fmt.statuslineSegment(status, { costUsd: 0.42 })), '💰 $0.42');
});

test('status block flags over-budget and fallback pricing', () => {
  const status = computeStatus({ kind: 'usd', usd: 1 }, { costUsd: 1.5 });
  const block = fmt.statusBlock(status, { usedFallback: true });
  assert.match(block, /OVER BUDGET/);
  assert.match(block, /fallback \(Opus\) pricing/);
});

test('status block explains absence of a budget', () => {
  const block = fmt.statusBlock(computeStatus(null, {}));
  assert.match(block, /No budget set/);
});
