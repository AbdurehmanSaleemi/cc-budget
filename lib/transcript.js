'use strict';

const fs = require('node:fs');
const { costFor } = require('./pricing');

/**
 * Parse a Claude Code transcript (JSONL) and sum token usage + USD cost.
 *
 * Each assistant entry carries a `message.usage` object with input_tokens,
 * output_tokens, cache_creation_input_tokens, and cache_read_input_tokens, plus
 * a `model` id (on the entry or nested under `message.model`). We sum tokens
 * across the session and price each entry by its own model so mixed-model
 * sessions (e.g. a Haiku subagent step) are costed correctly.
 *
 * The transcript format is not formally specified, so this is defensive: any
 * line that doesn't parse or lacks usage is skipped rather than throwing.
 */

/**
 * @param {string} transcriptPath absolute path to the .jsonl transcript
 * @returns {{
 *   tokens: { input: number, output: number, cacheCreation: number, cacheRead: number, total: number },
 *   costUsd: number,
 *   usedFallback: boolean,
 *   entries: number
 * }}
 */
function summarizeTranscript(transcriptPath) {
  let raw = '';
  try {
    raw = fs.readFileSync(transcriptPath, 'utf8');
  } catch {
    return emptySummary();
  }
  return summarizeLines(raw.split('\n'));
}

/**
 * Summarize from an array of JSONL lines (extracted for testability).
 * @param {string[]} lines
 */
function summarizeLines(lines) {
  const tokens = { input: 0, output: 0, cacheCreation: 0, cacheRead: 0, total: 0 };
  let costUsd = 0;
  let usedFallback = false;
  let entries = 0;

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed === '') {
      continue;
    }
    let obj;
    try {
      obj = JSON.parse(trimmed);
    } catch {
      continue;
    }
    const usage = extractUsage(obj);
    if (!usage) {
      continue;
    }
    entries += 1;

    const input = num(usage.input_tokens);
    const output = num(usage.output_tokens);
    const cacheCreation = num(usage.cache_creation_input_tokens);
    const cacheRead = num(usage.cache_read_input_tokens);

    tokens.input += input;
    tokens.output += output;
    tokens.cacheCreation += cacheCreation;
    tokens.cacheRead += cacheRead;

    const model = extractModel(obj);
    const priced = costFor(model, {
      input,
      output,
      cacheWrite: cacheCreation,
      cacheRead,
    });
    costUsd += priced.cost;
    if (priced.isFallback) {
      usedFallback = true;
    }
  }

  tokens.total = tokens.input + tokens.output + tokens.cacheCreation + tokens.cacheRead;
  return {
    tokens,
    costUsd: Math.round(costUsd * 1e6) / 1e6,
    usedFallback,
    entries,
  };
}

/** Pull the usage object whether it sits at top level or under `message`. */
function extractUsage(obj) {
  if (obj && obj.message && obj.message.usage && typeof obj.message.usage === 'object') {
    return obj.message.usage;
  }
  if (obj && obj.usage && typeof obj.usage === 'object') {
    return obj.usage;
  }
  return null;
}

/** Pull the model id whether it sits at top level or under `message`. */
function extractModel(obj) {
  if (obj && obj.message && typeof obj.message.model === 'string') {
    return obj.message.model;
  }
  if (obj && typeof obj.model === 'string') {
    return obj.model;
  }
  return undefined;
}

function num(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

function emptySummary() {
  return {
    tokens: { input: 0, output: 0, cacheCreation: 0, cacheRead: 0, total: 0 },
    costUsd: 0,
    usedFallback: false,
    entries: 0,
  };
}

module.exports = { summarizeTranscript, summarizeLines };
