'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, stack, box, askPermission } = require('./helpers');

const TASKS = [['Plan the work', 'todo'], ['Write the code', 'doing'], ['Check the result', 'finished'], ['Ship it', 'done']];
const COLS = ['todo', 'doing', 'finished', 'done'];
const positions = (page) => page.evaluate((cols) => ({
  board: document.querySelector('#main .board').getBoundingClientRect().top,
  ...Object.fromEntries(cols.map((c) => [c, document.querySelector(`.col.c-${c} .card`).getBoundingClientRect().top])),
}), COLS);

test('TC-1: Board does not move when a permission banner appears', { timeout: 120000 }, () => withApp({ tasks: TASKS }, async ({ page, pid, shot }) => {
  for (const c of COLS) await page.locator(`.col.c-${c} .card`).first().waitFor();
  assert.equal(await stack(page).count(), 0, 'no banner before the request');
  const before = await positions(page);
  await shot('tc-1-step1-no-banner');

  await askPermission(page, pid);
  assert.equal(await stack(page).count(), 1);
  assert.ok(await stack(page).first().isVisible());
  const b = await box(page, '#banners');
  assert.ok(b.height > 0 && b.width > 0, 'the stack is visible');
  const after = await positions(page);
  assert.deepEqual(after, before);
  await shot('tc-1-step2-permission-banner');
}));
