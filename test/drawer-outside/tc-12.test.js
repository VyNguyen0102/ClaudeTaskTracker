'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, card, expectOpen } = require('./helpers');

test('TC-12: Dragging a card to a visible column keeps the panel', { timeout: 120000 }, () => withApp({}, async ({ page, shot }) => {
  const doing = page.locator('#main .col.c-doing');
  const geo = await doing.evaluate((c) => ({ right: c.getBoundingClientRect().right, drawerLeft: document.querySelector('#drawer').getBoundingClientRect().left }));
  assert.ok(geo.right <= geo.drawerLeft, 'the Doing column is not covered by the panel');
  await card(page, 'CTT-2').dragTo(doing);
  await page.waitForFunction(() => document.querySelector('#toast').classList.contains('on'), null, { timeout: 5000 });
  assert.match(await page.locator('#toast').textContent(), /Cannot move yet|moves tasks on its own/);
  await page.waitForTimeout(300);
  await expectOpen(page, 'CTT-1');
  await shot('tc-12-drag-card');
}));
