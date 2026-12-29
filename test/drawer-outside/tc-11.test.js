'use strict';
const test = require('node:test');
const { withApp, expectOpen, emptyTodoSpot } = require('./helpers');

test('TC-11: Press outside and release inside keeps the panel', { timeout: 120000 }, () => withApp({}, async ({ page, shot }) => {
  const p = await emptyTodoSpot(page), d = await page.locator('#drawer').boundingBox();
  await page.mouse.move(p.x, p.y);
  await page.mouse.down();
  await page.mouse.move(d.x + d.width / 2, d.y + d.height / 2, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  await expectOpen(page, 'CTT-1');
  await shot('tc-11-press-outside');
}));
