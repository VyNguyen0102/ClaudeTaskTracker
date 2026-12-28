'use strict';
const test = require('node:test'), assert = require('assert');
const { orderBanners, trackShown } = require('../../src/ui/banners');

const b = (key, created) => ({ key, created, html: `<div>${key}</div>` });
const keys = (l) => l.map((x) => x.key);

test('TC-6: orderBanners puts the newest first', () => {
  assert.deepEqual(orderBanners([]), []);
  assert.deepEqual(keys(orderBanners([b('a', 1)])), ['a']);
  assert.deepEqual(keys(orderBanners([b('a', 1), b('b', 3), b('c', 2)])), ['b', 'c', 'a']);
  assert.deepEqual(keys(orderBanners([b('c', 2), b('a', 1), b('b', 3)])), ['b', 'c', 'a']);
});

test('TC-6: orderBanners keeps the input order for equal times', () => {
  assert.deepEqual(keys(orderBanners([b('x', 4), b('y', 4)])), ['x', 'y']);
  assert.deepEqual(keys(orderBanners([b('y', 4), b('x', 4)])), ['y', 'x']);
});

test('TC-6: orderBanners does not change its input', () => {
  const l = [b('a', 1), b('b', 2)];
  orderBanners(l);
  assert.deepEqual(keys(l), ['a', 'b']);
});

test('TC-6: trackShown keeps, adds and drops keys', () => {
  assert.deepEqual(trackShown({ a: 1, b: 2 }, ['b', 'c'], 5), { b: 2, c: 5 });
  assert.deepEqual(trackShown(undefined, ['a'], 7), { a: 7 });
  assert.deepEqual(trackShown({ a: 1 }, [], 9), {});
  // A key that went away and comes back is new.
  assert.deepEqual(trackShown(trackShown({ a: 1 }, [], 2), ['a'], 3), { a: 3 });
});
