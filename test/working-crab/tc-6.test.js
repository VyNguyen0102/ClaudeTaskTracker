'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, counts, labelChip } = require('./helpers');

test('TC-6: Crab shows next to Running', { timeout: 120000 }, () => withApp({ tasks: [{ key: 'CTT-1', title: 'Add function add', col: 'doing', running: true }] }, 'doing', async ({ page, shot }) => {
  await labelChip(page, 'CTT-1', 'Running').waitFor({ timeout: 60000 });
  assert.deepEqual(await counts(page, 'CTT-1'), { crabs: 1, chips: 1 });
  await shot('tc-6-running-crab');
}));
