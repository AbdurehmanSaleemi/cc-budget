'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { summarizeLines, summarizeTranscript } = require('../lib/transcript');

test('sums usage across assistant entries (usage under message)', () => {
  const lines = [
    JSON.stringify({
      type: 'assistant',
      message: {
        model: 'claude-opus-4-8',
        usage: {
          input_tokens: 1000,
          output_tokens: 500,
          cache_creation_input_tokens: 200,
          cache_read_input_tokens: 4000,
        },
      },
    }),
    JSON.stringify({
      type: 'assistant',
      message: {
        model: 'claude-opus-4-8',
        usage: { input_tokens: 1000, output_tokens: 500 },
      },
    }),
  ];
  const s = summarizeLines(lines);
  assert.equal(s.entries, 2);
  assert.equal(s.tokens.input, 2000);
  assert.equal(s.tokens.output, 1000);
  assert.equal(s.tokens.cacheCreation, 200);
  assert.equal(s.tokens.cacheRead, 4000);
  assert.equal(s.tokens.total, 2000 + 1000 + 200 + 4000);
  assert.equal(s.usedFallback, false);
});

test('prices each entry by its own model (mixed-model session)', () => {
  const lines = [
    // 1M output on Opus = $25
    JSON.stringify({ model: 'claude-opus-4-8', usage: { output_tokens: 1e6 } }),
    // 1M output on Haiku = $5
    JSON.stringify({ model: 'claude-haiku-4-5', usage: { output_tokens: 1e6 } }),
  ];
  const s = summarizeLines(lines);
  assert.equal(s.costUsd, 30.0);
});

test('skips blank lines, malformed JSON, and entries without usage', () => {
  const lines = [
    '',
    '{ not valid json',
    JSON.stringify({ type: 'user', message: { content: 'hi' } }),
    JSON.stringify({ usage: { input_tokens: 1e6 } }), // top-level usage, no model -> fallback Opus
  ];
  const s = summarizeLines(lines);
  assert.equal(s.entries, 1);
  assert.equal(s.tokens.input, 1e6);
  assert.equal(s.costUsd, 5.0); // Opus fallback input rate
  assert.equal(s.usedFallback, true);
});

test('summarizeTranscript reads a real file and returns empty for missing files', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-budget-'));
  const file = path.join(dir, 't.jsonl');
  fs.writeFileSync(
    file,
    JSON.stringify({ model: 'claude-sonnet-4-6', usage: { input_tokens: 1e6 } }) + '\n'
  );
  const s = summarizeTranscript(file);
  assert.equal(s.costUsd, 3.0); // Sonnet input

  const missing = summarizeTranscript(path.join(dir, 'nope.jsonl'));
  assert.equal(missing.entries, 0);
  assert.equal(missing.costUsd, 0);

  fs.rmSync(dir, { recursive: true, force: true });
});
