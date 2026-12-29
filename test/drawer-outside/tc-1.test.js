'use strict';
const test = require('node:test');
const { withApp, expectClosed, emptyTodoSpot } = require('./helpers');

test('TC-1: Click on empty board area closes the panel', { timeout: 120000 }, () => withApp({}, async ({ page, shot }) => {
  await shot('tc-1-before');
  const p = await emptyTodoSpot(page);
  await page.mouse.click(p.x, p.y);
  await expectClosed(page);
  await shot('tc-1-after');
}));
