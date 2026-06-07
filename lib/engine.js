'use strict';

/**
 * Pure-ish engine logic for cc-budget. Every function takes plain input objects
 * (already parsed from argv/stdin) and returns a result describing what to print
 * — no direct stdin/stdout. This keeps the I/O shell (`bin/cc-budget.js`) tiny
 * and makes every behavior unit-testable in-process.
 *
 * State is keyed by working directory (see lib/state.js) so the command, hooks,
 * and statusline — three separate processes — all resolve the same record.
 * Side effects are limited to the state store (filesystem), which tests redirect
 * via CC_BUDGET_STATE_DIR.
 */

const state = require('./state');
const budgetLib = require('./budget');
const format = require('./format');
const { summarizeTranscript } = require('./transcript');

const NON_READONLY_TOOLS = new Set(['Edit', 'Write', 'MultiEdit', 'NotebookEdit', 'Bash']);

/* ----------------------------- command layer ----------------------------- */

/** `/budget set <amount>`. @returns {{ text: string, ok: boolean }} */
function setBudgetCommand(argString, cwd) {
  let budget;
  try {
    budget = budgetLib.parseBudget(argString);
  } catch (err) {
    return { text: `Could not set budget: ${err.message}`, ok: false };
  }
  state.setBudget(cwd, budget);
  const label =
    budget.kind === 'usd'
      ? format.formatUsd(budget.usd)
      : `${format.formatTokens(budget.tokens)} tokens`;
  return { text: `Budget set to ${label} for this project.`, ok: true };
}

/** `/budget clear`. @returns {{ text: string, ok: boolean }} */
function clearBudgetCommand(cwd) {
  state.clearBudget(cwd);
  return { text: 'Budget cleared.', ok: true };
}

/** `/budget status [--json]`. @returns {{ text: string, ok: boolean }} */
function statusCommand(cwd, { json = false } = {}) {
  const project = state.readProject(cwd);
  const budget = state.budgetFromState(project);
  const spend = currentSpend(project);
  const status = budgetLib.computeStatus(budget, spend);

  if (json) {
    return { text: JSON.stringify({ ...status, spend }), ok: true };
  }
  return {
    text: format.statusBlock(status, { source: spend.source, usedFallback: spend.usedFallback }),
    ok: true,
  };
}

/* --------------------------- statusline layer ---------------------------- */

/**
 * Process a statusline payload: persist authoritative cost/tokens for the cwd
 * and return the segment to print.
 * @returns {string}
 */
function statusline(input) {
  const cwd = cwdOf(input);
  const costUsd =
    input.cost && typeof input.cost.total_cost_usd === 'number'
      ? input.cost.total_cost_usd
      : undefined;
  const tokens = pickTokens(input.context_window || {});

  if (cwd) {
    state.updateProject(cwd, {
      lastCostUsd: costUsd,
      lastTokens: tokens,
      model: input.model && input.model.id,
      sessionId: input.session_id,
    });
  }

  const project = cwd ? state.readProject(cwd) : {};
  const budget = state.budgetFromState(project);
  const status = budgetLib.computeStatus(budget, { costUsd, tokens });
  return format.statuslineSegment(status, { costUsd });
}

/* ------------------------------- hook layer ------------------------------ */

/**
 * Process a hook event. Returns the JSON string to print, or '' for "no output".
 * @param {string} event sessionstart|userpromptsubmit|pretooluse
 */
function hook(event, input) {
  switch (event) {
    case 'sessionstart':
      return hookSessionStart(input);
    case 'userpromptsubmit':
      return hookUserPromptSubmit(input);
    case 'pretooluse':
      return hookPreToolUse(input);
    default:
      return '';
  }
}

function hookSessionStart(input) {
  const budget = state.budgetFromState(state.readProject(cwdOf(input)));
  if (!budget) {
    return '';
  }
  const label =
    budget.kind === 'usd' ? format.formatUsd(budget.usd) : `${budget.tokens} tokens`;
  return contextEvent('SessionStart', `cc-budget: a budget of ${label} is active for this project.`);
}

function hookUserPromptSubmit(input) {
  const project = state.readProject(cwdOf(input));
  const budget = state.budgetFromState(project);
  if (!budget) {
    return '';
  }
  const status = budgetLib.computeStatus(budget, currentSpend(project, input.transcript_path));
  return contextEvent('UserPromptSubmit', budgetGuidance(status));
}

function hookPreToolUse(input) {
  // Never block cc-budget's own commands — otherwise `/budget set` (which runs
  // as a Bash call to the engine) blocks itself once over budget, leaving no way
  // to raise or clear the budget. The escape hatch must always be reachable.
  if (isCcBudgetCommand(input)) {
    return '';
  }
  const project = state.readProject(cwdOf(input));
  const budget = state.budgetFromState(project);
  if (!budget) {
    return '';
  }
  const status = budgetLib.computeStatus(budget, currentSpend(project, input.transcript_path));
  if (status.over && NON_READONLY_TOOLS.has(input.tool_name)) {
    return JSON.stringify({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'deny',
        permissionDecisionReason:
          `cc-budget: over budget by ${describeOverage(status)}. Blocking ${input.tool_name} so the ` +
          'session stays within budget. Summarize what remains and stop, or raise the budget with `/budget set`.',
      },
    });
  }
  return '';
}

/* ------------------------------- helpers --------------------------------- */

/** The working directory for a payload: explicit cwd, else workspace.current_dir. */
function cwdOf(input) {
  return input.cwd || (input.workspace && input.workspace.current_dir) || '';
}

/**
 * True when a PreToolUse payload is the cc-budget engine invoking itself via
 * Bash (e.g. `node ".../cc-budget.js" set '$3'`). Such calls must bypass the
 * over-budget guard so the budget can always be raised or cleared.
 */
function isCcBudgetCommand(input) {
  if (input.tool_name !== 'Bash') {
    return false;
  }
  const cmd = input.tool_input && input.tool_input.command;
  return typeof cmd === 'string' && /cc-budget\.js/.test(cmd);
}

/**
 * Determine current spend for a project. Prefer the statusline-persisted cost
 * (authoritative, client-side); fall back to the transcript when a path is
 * available (always needed for token-mode spend, and for cost when the
 * statusline hasn't run — e.g. it isn't wired up).
 */
function currentSpend(project, transcriptPath) {
  const budget = state.budgetFromState(project);
  const wantTokens = budget && budget.kind === 'tokens';
  const haveCost = typeof project.lastCostUsd === 'number';
  const haveTokens = typeof project.lastTokens === 'number';

  if (!wantTokens && haveCost && !transcriptPath) {
    return { costUsd: project.lastCostUsd, tokens: project.lastTokens || 0, source: 'statusline' };
  }
  if (transcriptPath) {
    const t = summarizeTranscript(transcriptPath);
    return {
      costUsd: haveCost ? project.lastCostUsd : t.costUsd,
      tokens: t.tokens.total,
      usedFallback: t.usedFallback,
      source: haveCost ? 'statusline+transcript' : 'transcript',
    };
  }
  return {
    costUsd: haveCost ? project.lastCostUsd : 0,
    tokens: haveTokens ? project.lastTokens : 0,
    source: 'statusline',
  };
}

function budgetGuidance(status) {
  if (status.over) {
    return (
      `cc-budget: OVER BUDGET (${describeOverage(status)} past the limit). ` +
      'Non-readonly tools are blocked. Wrap up: summarize progress and stop without making further edits.'
    );
  }
  const pct = Math.round(status.fraction * 100);
  if (status.warn) {
    return (
      `cc-budget: ${pct}% of budget used. Scope the remaining work to fit the budget — ` +
      'prefer finishing the most important part over expanding scope.'
    );
  }
  const remaining =
    status.kind === 'usd'
      ? format.formatUsd(status.remaining)
      : `${format.formatTokens(status.remaining)} tokens`;
  return `cc-budget: ${pct}% of budget used, ${remaining} remaining.`;
}

function describeOverage(status) {
  const over = status.spent - status.limit;
  return status.kind === 'usd' ? format.formatUsd(over) : `${format.formatTokens(over)} tokens`;
}

function pickTokens(cw) {
  if (typeof cw.total_input_tokens === 'number' || typeof cw.total_output_tokens === 'number') {
    return (cw.total_input_tokens || 0) + (cw.total_output_tokens || 0);
  }
  return 0;
}

function contextEvent(eventName, text) {
  return JSON.stringify({ hookSpecificOutput: { hookEventName: eventName, additionalContext: text } });
}

module.exports = {
  NON_READONLY_TOOLS,
  setBudgetCommand,
  clearBudgetCommand,
  statusCommand,
  statusline,
  hook,
  currentSpend,
  budgetGuidance,
  describeOverage,
};
