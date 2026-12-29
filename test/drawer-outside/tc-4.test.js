'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, expectOpen } = require('./helpers');

test('TC-4: Clicks on controls that repaint the panel keep it open', { timeout: 120000 }, () => withApp({ width: 1280 }, async ({ page, shot }) => {
  await page.locator('#drawer .tabs button', { hasText: 'Criteria and tests' }).click();
  await page.locator('#drawer .tabs button.on', { hasText: 'Criteria and tests' }).waitFor();
  await expectOpen(page, 'CTT-1');
  await page.locator('#drawer h2').click();
  await page.waitForTimeout(300);
  await expectOpen(page, 'CTT-1');
  assert.equal(await page.locator('#drawer .tabs button.on').textContent(), 'Criteria and tests');
  await shot('tc-4-tab-active');
}));
