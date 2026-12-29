'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, NESTED, isOpen, backdropPoint, imageCentre, drag, newRequest, attachOne, openNested } = require('./helpers');

test('TC-9: Click and drag on the nested viewer image keep it open', { timeout: 120000 }, () => withApp(async ({ page, shot }) => {
  await newRequest(page, 'keep me');
  await attachOne(page);
  await openNested(page);
  const img = await imageCentre(page, NESTED), out = await backdropPoint(page, NESTED);

  await page.mouse.click(img.x, img.y);
  await page.waitForTimeout(300);
  assert.equal(await isOpen(page, NESTED), true, 'open after a click on the image');

  await drag(page, img, out);
  assert.equal(await isOpen(page, NESTED), true, 'open after a drag from the image to the backdrop');
  assert.equal(await isOpen(page, '#modal[open]'), true, '#modal is still open');
  await shot('tc-9-nested-kept');
}));
