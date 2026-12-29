'use strict';
const test = require('node:test');
const { withApp, card, expectOpen, boardRefresh } = require('./helpers');

test('TC-3: Click on the card of the open task keeps the panel', { timeout: 120000 }, () => withApp({}, async ({ page, shot }) => {
  await card(page, 'CTT-1').click();
  await expectOpen(page, 'CTT-1');
  await page.waitForTimeout(500);
  await boardRefresh(page);
  await expectOpen(page, 'CTT-1');
  await shot('tc-3-same-card');
}));
