'use strict';

const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');

let tmp;
const CWD = '/fake/project';
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-budget-engine-'));
  process.env.CC_BUDGET_STATE_DIR = tmp;
});

const engine = require('../lib/engine');
const state = require('../lib/state');

test('NON_READONLY_TOOLS gates exactly the mutating tools', () => {
  for (const t of ['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'Bash']) {
    assert.ok(engine.NON_READONLY_TOOLS.has(t));
  }
  for (const t of ['Read', 'Grep', 'Glob', 'WebFetch']) {
    assert.ok(!engine.NON_READONLY_TOOLS.has(t));
  }
});

test('setBudgetCommand persists a USD budget for the cwd (no session needed)', () => {
  const r = engine.setBudgetCommand('$5', CWD);
  assert.equal(r.ok, true);
  assert.match(r.text, /\$5\.00/);
  assert.deepEqual(state.budgetFromState(state.readProject(CWD)), { kind: 'usd', usd: 5 });
});

test('setBudgetCommand handles sub-dollar amounts like $0.50', () => {
  const r = engine.setBudgetCommand('$0.50', CWD);
  assert.equal(r.ok, true);
  assert.equal(state.readProject(CWD).budgetUsd, 0.5);
});

test('setBudgetCommand reports parse errors', () => {
  const r = engine.setBudgetCommand('lots', CWD);
  assert.equal(r.ok, false);
  assert.match(r.text, /Could not set budget/);
});

test('clearBudgetCommand removes the budget', () => {
  engine.setBudgetCommand('500k tokens', CWD);
  engine.clearBudgetCommand(CWD);
  assert.equal(state.budgetFromState(state.readProject(CWD)), null);
});

test('statusCommand returns JSON and text shapes', () => {
  engine.setBudgetCommand('$10', CWD);
  state.updateProject(CWD, { lastCostUsd: 4 });

  const json = JSON.parse(engine.statusCommand(CWD, { json: true }).text);
  assert.equal(json.kind, 'usd');
  assert.equal(json.spent, 4);
  assert.equal(json.remaining, 6);

  const text = engine.statusCommand(CWD, { json: false }).text;
  assert.match(text, /Budget:\s+\$10\.00/);
  assert.match(text, /40%/);
});

test('statusline persists cost and returns a colored segment', () => {
  const seg = engine.statusline({
    session_id: 's2',
    cwd: CWD,
    cost: { total_cost_usd: 0.42 },
    model: { id: 'claude-opus-4-8' },
    context_window: { total_input_tokens: 8000, total_output_tokens: 1200 },
  });
  assert.match(seg, /\$0\.42/); // no budget yet -> spend-only
  assert.equal(state.readProject(CWD).lastCostUsd, 0.42);
});

test('statusline reads cwd from workspace.current_dir when cwd is absent', () => {
  engine.setBudgetCommand('$1', CWD);
  const seg = engine.statusline({
    workspace: { current_dir: CWD },
    cost: { total_cost_usd: 1.5 },
  });
  assert.match(seg, /150%/);
});

test('hook sessionstart injects an active budget for the cwd', () => {
  engine.setBudgetCommand('$5', CWD);
  const out = engine.hook('sessionstart', { cwd: CWD });
  assert.match(out, /budget of \$5\.00 is active/);
});

test('hook sessionstart is silent with no budget', () => {
  assert.equal(engine.hook('sessionstart', { cwd: CWD }), '');
});

test('hook userpromptsubmit injects escalating guidance', () => {
  engine.setBudgetCommand('$10', CWD);
  state.updateProject(CWD, { lastCostUsd: 9 });
  const warn = engine.hook('userpromptsubmit', { cwd: CWD });
  assert.match(warn, /Scope the remaining work/);

  state.updateProject(CWD, { lastCostUsd: 12 });
  const over = engine.hook('userpromptsubmit', { cwd: CWD });
  assert.match(over, /OVER BUDGET/);
});

test('hook pretooluse denies mutating tools over budget, allows readonly', () => {
  engine.setBudgetCommand('$1', CWD);
  state.updateProject(CWD, { lastCostUsd: 1.5 });

  const denied = JSON.parse(engine.hook('pretooluse', { cwd: CWD, tool_name: 'Edit' }));
  assert.equal(denied.hookSpecificOutput.permissionDecision, 'deny');
  assert.match(denied.hookSpecificOutput.permissionDecisionReason, /over budget by \$0\.50/);

  assert.equal(engine.hook('pretooluse', { cwd: CWD, tool_name: 'Read' }), '');
});

test('hook pretooluse never blocks cc-budget own commands (escape hatch)', () => {
  engine.setBudgetCommand('$0.50', CWD);
  state.updateProject(CWD, { lastCostUsd: 0.52 }); // over budget

  // A normal Bash command is blocked...
  const blocked = engine.hook('pretooluse', {
    cwd: CWD,
    tool_name: 'Bash',
    tool_input: { command: 'npm run build' },
  });
  assert.match(blocked, /deny/);

  // ...but raising the budget via the engine is allowed despite being over.
  const raise = engine.hook('pretooluse', {
    cwd: CWD,
    tool_name: 'Bash',
    tool_input: { command: 'node "/x/cc-budget.js" set \'$3\'' },
  });
  assert.equal(raise, '');
});

test('hook pretooluse does not deny when within budget', () => {
  engine.setBudgetCommand('$10', CWD);
  state.updateProject(CWD, { lastCostUsd: 1 });
  assert.equal(engine.hook('pretooluse', { cwd: CWD, tool_name: 'Edit' }), '');
});

test('hook returns empty for unknown events and no-budget projects', () => {
  assert.equal(engine.hook('mystery', { cwd: CWD }), '');
  assert.equal(engine.hook('pretooluse', { cwd: '/no/budget', tool_name: 'Edit' }), '');
});

test('currentSpend parses the transcript for token-mode budgets', () => {
  const file = path.join(tmp, 't.jsonl');
  fs.writeFileSync(
    file,
    JSON.stringify({ model: 'claude-opus-4-8', usage: { input_tokens: 1000, output_tokens: 500 } }) + '\n'
  );
  const project = { budgetTokens: 5000 };
  const spend = engine.currentSpend(project, file);
  assert.equal(spend.tokens, 1500);
  assert.equal(spend.source, 'transcript');
});

test('currentSpend falls back to transcript cost when statusline never ran (USD budget)', () => {
  const file = path.join(tmp, 't2.jsonl');
  // 1M output on Opus = $25
  fs.writeFileSync(file, JSON.stringify({ model: 'claude-opus-4-8', usage: { output_tokens: 1e6 } }) + '\n');
  const project = { budgetUsd: 50 }; // no lastCostUsd persisted
  const spend = engine.currentSpend(project, file);
  assert.equal(spend.costUsd, 25);
  assert.equal(spend.source, 'transcript');
});
