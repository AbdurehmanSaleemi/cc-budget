'use strict';

const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

// Point state at a fresh temp dir BEFORE requiring the module; stateDir() reads
// the env var on each call, so a per-test reset keeps cases isolated.
let tmp;
const CWD = '/some/project';
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-budget-state-'));
  process.env.CC_BUDGET_STATE_DIR = tmp;
});

const state = require('../lib/state');

test('stateDir honors CC_BUDGET_STATE_DIR', () => {
  assert.equal(state.stateDir(), tmp);
});

test('readProject returns {} for an unknown cwd', () => {
  assert.deepEqual(state.readProject('/never/seen'), {});
});

test('updateProject merges immutably and stamps cwd + updatedAt', () => {
  const first = state.updateProject(CWD, { lastCostUsd: 1 });
  assert.equal(first.lastCostUsd, 1);
  assert.equal(first.cwd, CWD);
  assert.ok(first.updatedAt);

  const second = state.updateProject(CWD, { lastTokens: 50 });
  assert.equal(second.lastCostUsd, 1); // preserved
  assert.equal(second.lastTokens, 50); // added
});

test('different cwds get different files', () => {
  state.updateProject('/a', { budgetUsd: 1 });
  state.updateProject('/b', { budgetUsd: 2 });
  assert.equal(state.readProject('/a').budgetUsd, 1);
  assert.equal(state.readProject('/b').budgetUsd, 2);
  assert.notEqual(state.projectFile('/a'), state.projectFile('/b'));
});

test('setBudget stores USD and clears tokens; budgetFromState reads it back', () => {
  state.setBudget(CWD, { kind: 'usd', usd: 5 });
  const s = state.readProject(CWD);
  assert.equal(s.budgetUsd, 5);
  assert.equal(s.budgetTokens, null);
  assert.deepEqual(state.budgetFromState(s), { kind: 'usd', usd: 5 });
});

test('setBudget stores tokens and clears USD', () => {
  state.setBudget(CWD, { kind: 'tokens', tokens: 500000 });
  const s = state.readProject(CWD);
  assert.equal(s.budgetTokens, 500000);
  assert.equal(s.budgetUsd, null);
  assert.deepEqual(state.budgetFromState(s), { kind: 'tokens', tokens: 500000 });
});

test('clearBudget removes both units', () => {
  state.setBudget(CWD, { kind: 'usd', usd: 5 });
  state.clearBudget(CWD);
  assert.equal(state.budgetFromState(state.readProject(CWD)), null);
});

test('budgetFromState returns null when no budget present', () => {
  assert.equal(state.budgetFromState({}), null);
  assert.equal(state.budgetFromState({ budgetUsd: null, budgetTokens: null }), null);
});
