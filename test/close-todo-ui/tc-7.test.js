'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, ago, toggle, closedItems } = require('./helpers');

const EVIL = '<img src=x onerror=alert(1)>';

test('TC-7: Closed list escapes titles', { timeout: 120000 }, () => withApp({
  tasks: [{ key: 'CTT-1', title: EVIL, closed_at: ago(1) }],
}, async ({ page, shot }) => {
  await toggle(page).click();
  await closedItems(page).first().waitFor();
  assert.equal(await closedItems(page).first().locator('.t').textContent(), EVIL);
  assert.equal(await page.locator('.closed-list img').count(), 0);
  assert.equal(await page.locator('img[src=x]').count(), 0);
  await shot('tc-7-escaped-title');
}));
