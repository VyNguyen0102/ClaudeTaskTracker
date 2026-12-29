'use strict';
const test = require('node:test');
const assert = require('assert');
const { withApp, openImage, expectShown, next } = require('./helpers');

test('TC-1: Next moves forward in table order', { timeout: 120000 }, () => withApp({}, async ({ page, shot, order, data }) => {
  assert.equal(order.length, 3);
  // Evidence ids are saved out of table order, so id order would give a different answer.
  assert.notDeepEqual(order, [...order].sort((a, b) => a - b));
  await openImage(page, order[1]);
  await expectShown(page, order[1], data, '2 / 3');
  await next(page).click();
  await expectShown(page, order[2], data, '3 / 3');
  await shot('tc-1-next');
}));
