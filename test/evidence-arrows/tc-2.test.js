'use strict';
const test = require('node:test');
const { withApp, openImage, expectShown, prev } = require('./helpers');

test('TC-2: Previous moves back', { timeout: 120000 }, () => withApp({}, async ({ page, shot, order, data }) => {
  await openImage(page, order[1]);
  await expectShown(page, order[1], data, '2 / 3');
  await prev(page).click();
  await expectShown(page, order[0], data, '1 / 3');
  await shot('tc-2-previous');
}));
