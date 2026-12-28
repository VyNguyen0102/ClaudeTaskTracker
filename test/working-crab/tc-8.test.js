'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, counts, card } = require('./helpers');

test('TC-8: Paused project hides the crab', { timeout: 120000 }, () => withApp({ paused: true, tasks: [{ key: 'CTT-1', title: 'Fix sign-out', col: 'doing' }] }, 'doing', async ({ page, shot }) => {
  await page.locator('#main .head .chip', { hasText: /^Paused$/ }).waitFor();
  await card(page, 'CTT-1').waitFor();
  assert.deepEqual(await counts(page, 'CTT-1'), { crabs: 0, chips: 0 });
  await shot('tc-8-paused-no-crab');
}));
