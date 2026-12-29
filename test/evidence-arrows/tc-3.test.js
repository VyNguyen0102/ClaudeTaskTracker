'use strict';
const test = require('node:test');
const assert = require('assert');
const { withApp, openImage, expectShown, viewer, next } = require('./helpers');

test('TC-3: Arrows disabled at the ends', { timeout: 120000 }, () => withApp({}, async ({ page, shot, order, data }) => {
  await openImage(page, order[0]);
  let v = await expectShown(page, order[0], data, '1 / 3');
  assert.equal(v.prevDisabled, true, 'Previous is disabled on the first image');
  assert.equal(v.nextDisabled, false, 'Next is enabled on the first image');
  await shot('tc-3-first');

  await next(page).click();
  await expectShown(page, order[1], data, '2 / 3');
  await next(page).click();
  v = await expectShown(page, order[2], data, '3 / 3');
  assert.equal(v.nextDisabled, true, 'Next is disabled on the last image');
  assert.equal(v.prevDisabled, false);

  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(300);
  v = await expectShown(page, order[2], data, '3 / 3');
  assert.equal(v.nextDisabled, true);

  await next(page).click({ force: true });
  await page.waitForTimeout(300);
  v = await expectShown(page, order[2], data, '3 / 3');
  assert.equal(v.nextDisabled, true);
  await shot('tc-3-last');
}));
