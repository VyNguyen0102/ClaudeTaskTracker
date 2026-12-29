'use strict';
const test = require('node:test');
const { withApp, NESTED, newRequest, attachOne, openNested, expectForm } = require('./helpers');

test('TC-10: Close button and Escape close only the nested viewer', { timeout: 120000 }, () => withApp(async ({ page, shot }) => {
  await newRequest(page, 'keep me');
  await attachOne(page);

  await openNested(page);
  await page.locator(`${NESTED} button`, { hasText: 'Close' }).click();
  await page.locator('dialog.nested').waitFor({ state: 'detached', timeout: 5000 });
  await page.waitForTimeout(300);
  await expectForm(page, 'keep me');
  await shot('tc-10-closed-by-button');

  await openNested(page);
  await page.keyboard.press('Escape');
  await page.locator('dialog.nested').waitFor({ state: 'detached', timeout: 5000 });
  await page.waitForTimeout(300);
  await expectForm(page, 'keep me');
  await shot('tc-10-closed-by-escape');
}));
