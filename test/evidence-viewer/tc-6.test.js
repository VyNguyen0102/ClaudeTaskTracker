'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, MAIN, isOpen, openEvidence, backdropPoint, imageCentre, drag } = require('./helpers');

test('TC-6: Drag from the image to the backdrop keeps the viewer open', { timeout: 120000 }, () => withApp(async ({ page, shot }) => {
  await openEvidence(page);
  const img = await imageCentre(page, MAIN), out = await backdropPoint(page, MAIN);

  await drag(page, img, out);
  assert.equal(await isOpen(page, MAIN), true, 'open after a drag from the image to the backdrop');
  await shot('tc-6-drag-out');

  await drag(page, out, img);
  assert.equal(await isOpen(page, MAIN), true, 'open after a drag from the backdrop to the image');
  await shot('tc-6-drag-in');
}));
