'use strict';
// TC-2: the review checklist checks the description sections, also on re-review.
const test = require('node:test');
const assert = require('node:assert/strict');
const prompts = require('../../src/core/prompts');
const s = require('./samples');

const START = 'Read the related code, then check for:';
const END = 'Report only problems';

function checklist(text) {
  const a = text.indexOf(START);
  assert.ok(a >= 0, 'checklist start missing');
  const b = text.indexOf(END, a);
  assert.ok(b > a, 'checklist end missing');
  return text.slice(a, b);
}

function check(text) {
  const slice = checklist(text);
  for (const word of ['Goal', 'Changes', 'Out of scope', 'Notes']) assert.ok(slice.includes(word), `${word} missing`);
  assert.ok(slice.includes('is a fix issue, even on re-review'), 'exception wording missing');
}

test('sample args are free of the banned words', () => {
  s.assertClean(s.request, s.task, s.spec, s.others, s.previous);
});

test('first review checks the description', () => {
  check(prompts.review(s.task, s.spec, s.request, s.others, ''));
});

test('re-review still checks the description', () => {
  check(prompts.review(s.task, s.spec, s.request, s.others, s.previous));
});
