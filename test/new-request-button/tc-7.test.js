'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp } = require('./helpers');

test('TC-7: Button stays pinned while the board scrolls', { timeout: 120000 }, () => withApp('manyTodo', async ({ page, shot }) => {
  await page.locator('section[data-col=todo] .card[data-act=open]').nth(34).waitFor({ state: 'attached' });
  const r = await page.evaluate(async () => {
    const board = document.querySelector('.board');
    board.scrollTop = 1000;
    await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
    const b = document.querySelector('section[data-col=todo] button[data-act=new-req]').getBoundingClientRect(), bd = board.getBoundingClientRect();
    const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
    return { scrollTop: board.scrollTop, top: b.top, boardTop: bd.top, hitIsButton: !!hit && hit.matches('button[data-act=new-req]') };
  });
  assert.ok(r.scrollTop > 0, `board scrolled: ${r.scrollTop}`);
  assert.ok(r.top >= r.boardTop && r.top <= r.boardTop + 12, `button top ${r.top}, board top ${r.boardTop}`);
  assert.ok(r.hitIsButton, 'elementFromPoint at the button centre returns the button');
  await shot('tc-7-scrolled');
}, { height: 800 }));
