'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');

/**
 * Persistent state for cc-budget, keyed by working directory.
 *
 * Why cwd and not session id: three separate processes need to share this state
 * — the `/budget` command (runs in a plain Bash shell), the hooks, and the
 * statusline. The only key all three reliably know is the project working
 * directory: the command has process.cwd(); hooks and the statusline receive
 * `cwd` on stdin. The session id is NOT visible to the command, so keying by it
 * meant the command could never find the budget. cwd is the stable join key.
 *
 * Layout (under the state dir):
 *   proj-<sha1(cwd)>.json -> { cwd, budgetUsd?, budgetTokens?, lastCostUsd?, lastTokens?, model?, sessionId?, updatedAt }
 *
 * The state dir is a single fixed location (~/.cc-budget/state) so every process
 * agrees regardless of how it was invoked. Tests override it via
 * CC_BUDGET_STATE_DIR. All mutations are immutable-style: read, build a new
 * object, write it back.
 */

/** Resolve the state directory. Fixed by default so all processes agree. */
function stateDir() {
  if (process.env.CC_BUDGET_STATE_DIR) {
    return process.env.CC_BUDGET_STATE_DIR;
  }
  return path.join(os.homedir(), '.cc-budget', 'state');
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

function writeJson(file, obj) {
  ensureDir(path.dirname(file));
  fs.writeFileSync(file, JSON.stringify(obj, null, 2) + '\n');
}

/** Path to the per-project state file for a working directory. */
function projectFile(cwd) {
  const hash = crypto.createHash('sha1').update(String(cwd || '')).digest('hex').slice(0, 16);
  return path.join(stateDir(), `proj-${hash}.json`);
}

/** Read a project's state, or an empty object if none exists yet. */
function readProject(cwd) {
  return readJson(projectFile(cwd)) || {};
}

/**
 * Merge a patch into a project's state immutably and persist it.
 * @returns {object} the new state
 */
function updateProject(cwd, patch) {
  const current = readProject(cwd);
  const next = { ...current, ...patch, cwd, updatedAt: nowIso() };
  writeJson(projectFile(cwd), next);
  return next;
}

/**
 * Extract the normalized budget object from a project state, or null.
 * @returns {{ kind: 'usd', usd: number } | { kind: 'tokens', tokens: number } | null}
 */
function budgetFromState(state) {
  if (state && typeof state.budgetUsd === 'number') {
    return { kind: 'usd', usd: state.budgetUsd };
  }
  if (state && typeof state.budgetTokens === 'number') {
    return { kind: 'tokens', tokens: state.budgetTokens };
  }
  return null;
}

/** Persist a normalized budget for a project, clearing the other unit. */
function setBudget(cwd, budget) {
  if (budget.kind === 'usd') {
    return updateProject(cwd, { budgetUsd: budget.usd, budgetTokens: null });
  }
  return updateProject(cwd, { budgetTokens: budget.tokens, budgetUsd: null });
}

/** Remove any budget from a project. */
function clearBudget(cwd) {
  return updateProject(cwd, { budgetUsd: null, budgetTokens: null });
}

function nowIso() {
  return new Date().toISOString();
}

module.exports = {
  stateDir,
  projectFile,
  readProject,
  updateProject,
  budgetFromState,
  setBudget,
  clearBudget,
};
