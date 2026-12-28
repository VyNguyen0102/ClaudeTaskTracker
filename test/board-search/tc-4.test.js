'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, keys, search, card, waitKeys, imeStart, imeEnd, holdInBackground, hasHold } = require('./helpers');

test('TC-4: IME composition in the search box defers the board repaint', { timeout: 120000 }, () => withApp({}, async ({ a, page, shot }) => {
  const box = 'input[data-draft="search"]';
  await imeStart(page, box, '__s', 'dan');
  await holdInBackground(page, a.ids['CTT-1']);
  await page.waitForTimeout(300);

  const before = await page.evaluate((sel) => { const s = document.querySelector(sel); return { same: window.__s === s, active: document.activeElement === s, value: s.value, pending: S.pendingRender }; }, box);
  assert.deepEqual(before, { same: true, active: true, value: 'dan', pending: true });
  assert.deepEqual(await keys(page), ['CTT-1', 'CTT-2', 'CTT-3']);
  assert.equal(await hasHold(page, 'CTT-1'), false);
  await shot('tc-4-step3-composing');

  await imeEnd(page, '__s', 'dang');
  await card(page, 'CTT-1').locator('.chip', { hasText: /^Hold$/ }).waitFor();
  await waitKeys(page, ['CTT-1', 'CTT-3']);
  const after = await page.evaluate((sel) => { const s = document.querySelector(sel); return { active: document.activeElement === s, value: s.value, pending: !!S.pendingRender }; }, box);
  assert.deepEqual(after, { active: true, value: 'dang', pending: false });
  assert.deepEqual(await keys(page), ['CTT-1', 'CTT-3']);
  assert.equal(await search(page).inputValue(), 'dang');
  await shot('tc-4-step5-ended');
}));
