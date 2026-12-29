'use strict';
const test = require('node:test');
const { withApp, openDetail, expectClosed } = require('./helpers');

test('TC-13: Escape and close button still close the panel', { timeout: 120000 }, () => withApp({}, async ({ page, shot }) => {
  await page.keyboard.press('Escape');
  await expectClosed(page);
  await shot('tc-13-escape');
  await openDetail(page, 'CTT-1');
  await page.locator('#drawer [data-act=close]').click();
  await expectClosed(page);
  await shot('tc-13-close-button');
}));
