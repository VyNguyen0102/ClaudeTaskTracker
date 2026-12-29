'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, expectOpen, PNG } = require('./helpers');

const viewer = 'dialog[open]:not(#modal)';

test('TC-9: Clicks in the image viewer over a dialog keep the panel', { timeout: 120000 }, () => withApp({}, async ({ page, shot }) => {
  await page.locator('#drawer [data-act=change]').click();
  await page.locator('#modal[open] #chg').waitFor();
  await page.evaluate((b64) => { const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)); return attach('task' + S.task, [new File([bytes], 'shot.png', { type: 'image/png' })]); }, PNG.toString('base64'));
  const thumb = page.locator('#modal [data-act=view-att]');
  await thumb.waitFor();

  // Click the image: the viewer stays. Its Close button closes it.
  await thumb.click();
  await page.locator(`${viewer} img`).waitFor();
  await expectOpen(page, 'CTT-1');
  await page.locator(`${viewer} img`).click();
  await page.waitForTimeout(300);
  assert.ok(await page.evaluate((sel) => !!document.querySelector(sel), viewer), 'a click on the image keeps the viewer');
  await expectOpen(page, 'CTT-1');
  await page.locator(`${viewer} button`, { hasText: 'Close' }).click();
  await page.locator(viewer).waitFor({ state: 'detached' });
  await expectOpen(page, 'CTT-1');
  assert.ok(await page.evaluate(() => document.querySelector('#modal').open), '#modal is still open');

  // Open it again and click its backdrop.
  await thumb.click();
  await page.locator(`${viewer} img`).waitFor();
  const p = await page.evaluate((sel) => { const r = document.querySelector(sel).getBoundingClientRect(); return { x: Math.max(5, r.left - 30), y: Math.max(5, r.top - 30) }; }, viewer);
  assert.ok(await page.evaluate(([x, y, sel]) => document.elementFromPoint(x, y) === document.querySelector(sel), [p.x, p.y, viewer]), 'the point is the viewer backdrop');
  await page.mouse.click(p.x, p.y);
  await page.locator(viewer).waitFor({ state: 'detached' });
  await page.waitForTimeout(300);
  await expectOpen(page, 'CTT-1');
  assert.ok(await page.evaluate(() => document.querySelector('#modal').open), '#modal is still open');
  await shot('tc-9-viewer-clicks');
}));
