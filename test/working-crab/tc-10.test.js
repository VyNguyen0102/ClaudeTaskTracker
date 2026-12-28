'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, counts, card, apiCall } = require('./helpers');

test('TC-10: Crab disappears when the task leaves Doing', { timeout: 120000 }, () => withApp({ tasks: [{ key: 'CTT-1', title: 'Fix sign-out', col: 'doing' }] }, 'doing', async ({ page, shot, ids }) => {
  assert.deepEqual(await counts(page, 'CTT-1'), { crabs: 1, chips: 1 });
  await apiCall(page, ['changeTask', ids['CTT-1'], 'Use a different approach'], (id) => S.data.tasks.find((t) => t.id === id).col === 'todo', ids['CTT-1']);
  await page.locator('.col.c-todo').locator(card(page, 'CTT-1')).waitFor();
  assert.equal(await page.locator('.col.c-doing .card[data-act=open]').count(), 0);
  assert.deepEqual(await counts(page), { crabs: 0, chips: 0 });
  await shot('tc-10-back-to-todo');
}));
