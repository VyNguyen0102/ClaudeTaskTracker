'use strict';
// TC-1: interview and refine prompts require the description sections and limits.
const test = require('node:test');
const assert = require('node:assert/strict');
const prompts = require('../../src/core/prompts');
const s = require('./samples');

const HEADINGS = ['## Goal', '## Changes', '## Out of scope', '## Notes'];

function check(text) {
  assert.ok(text.includes('Markdown'), 'Markdown missing');
  s.assertInOrder(text, HEADINGS);
  assert.ok(text.includes('8 bullets'), '8 bullets missing');
  assert.ok(text.includes('25 words'), '25 words missing');
}

test('sample args are free of the banned words', () => {
  s.assertClean(s.request, s.allowed, s.task, s.spec, s.reason);
});

test('interview prompt requires the sections and limits', () => {
  check(prompts.interview(s.request, s.allowed));
});

test('refine prompt requires the sections and limits', () => {
  check(prompts.refine(s.task, s.spec, s.reason, [], s.allowed, s.request));
});
