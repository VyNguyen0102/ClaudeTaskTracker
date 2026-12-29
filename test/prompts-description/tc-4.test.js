'use strict';
// TC-4: the change summary is asked as a short Markdown bullet list.
const test = require('node:test');
const assert = require('node:assert/strict');
const prompts = require('../../src/core/prompts');
const { TOOLS } = require('../../src/core/mcp');
const s = require('./samples');

test('sample args are free of the banned words', () => {
  s.assertClean(s.task, s.spec, s.allowed, s.request, 'task/abc-1-dark', 'main', '/tmp/inbox');
});

test('execute prompt asks for a short Markdown bullet list summary', () => {
  const text = prompts.execute(s.task, s.spec, 'task/abc-1-dark', 'main', '/tmp/inbox', s.allowed, s.request);
  const step = text.split('\n').find((line) => line.includes('Call request_finish'));
  assert.ok(step, 'request_finish step missing');
  for (const part of ['Markdown bullet list', '6 bullets', '25 words']) assert.ok(step.includes(part), `${part} missing`);
});

test('request_finish summary hint mentions Markdown', () => {
  const hint = TOOLS.find((t) => t.name === 'request_finish').inputSchema.properties.summary.description;
  assert.ok(typeof hint === 'string' && hint.includes('Markdown'));
});
