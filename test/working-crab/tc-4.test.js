'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, card, crabs } = require('./helpers');

test('TC-4: Reduce motion stops the crab', { timeout: 120000 }, () => withApp({ tasks: [{ key: 'CTT-1', title: 'Fix sign-out', col: 'doing' }] }, 'doing', async ({ page, shot }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const crab = crabs(card(page, 'CTT-1'));
  await crab.waitFor();
  const box = await crab.boundingBox();
  assert.ok(box.width > 0 && box.height > 0, `crab has a size: ${JSON.stringify(box)}`);
  assert.equal(await crab.evaluate((e) => getComputedStyle(e).animationName), 'none');
  await shot('tc-4-reduced-motion');
}));
