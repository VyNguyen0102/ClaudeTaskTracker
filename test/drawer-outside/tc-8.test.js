'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, expectOpen } = require('./helpers');

test('TC-8: Clicks in the Request change dialog keep the panel', { timeout: 120000 }, () => withApp({}, async ({ page, shot }) => {
  await page.locator('#drawer [data-act=change]').click();
  await page.locator('#modal[open] #chg').waitFor();
  await page.locator('#chg').click();
  await page.waitForTimeout(300);
  await expectOpen(page, 'CTT-1');
  // The backdrop: a point outside the dialog box, which still hits the dialog element.
  const p = await page.evaluate(() => { const r = document.querySelector('#modal').getBoundingClientRect(); return { x: Math.max(5, r.left - 40), y: r.top + 20 }; });
  assert.equal(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.id, [p.x, p.y]), 'modal');
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(300);
  await expectOpen(page, 'CTT-1');
  await shot('tc-8-dialog-clicks');
}));
