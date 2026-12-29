'use strict';
const test = require('node:test');
const assert = require('assert');
const { withApp, openImage, expectShown } = require('./helpers');

test('TC-5: Single image disables both arrows', { timeout: 120000 }, () => withApp({ single: true }, async ({ page, shot, order, data }) => {
  assert.equal(order.length, 1);
  await openImage(page, order[0]);
  const v = await expectShown(page, order[0], data, '1 / 1');
  assert.equal(v.prevDisabled, true, 'Previous is disabled');
  assert.equal(v.nextDisabled, true, 'Next is disabled');
  await shot('tc-5-single');
}));
