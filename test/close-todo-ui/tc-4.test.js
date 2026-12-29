'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, keys, reqCards, toggle, closedItems, closedRows, toast, openTask } = require('./helpers');

test('TC-4: Show and hide the closed list in close-time order', { timeout: 120000 }, () => withApp({
  tasks: [{ key: 'CTT-1', title: 'Task to close' }],
  requests: [{ content: 'Request to close\nsecond line' }],
}, async ({ page, shot }) => {
  await reqCards(page).first().waitFor();
  assert.equal(await toggle(page).count(), 0);
  assert.equal(await page.locator('.col.c-todo').getByRole('button', { name: /closed/i }).count(), 0);
  await shot('tc-4-step1-none-closed');

  await openTask(page, 'CTT-1');
  await page.locator('#drawer [data-act=close-task]').click();
  await page.waitForFunction(() => !document.querySelector('.col.c-todo .card[data-act=open]'));
  assert.deepEqual(await keys(page, 'todo'), []);
  await toggle(page).waitFor();
  assert.equal(await toggle(page).textContent(), 'Show closed (1)');

  await reqCards(page).first().locator('[data-act=close-req]').click();
  await reqCards(page).first().waitFor({ state: 'detached' });
  await page.waitForFunction(() => document.querySelector('[data-act=toggle-closed]')?.textContent === 'Show closed (2)');
  await toast(page).filter({ hasText: 'Closed request' }).waitFor();
  // The toggle sits right under New request.
  assert.equal(await page.evaluate(() => document.querySelector('.col.c-todo .newreq').nextElementSibling.dataset.act), 'toggle-closed');
  assert.equal(await closedItems(page).count(), 0);

  await toggle(page).click();
  await closedItems(page).nth(1).waitFor();
  assert.equal(await toggle(page).textContent(), 'Hide closed (2)');
  // Newest close first, across tasks and requests: the request was closed last.
  assert.deepEqual(await closedRows(page), ['Request|Request to close', 'CTT-1|Task to close']);
  assert.equal(await closedItems(page).locator('[data-act=reopen]').count(), 2);
  await shot('tc-4-step2-list-open');

  await toggle(page).click();
  await closedItems(page).first().waitFor({ state: 'detached' });
  assert.equal(await closedItems(page).count(), 0);
  assert.equal(await toggle(page).textContent(), 'Show closed (2)');
  await shot('tc-4-step3-list-hidden');
}));
