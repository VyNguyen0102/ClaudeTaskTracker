'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, expectClosed } = require('./helpers');

test('TC-7: Click on the toast closes the detail and dismisses the toast', { timeout: 120000 }, () => withApp({}, async ({ page, shot }) => {
  await page.evaluate(() => toast('Test toast'));
  await page.waitForFunction(() => document.querySelector('#toast').classList.contains('on'));
  await page.waitForTimeout(200);
  await page.locator('#toast').click({ timeout: 3000 });
  await expectClosed(page);
  assert.equal(await page.locator('#toast').evaluate((e) => e.classList.contains('on')), false);
  await shot('tc-7-toast-click');
}));
