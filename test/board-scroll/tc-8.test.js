'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, state, wheel } = require('./helpers');

test('TC-8: narrow window, board scrolls sideways and columns still scroll on their own', { timeout: 120000 }, () => withApp({ width: 900, height: 800, chat: true }, async ({ page, shot }) => {
  const s0 = await state(page);
  assert.ok(s0.board.scrollWidth > s0.board.clientWidth, `scrollWidth ${s0.board.scrollWidth} > clientWidth ${s0.board.clientWidth}`);

  await page.evaluate(() => { const b = document.querySelector('#main .board'); b.scrollLeft = b.scrollWidth; });
  const s1 = await state(page);
  assert.ok(s1.board.scrollLeft > 0, 'board scrolled sideways');

  await wheel(page, 'done', 600);
  const st = await state(page);
  await shot('tc-8-narrow-window');
  assert.ok(st.cols.done.scrollTop > 0, 'Done scrolled');
  for (const c of ['todo', 'doing', 'finished']) assert.equal(st.cols[c].scrollTop, 0, `${c} scrollTop`);
  assert.equal(st.board.scrollTop, 0);
  for (const [c, v] of Object.entries(st.cols)) assert.ok(v.bottom <= st.innerHeight, `${c} bottom inside window`);
}));
