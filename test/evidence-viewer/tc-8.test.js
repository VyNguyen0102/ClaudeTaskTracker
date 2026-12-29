'use strict';
const test = require('node:test');
const { withApp, NESTED, backdropPoint, newRequest, attachOne, openNested, expectForm } = require('./helpers');

test('TC-8: Backdrop click closes only the nested viewer over New request', { timeout: 120000 }, () => withApp(async ({ page, shot }) => {
  await newRequest(page, 'keep me');
  await attachOne(page);
  await openNested(page);
  await shot('tc-8-nested-open');

  const p = await backdropPoint(page, NESTED);
  await page.mouse.click(p.x, p.y);
  await page.locator('dialog.nested').waitFor({ state: 'detached', timeout: 5000 });
  await page.waitForTimeout(300);
  await expectForm(page, 'keep me');
  await shot('tc-8-nested-closed');
}));
