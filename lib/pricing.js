'use strict';

/**
 * Per-1M-token pricing for Claude models, in USD.
 *
 * Cache rates follow Anthropic's published multipliers relative to the input
 * rate: 5-minute cache write = 1.25x, 1-hour cache write = 2x, cache read = 0.1x.
 *
 * Source of truth is the base input/output rates; cache rates are derived once
 * here so the table stays internally consistent.
 */

const BASE_RATES = Object.freeze({
  'claude-opus-4-8': { input: 5.0, output: 25.0 },
  'claude-sonnet-4-6': { input: 3.0, output: 15.0 },
  'claude-haiku-4-5': { input: 1.0, output: 5.0 },
});

const FALLBACK_MODEL = 'claude-opus-4-8';

const CACHE_WRITE_5M_MULTIPLIER = 1.25;
const CACHE_WRITE_1H_MULTIPLIER = 2.0;
const CACHE_READ_MULTIPLIER = 0.1;

/**
 * Build the full rate set (input, output, cache variants) for a base rate.
 * @param {{ input: number, output: number }} base
 * @returns {{ input: number, output: number, cacheWrite5m: number, cacheWrite1h: number, cacheRead: number }}
 */
function deriveRates(base) {
  return Object.freeze({
    input: base.input,
    output: base.output,
    cacheWrite5m: round(base.input * CACHE_WRITE_5M_MULTIPLIER),
    cacheWrite1h: round(base.input * CACHE_WRITE_1H_MULTIPLIER),
    cacheRead: round(base.input * CACHE_READ_MULTIPLIER),
  });
}

/** Round to 4 decimals to avoid float noise like 0.30000000000000004. */
function round(n) {
  return Math.round(n * 1e4) / 1e4;
}

/**
 * Normalize a model id from a transcript to a known pricing key.
 * Transcript model ids are sometimes dated (e.g. "claude-haiku-4-5-20251001")
 * or bracketed (e.g. "claude-opus-4-8[1m]"); match by known-prefix.
 * @param {string|undefined|null} modelId
 * @returns {{ key: string, isFallback: boolean }}
 */
function resolveModelKey(modelId) {
  if (typeof modelId === 'string') {
    for (const key of Object.keys(BASE_RATES)) {
      if (modelId.startsWith(key)) {
        return { key, isFallback: false };
      }
    }
  }
  return { key: FALLBACK_MODEL, isFallback: true };
}

/**
 * Get the derived rate set for a model id, falling back to Opus when unknown.
 * @param {string|undefined|null} modelId
 * @returns {{ rates: object, key: string, isFallback: boolean }}
 */
function getRates(modelId) {
  const { key, isFallback } = resolveModelKey(modelId);
  return { rates: deriveRates(BASE_RATES[key]), key, isFallback };
}

/**
 * Compute USD cost for a single model's usage breakdown.
 * @param {string} modelId
 * @param {{ input?: number, output?: number, cacheWrite?: number, cacheRead?: number }} usage token counts
 * @returns {{ cost: number, isFallback: boolean, model: string }}
 */
function costFor(modelId, usage) {
  const { rates, key, isFallback } = getRates(modelId);
  const perMillion =
    (usage.input || 0) * rates.input +
    (usage.output || 0) * rates.output +
    (usage.cacheWrite || 0) * rates.cacheWrite5m +
    (usage.cacheRead || 0) * rates.cacheRead;
  return { cost: round(perMillion / 1e6), isFallback, model: key };
}

module.exports = {
  BASE_RATES,
  FALLBACK_MODEL,
  getRates,
  resolveModelKey,
  costFor,
  round,
};
