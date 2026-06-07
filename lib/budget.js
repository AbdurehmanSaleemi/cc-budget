'use strict';

/**
 * Budget parsing and spend computation.
 *
 * A budget is either USD ({ kind: 'usd', usd: number }) or tokens
 * ({ kind: 'tokens', tokens: number }). Parsing accepts loose human input:
 *   "$5", "5usd", "5 dollars"            -> usd 5
 *   "500k tokens", "500000", "2m tokens" -> tokens
 * USD wins when a "$"/"usd"/"dollar" marker is present; otherwise a bare or
 * k/m-suffixed number is treated as tokens.
 */

const WARN_THRESHOLD = 0.8; // inject "wrap up" guidance at >= 80%

/**
 * Parse a `/budget set` argument string into a normalized budget object.
 * @param {string} raw
 * @returns {{ kind: 'usd', usd: number } | { kind: 'tokens', tokens: number }}
 * @throws {Error} when the input cannot be understood or is non-positive
 */
function parseBudget(raw) {
  if (typeof raw !== 'string') {
    throw new Error('Budget must be a string like "$5" or "500k tokens".');
  }
  const text = raw.trim().toLowerCase();
  if (text === '') {
    throw new Error('No budget amount provided. Try "$5" or "500k tokens".');
  }

  const isUsd = /\$|usd|dollar/.test(text);
  const isTokens = /tok|token/.test(text);

  const value = parseScaledNumber(text);
  if (value === null) {
    throw new Error(`Could not parse a number from "${raw}".`);
  }
  if (value <= 0) {
    throw new Error('Budget must be greater than zero.');
  }

  if (isUsd && !isTokens) {
    return { kind: 'usd', usd: value };
  }
  if (isTokens && !isUsd) {
    return { kind: 'tokens', tokens: Math.round(value) };
  }
  if (isUsd && isTokens) {
    throw new Error('Budget is ambiguous — specify either USD or tokens, not both.');
  }
  // No explicit marker: a bare number defaults to tokens.
  return { kind: 'tokens', tokens: Math.round(value) };
}

/**
 * Extract the first number from a string, honoring k/m/b scale suffixes.
 * "500k" -> 500000, "2.5m" -> 2500000, "5" -> 5.
 * @param {string} text lowercased
 * @returns {number|null}
 */
function parseScaledNumber(text) {
  const match = text.match(/(\d+(?:\.\d+)?)\s*([kmb])?/);
  if (!match) {
    return null;
  }
  const n = parseFloat(match[1]);
  if (Number.isNaN(n)) {
    return null;
  }
  const scale = { k: 1e3, m: 1e6, b: 1e9 }[match[2]] || 1;
  return n * scale;
}

/**
 * Compute spend status given a budget and the current spend.
 * @param {object} budget normalized budget (usd or tokens), or null/undefined
 * @param {{ costUsd?: number, tokens?: number }} spend
 * @returns {{
 *   hasBudget: boolean, kind?: string, limit?: number, spent?: number,
 *   remaining?: number, fraction?: number, over: boolean, warn: boolean
 * }}
 */
function computeStatus(budget, spend) {
  if (!budget) {
    return { hasBudget: false, over: false, warn: false };
  }
  const kind = budget.kind;
  const limit = kind === 'usd' ? budget.usd : budget.tokens;
  const spent = kind === 'usd' ? spend.costUsd || 0 : spend.tokens || 0;
  const fraction = limit > 0 ? spent / limit : 0;
  return {
    hasBudget: true,
    kind,
    limit,
    spent,
    remaining: limit - spent,
    fraction,
    over: spent > limit,
    warn: fraction >= WARN_THRESHOLD,
  };
}

module.exports = { parseBudget, parseScaledNumber, computeStatus, WARN_THRESHOLD };
