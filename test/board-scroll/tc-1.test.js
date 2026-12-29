'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, state, wheel } = require('./helpers');

test('TC-1: scrolling one overflowing column leaves the others still', { timeout: 120000 }, () => withApp({}, async ({ page, shot }) => {
  const before = await state(page);
  assert.ok(before.cols.done.scrollHeight > before.cols.done.clientHeight, 'Done overflows');
  for (const c of ['todo', 'doing', 'finished', 'done']) assert.equal(before.cols[c].scrollTop, 0);
  assert.equal(before.board.scrollTop, 0);

  await wheel(page, 'done', 600);
  const after = await state(page);
  await shot('tc-1-done-scrolled');

  assert.ok(after.cols.done.scrollTop > 0, 'Done scrolled');
  for (const c of ['todo', 'doing', 'finished']) {
    assert.equal(after.cols[c].scrollTop, 0, `${c} scrollTop`);
    assert.ok(Math.abs(after.cols[c].top - before.cols[c].top) < 0.5, `${c} did not move`);
  }
  assert.equal(after.board.scrollTop, 0);
  for (const [c, v] of Object.entries(after.cols)) assert.ok(v.bottom <= after.innerHeight, `${c} bottom ${v.bottom} inside window`);
}));
