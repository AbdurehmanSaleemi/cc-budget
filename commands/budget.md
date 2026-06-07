---
description: Set, inspect, clear, or plan against a token/USD budget for this project.
argument-hint: "set $5 | set 500k tokens | status | clear | plan <goal>"
allowed-tools: Bash(node:*)
---

You are the dispatcher for the `cc-budget` plugin. The user invoked `/budget` with
arguments: **$ARGUMENTS**

The engine lives at `${CLAUDE_PLUGIN_ROOT}/bin/cc-budget.js`. Run it with Node.

**IMPORTANT — quoting:** Always wrap the amount/argument in SINGLE quotes when you call the
engine, e.g. `set '$0.50'`. A dollar sign like `$5` is expanded by the shell if unquoted
(`$5` becomes empty, `$0.5` becomes garbage), so the single quotes are required.

Interpret the first word of the arguments:

- **`set ...`** — Run: `node "${CLAUDE_PLUGIN_ROOT}/bin/cc-budget.js" set '<amount>'`
  where `<amount>` is the rest of the arguments, wrapped in single quotes exactly as the user
  typed them. Then relay the engine's output verbatim. The engine accepts: `$5`, `5 usd`,
  `0.50 usd`, `500k tokens`, `2m tokens` (a bare number is treated as tokens).

- **`status`** — Run: `node "${CLAUDE_PLUGIN_ROOT}/bin/cc-budget.js" status` and relay the output.

- **`clear`** — Run: `node "${CLAUDE_PLUGIN_ROOT}/bin/cc-budget.js" clear` and relay the output.

- **`plan <goal>`** — This is the feasibility step. Do the following:
  1. Run: `node "${CLAUDE_PLUGIN_ROOT}/bin/cc-budget.js" status --json` to read the remaining
     budget (USD or tokens) and current spend.
  2. Then, **at low effort** (a quick estimate, not a deep dive — do NOT start editing files),
     assess the goal "**<the rest of the arguments after `plan`>**" against the remaining budget.
     Produce a short, concrete report:
     - **Fits / Tight / Won't fit** — a one-line verdict.
     - **What's achievable** within the remaining budget.
     - **What won't fit** and should be deferred or dropped.
     - **Suggested scope** — the smallest version of the goal that fits, as a brief bullet list.
     Keep it under ~150 words. This is a planning step only: make no code changes.

- **No arguments, or unrecognized** — Briefly show usage:
  `/budget set $5` · `/budget set 500k tokens` · `/budget status` · `/budget clear` · `/budget plan <goal>`

Be concise. For `set`/`status`/`clear`, the engine output is the answer — don't embellish it.
