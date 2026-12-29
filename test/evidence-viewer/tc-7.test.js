'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, MAIN, isOpen, openEvidence } = require('./helpers');

test('TC-7: Click in the dialog padding keeps the viewer open', { timeout: 120000 }, () => withApp(async ({ page, shot }) => {
  await openEvidence(page);
  const r = await page.evaluate((s) => { const d = document.querySelector(s), b = d.getBoundingClientRect(), c = d.querySelector('[data-act="close-viewer"]').getBoundingClientRect(); return { left: b.left, top: b.top, btnLeft: c.left, btnMid: c.top + c.height / 2 }; }, MAIN);

  // Inside the padding: the hit is the dialog element itself, like the backdrop, but inside its box.
  const pad = { x: r.left + 8, y: r.top + 8 };
  assert.equal(await page.evaluate(([x, y, s]) => document.elementFromPoint(x, y) === document.querySelector(s), [pad.x, pad.y, MAIN]), true, 'the point is the dialog padding');
  await page.mouse.click(pad.x, pad.y);
  await page.waitForTimeout(300);
  assert.equal(await isOpen(page, MAIN), true, 'open after a click in the padding');

  // The empty area to the left of the Close button.
  const side = { x: r.btnLeft - 100, y: r.btnMid };
  assert.equal(await page.evaluate(([x, y, s]) => { const e = document.elementFromPoint(x, y); return !!e.closest(s) && !e.closest('button, img'); }, [side.x, side.y, MAIN]), true, 'the point is empty dialog space');
  await page.mouse.click(side.x, side.y);
  await page.waitForTimeout(300);
  assert.equal(await isOpen(page, MAIN), true, 'open after a click next to the Close button');
  await shot('tc-7-padding-clicks');
}));
