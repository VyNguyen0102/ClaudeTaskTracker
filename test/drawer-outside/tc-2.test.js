'use strict';
const test = require('node:test');
const { withApp, card, expectOpen, boardRefresh } = require('./helpers');

test('TC-2: Click on another card switches the panel and it stays open', { timeout: 120000 }, () => withApp({}, async ({ page, shot }) => {
  await card(page, 'CTT-2').click();
  await expectOpen(page, 'CTT-2');
  await page.waitForTimeout(500);
  await boardRefresh(page);
  await expectOpen(page, 'CTT-2');
  await shot('tc-2-switched');
}));
