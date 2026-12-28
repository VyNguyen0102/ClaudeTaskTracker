'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, counts, labelChip } = require('./helpers');

test('TC-1: Doing card shows crab and Working chip', { timeout: 120000 }, () => withApp({ tasks: [{ key: 'CTT-1', title: 'Fix sign-out', col: 'doing' }] }, 'doing', async ({ page, shot }) => {
  await labelChip(page, 'CTT-1', 'Queued').waitFor();
  assert.deepEqual(await counts(page, 'CTT-1'), { crabs: 1, chips: 1 });
  await shot('tc-1-doing-crab');
}));
