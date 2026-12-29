'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, state, wheel } = require('./helpers');

test('TC-6: column scroll survives a board re-render', { timeout: 120000 }, () => withApp({}, async ({ page, ids, shot }) => {
  await wheel(page, 'done', 600);
  const before = (await state(page)).cols.done.scrollTop;
  assert.ok(before >= 300, `Done scrolled at least 300px (got ${before})`);
  // Tag the old Done column: if the board re-renders, the element is replaced.
  await page.evaluate(() => { document.querySelector('#main .col.c-done').__old = true; });

  await page.evaluate((id) => api.call('hold', id, true), ids.todo);
  await page.locator('#main .col.c-todo .card .chip', { hasText: /^Hold$/ }).waitFor();
  await page.waitForTimeout(200);

  assert.equal(await page.evaluate(() => !!document.querySelector('#main .col.c-done').__old), false, 'the board re-rendered');
  const st = await state(page);
  await shot('tc-6-after-rerender');
  assert.ok(Math.abs(st.cols.done.scrollTop - before) <= 1, `Done scrollTop ${st.cols.done.scrollTop} vs ${before}`);
  for (const c of ['todo', 'doing', 'finished']) assert.equal(st.cols[c].scrollTop, 0, `${c} scrollTop`);
}));
