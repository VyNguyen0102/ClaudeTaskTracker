'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, expectClosed } = require('./helpers');

test('TC-6: Click on the board header title closes the panel', { timeout: 120000 }, () => withApp({}, async ({ page, shot }) => {
  const b = await page.locator('#main .head h1').boundingBox();
  const x = b.x + 10, y = b.y + b.height / 2;
  const hit = await page.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return { h1: !!e.closest('.head h1'), region: getComputedStyle(e).webkitAppRegion, drawerLeft: document.querySelector('#drawer').getBoundingClientRect().left }; }, [x, y]);
  assert.ok(hit.h1, 'the point is on the title');
  assert.notEqual(hit.region, 'drag');
  assert.ok(x < hit.drawerLeft, 'the point is outside the panel');
  await page.mouse.click(x, y);
  await expectClosed(page);
  await shot('tc-6-title-click');
}));
