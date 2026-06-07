#!/usr/bin/env node
'use strict';

/**
 * cc-budget I/O shell. Parses argv, reads stdin where needed, and prints what
 * lib/engine.js returns. All logic lives in the engine so it stays testable.
 *
 *   cc-budget set <amount>        (command)    set the session budget
 *   cc-budget clear               (command)    remove the session budget
 *   cc-budget status [--json]     (command)    report spend vs budget
 *   cc-budget statusline          (statusline) read stdin JSON, print segment
 *   cc-budget hook <event>        (hooks)      read stdin JSON, emit hook output
 */

const engine = require('../lib/engine');

function main() {
  const [, , cmd, ...rest] = process.argv;
  switch (cmd) {
    case 'set': {
      const r = engine.setBudgetCommand(rest.join(' '), process.cwd());
      printLine(r.text);
      if (!r.ok) process.exitCode = 1;
      return;
    }
    case 'clear':
      printLine(engine.clearBudgetCommand(process.cwd()).text);
      return;
    case 'status':
      printLine(engine.statusCommand(process.cwd(), { json: rest.includes('--json') }).text);
      return;
    case 'statusline':
      readStdin((input) => process.stdout.write(engine.statusline(input)));
      return;
    case 'hook':
      readStdin((input) => {
        const out = engine.hook(rest[0], input);
        if (out) printLine(out);
      });
      return;
    default:
      printLine('Usage: cc-budget <set|clear|status|statusline|hook>');
      process.exitCode = 2;
  }
}

function printLine(text) {
  process.stdout.write(text + '\n');
}

/** Read all of stdin, parse JSON, hand to fn. Never throws — a crash here must
 *  never interrupt a Claude Code session. */
function readStdin(fn) {
  let raw = '';
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => {
    raw += chunk;
  });
  process.stdin.on('end', () => {
    let input = {};
    try {
      input = raw.trim() ? JSON.parse(raw) : {};
    } catch {
      input = {};
    }
    try {
      fn(input);
    } catch {
      /* swallow — never break the session */
    }
  });
}

if (require.main === module) {
  main();
}
