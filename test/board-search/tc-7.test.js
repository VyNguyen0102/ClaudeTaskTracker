'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, keys, search, card, waitKeys, imeStart, holdInBackground, hasHold } = require('./helpers');

test('TC-7: Composition interrupted by focus loss does not block repaints', { timeout: 120000 }, () => withApp({}, async ({ a, page, shot }) => {
  await imeStart(page, 'input[data-draft="search"]', '__s', 'dan');
  await holdInBackground(page, a.ids['CTT-1']);
  await page.waitForTimeout(300);
  assert.equal(await hasHold(page, 'CTT-1'), false);

  await page.evaluate(() => window.__s.blur());
  await card(page, 'CTT-1').locator('.chip', { hasText: /^Hold$/ }).waitFor();
  await waitKeys(page, ['CTT-1', 'CTT-3']);
  assert.equal(await page.evaluate(() => S.composing), false);
  assert.deepEqual(await keys(page), ['CTT-1', 'CTT-3']);
  await shot('tc-7-step4-after-blur');

  await search(page).click();
  await search(page).fill('');
  await page.keyboard.type('ctt-2');
  await waitKeys(page, ['CTT-2']);
  assert.deepEqual(await keys(page), ['CTT-2']);
  await shot('tc-7-step5-typed');
}));
