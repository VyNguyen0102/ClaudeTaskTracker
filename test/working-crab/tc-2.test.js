'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, counts, card } = require('./helpers');

const tasks = [{ key: 'CTT-1', title: 'Add login', col: 'todo' }, { key: 'CTT-2', title: 'Add search', col: 'finished' }, { key: 'CTT-3', title: 'Add export', col: 'done' }];

test('TC-2: Todo, Finished and Done show no crab', { timeout: 120000 }, () => withApp({ tasks }, 'todo', async ({ page, shot }) => {
  for (const [key, col] of [['CTT-1', 'todo'], ['CTT-2', 'finished'], ['CTT-3', 'done']]) {
    await page.locator(`.col.c-${col}`).locator(card(page, key)).waitFor();
    assert.ok(await card(page, key).isVisible(), `${key} is visible`);
  }
  assert.equal(await page.locator('.col.c-doing .card[data-act=open]').count(), 0);
  assert.deepEqual(await counts(page), { crabs: 0, chips: 0 });
  await shot('tc-2-no-crab');
}));
