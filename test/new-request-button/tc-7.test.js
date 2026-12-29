'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp } = require('./helpers');

test('TC-7: Button stays pinned flush under the Todo title while the Todo column scrolls', { timeout: 120000 }, () => withApp('manyTodo', async ({ page, shot }) => {
  await page.locator('section[data-col=todo] .card[data-act=open]').nth(34).waitFor({ state: 'attached' });
  const r = await page.evaluate(async () => {
    const colHead = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--col-head'));
    const col = document.querySelector('section[data-col=todo]'), h2 = col.querySelector('h2'), btn = col.querySelector('button[data-act=new-req]');
    col.scrollTop = 1000;
    await new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(res)));
    const c = col.getBoundingClientRect(), h = h2.getBoundingClientRect(), b = btn.getBoundingClientRect();
    const x = b.left + b.width / 2, mid = document.elementFromPoint(x, b.top + b.height / 2), above = document.elementFromPoint(x, b.top - 1);
    return {
      colHead, scrollTop: col.scrollTop, col: { top: c.top, bottom: c.bottom }, h2: { top: h.top, bottom: h.bottom, height: h.height }, btnTop: b.top,
      midIsButton: mid === btn, aboveInH2: !!above && h2.contains(above), aboveIsCard: !!above && !!above.closest('.card'),
    };
  });
  assert.ok(r.colHead > 0, `--col-head is set: ${r.colHead}`);
  assert.ok(r.scrollTop > 0, `Todo column scrolled: ${r.scrollTop}`);
  assert.ok(r.h2.top >= r.col.top - 1 && r.h2.bottom <= r.col.bottom + 1, `h2 ${JSON.stringify(r.h2)} inside column ${JSON.stringify(r.col)}`);
  assert.ok(Math.abs(r.h2.height - r.colHead) <= 1, `h2 height ${r.h2.height} vs --col-head ${r.colHead}`);
  assert.ok(Math.abs(r.btnTop - r.h2.bottom) <= 1, `button top ${r.btnTop} vs h2 bottom ${r.h2.bottom}`);
  assert.ok(r.midIsButton, 'elementFromPoint at the button centre returns the button');
  assert.ok(r.aboveInH2, '1 px above the button is the h2');
  assert.ok(!r.aboveIsCard, '1 px above the button is not a card');
  await shot('tc-7-todo-scrolled');
}, { height: 800 }));
