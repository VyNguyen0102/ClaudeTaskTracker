'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, MAIN, isOpen, openEvidence, imageCentre } = require('./helpers');

test('TC-2: Click on the image keeps the viewer open', { timeout: 120000 }, () => withApp(async ({ page, shot }) => {
  await openEvidence(page);
  const p = await imageCentre(page, MAIN);
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(400);
  assert.equal(await isOpen(page, MAIN), true, 'the viewer is still open');
  await shot('tc-2-image-clicked');
}));
