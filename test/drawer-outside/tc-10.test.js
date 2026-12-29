'use strict';
const test = require('node:test');
const { withApp, expectOpen, emptyTodoSpot } = require('./helpers');

test('TC-10: Press inside and release outside keeps the panel', { timeout: 120000 }, () => withApp({}, async ({ page, shot }) => {
  const t = await page.locator('#drawer h2').boundingBox(), p = await emptyTodoSpot(page);
  await page.mouse.move(t.x + 10, t.y + t.height / 2);
  await page.mouse.down();
  await page.mouse.move(p.x, p.y, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  await expectOpen(page, 'CTT-1');
  await shot('tc-10-press-inside');
}));
