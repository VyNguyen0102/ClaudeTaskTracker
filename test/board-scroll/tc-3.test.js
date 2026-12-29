'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, state, wheel } = require('./helpers');

test('TC-3: independent scroll with the chat panel open', { timeout: 120000 }, () => withApp({ chat: true }, async ({ page, shot }) => {
  assert.ok(await page.locator('#chat').isVisible(), 'chat panel open');
  await wheel(page, 'done', 600);
  const st = await state(page);
  await shot('tc-3-chat-open-done-scrolled');
  assert.ok(st.cols.done.scrollTop > 0, 'Done scrolled');
  for (const c of ['todo', 'doing', 'finished']) assert.equal(st.cols[c].scrollTop, 0, `${c} scrollTop`);
  assert.equal(st.board.scrollTop, 0);
}));
