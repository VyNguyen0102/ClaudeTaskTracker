'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, card, crabs } = require('./helpers');

test('TC-3: Crab is animated', { timeout: 120000 }, () => withApp({ tasks: [{ key: 'CTT-1', title: 'Fix sign-out', col: 'doing' }] }, 'doing', async ({ page, shot }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  const crab = crabs(card(page, 'CTT-1'));
  await crab.waitFor();
  const st = await crab.evaluate((e) => { const s = getComputedStyle(e); return { name: s.animationName, count: s.animationIterationCount, duration: s.animationDuration }; });
  assert.notEqual(st.name, 'none');
  assert.equal(st.count, 'infinite');
  assert.equal(st.duration, '1.2s');
  await shot('tc-3-animated');
}));
