'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, state, wheel } = require('./helpers');

test('TC-5: scrolling an empty column does nothing', { timeout: 120000 }, () => withApp({}, async ({ page, shot }) => {
  assert.equal(await page.locator('#main .col.c-doing .card').count(), 0, 'Doing is empty');
  await wheel(page, 'doing', 600);
  const st = await state(page);
  await shot('tc-5-empty-column');
  for (const c of ['todo', 'doing', 'finished', 'done']) assert.equal(st.cols[c].scrollTop, 0, `${c} scrollTop`);
  assert.equal(st.board.scrollTop, 0);
}));
