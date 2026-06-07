'use strict';

/**
 * Human-facing formatting: the statusline segment and the `status` text block.
 * Kept dependency-free; colors are raw ANSI so the statusline renders without
 * any external library.
 */

const ANSI = {
  reset: '\x1b[0m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  red: '\x1b[31m',
  dim: '\x1b[2m',
};

/** Choose a color by spend fraction: <80% green, 80–100% yellow, >100% red. */
function colorForFraction(fraction) {
  if (fraction > 1) return ANSI.red;
  if (fraction >= 0.8) return ANSI.yellow;
  return ANSI.green;
}

function formatUsd(n) {
  const sign = n < 0 ? '-' : '';
  return `${sign}$${Math.abs(n).toFixed(2)}`;
}

/** Compact token formatting: 1500 -> "1.5k", 2_000_000 -> "2.0M". */
function formatTokens(n) {
  const abs = Math.abs(n);
  if (abs >= 1e6) return `${(n / 1e6).toFixed(1)}M`;
  if (abs >= 1e3) return `${(n / 1e3).toFixed(1)}k`;
  return String(Math.round(n));
}

/**
 * Build the statusline segment.
 * @param {object} status from budget.computeStatus
 * @param {{ costUsd?: number }} spend used for the no-budget minimal display
 * @returns {string}
 */
function statuslineSegment(status, spend) {
  if (!status.hasBudget) {
    // No budget set — show spend only, dimmed, so the segment is still useful.
    const cost = spend && typeof spend.costUsd === 'number' ? spend.costUsd : 0;
    return `${ANSI.dim}💰 ${formatUsd(cost)}${ANSI.reset}`;
  }
  const color = colorForFraction(status.fraction);
  const pct = Math.round(status.fraction * 100);
  const spent =
    status.kind === 'usd' ? formatUsd(status.spent) : formatTokens(status.spent);
  const limit =
    status.kind === 'usd' ? formatUsd(status.limit) : `${formatTokens(status.limit)} tok`;
  return `${color}💰 ${spent} / ${limit} · ${pct}%${ANSI.reset}`;
}

/**
 * Build a multi-line human-readable status block for `/budget status`.
 * @param {object} status
 * @param {{ usedFallback?: boolean, source?: string }} meta
 * @returns {string}
 */
function statusBlock(status, meta = {}) {
  if (!status.hasBudget) {
    return 'No budget set for this session. Set one with `/budget set $5` or `/budget set 500k tokens`.';
  }
  const isUsd = status.kind === 'usd';
  const fmt = isUsd ? formatUsd : formatTokens;
  const limit = isUsd ? formatUsd(status.limit) : `${formatTokens(status.limit)} tokens`;
  const lines = [
    `Budget:    ${limit}`,
    `Spent:     ${fmt(status.spent)} (${Math.round(status.fraction * 100)}%)`,
    `Remaining: ${fmt(status.remaining)}`,
  ];
  if (status.over) {
    lines.push('Status:    OVER BUDGET — new edits/commands will be blocked.');
  } else if (status.warn) {
    lines.push('Status:    Near budget — scope remaining work to fit.');
  } else {
    lines.push('Status:    Within budget.');
  }
  if (meta.usedFallback) {
    lines.push('Note:      Cost estimated with fallback (Opus) pricing for an unknown model.');
  }
  if (meta.source) {
    lines.push(`Source:    ${meta.source}`);
  }
  return lines.join('\n');
}

module.exports = {
  ANSI,
  colorForFraction,
  formatUsd,
  formatTokens,
  statuslineSegment,
  statusBlock,
};
