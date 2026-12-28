'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, counts, labelChip } = require('./helpers');

const tasks = [
  { key: 'CTT-1', title: 'Add export', col: 'doing', error: 'Claude stopped' },
  { key: 'CTT-2', title: 'Add import', col: 'doing', error: 'This project is not connected to GitHub' },
];

test('TC-7: Error and Waiting for GitHub hide the crab', { timeout: 120000 }, () => withApp({ tasks }, 'doing', async ({ page, shot }) => {
  for (const [key, text] of [['CTT-1', 'Error'], ['CTT-2', 'Waiting for GitHub']]) {
    await labelChip(page, key, text).waitFor();
    assert.deepEqual(await counts(page, key), { crabs: 0, chips: 0 }, `${key} has no crab`);
  }
  await shot('tc-7-error-no-crab');
}));
