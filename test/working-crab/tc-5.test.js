'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, counts, labelChip } = require('./helpers');

const tasks = [
  { key: 'CTT-1', title: 'Pick a name', col: 'doing', question: 'question' },
  { key: 'CTT-2', title: 'Run an audit', col: 'doing', question: 'permission' },
  { key: 'CTT-3', title: 'Add export', col: 'doing' },
];

test('TC-5: Crab shows next to Needs answer, Needs permission and Queued', { timeout: 120000 }, () => withApp({ tasks }, 'doing', async ({ page, shot }) => {
  for (const [key, text] of [['CTT-1', 'Needs answer'], ['CTT-2', 'Needs permission'], ['CTT-3', 'Queued']]) {
    await labelChip(page, key, text).waitFor();
    assert.equal(await labelChip(page, key, text).count(), 1, `${key} shows ${text}`);
    assert.deepEqual(await counts(page, key), { crabs: 1, chips: 1 }, `${key} shows the crab`);
  }
  await shot('tc-5-labels-with-crab');
}));
