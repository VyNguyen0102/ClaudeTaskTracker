'use strict';
// Sample args for the prompt builders. They must not contain any of BANNED,
// so a match in a built prompt can only come from the fixed prompt text.
const assert = require('node:assert/strict');

const BANNED = ['Goal', 'Changes', 'Out of scope', 'Notes', 'Markdown', 'bullet'];

const request = 'Add a dark theme toggle to the settings page';
const allowed = ['npm test', 'node --test'];
const task = { key: 'ABC-1', title: 'Add dark theme toggle' };
const spec = {
  description: 'Add a toggle that switches the app to a dark theme.',
  workflow: { needed: false, reason: 'Single screen.', mermaid: '' },
  criteria: [{ id: 'AC-1', given: 'the settings page', when: 'the toggle is clicked', then: 'the theme is dark' }],
  testCases: [{ id: 'TC-1', title: 'Toggle works', criteria: ['AC-1'], precondition: 'app open', steps: 'click', expected: 'dark', command: 'node --test x.test.js', evidenceType: 'terminal', manualReason: '' }],
};
const reason = 'The toggle label is unclear.';
const others = 'ABC-2: Save the theme choice';
const previous = '- fix: AC-1 does not say where the toggle is.';

function assertClean(...values) {
  for (const v of values) {
    const text = typeof v === 'string' ? v : JSON.stringify(v);
    for (const word of BANNED) assert.ok(!text.includes(word), `sample contains banned word "${word}": ${text}`);
  }
}

function assertInOrder(text, parts) {
  let last = -1;
  for (const p of parts) {
    const i = text.indexOf(p, last + 1);
    assert.ok(i > last, `"${p}" missing or out of order`);
    last = i;
  }
}

module.exports = { BANNED, request, allowed, task, spec, reason, others, previous, assertClean, assertInOrder };
