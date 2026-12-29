'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, ago, keys, reqCards, toggle, closedRows } = require('./helpers');

test('TC-5: Reopen a task and a request', { timeout: 120000 }, () => withApp({
  tasks: [{ key: 'CTT-1', title: 'Closed task', closed_at: ago(10) }],
  requests: [{ content: 'Closed request text', status: 'closed', closed_at: ago(5) }],
}, async ({ page, shot }) => {
  assert.equal(await page.evaluate(() => S.data.projects[0].paused), 1);
  assert.deepEqual(await keys(page, 'todo'), []);
  assert.equal(await reqCards(page).count(), 0);
  await toggle(page).click();
  assert.deepEqual(await closedRows(page), ['Request|Closed request text', 'CTT-1|Closed task']);
  await shot('tc-5-step0-list-open');

  await page.locator('.closed-item[data-type=task] [data-act=reopen]').click();
  await page.waitForFunction(() => document.querySelectorAll('.col.c-todo .card[data-act=open]').length === 1);
  assert.deepEqual(await keys(page, 'todo'), ['CTT-1']);
  assert.equal(await toggle(page).textContent(), 'Hide closed (1)');
  assert.deepEqual(await closedRows(page), ['Request|Closed request text']);
  await shot('tc-5-step1-task-reopened');

  await page.locator('.closed-item[data-type=request] [data-act=reopen]').click();
  await reqCards(page).first().waitFor();
  const req = reqCards(page).first();
  assert.match(await req.locator('.d').textContent(), /Closed request text/);
  assert.equal(await req.locator('.chip.run').textContent(), 'Interviewing');
  await toggle(page).waitFor({ state: 'detached' });
  assert.equal(await page.locator('.closed-list').count(), 0);
  // Paused: fake claude never ran, so the request is still interviewing.
  assert.equal(await page.evaluate(() => S.data.requirements.map((r) => r.status).join()), 'interviewing');
  await shot('tc-5-step2-request-reopened');
}));
