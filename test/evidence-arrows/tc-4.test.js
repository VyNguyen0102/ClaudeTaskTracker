'use strict';
const test = require('node:test');
const { withApp, openImage, expectShown } = require('./helpers');

test('TC-4: Keyboard arrows navigate', { timeout: 120000 }, () => withApp({}, async ({ page, shot, order, data }) => {
  await openImage(page, order[0]);
  await expectShown(page, order[0], data, '1 / 3');
  await page.keyboard.press('ArrowRight');
  await expectShown(page, order[1], data, '2 / 3');
  await shot('tc-4-right');
  await page.keyboard.press('ArrowLeft');
  await expectShown(page, order[0], data, '1 / 3');
  await shot('tc-4-left');
}));
