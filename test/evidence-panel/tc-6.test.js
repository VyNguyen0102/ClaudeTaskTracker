'use strict';
const test = require('node:test');
const assert = require('assert');
const { withApp, ac, tc } = require('./helpers');

const opts = { criteria: [ac('AC-1')], testCases: [tc('TC-1', ['AC-1'])], attachment: true };

test('TC-6: Attached image shows no panel', { timeout: 120000 }, () => withApp(opts, async ({ page, shot }) => {
  // An evidence image first, so the viewer state of an evidence image exists and must not leak.
  await page.locator('#drawer .thumb img[src]').first().waitFor();
  await page.locator('#drawer .thumb').first().click();
  await page.locator('#modal[open] [data-evidence-panel]').waitFor();
  await page.locator('#modal [data-act="close-viewer"]').click();

  await page.locator('#drawer .tabs button[data-id=req]').click();
  await page.waitForFunction(() => document.querySelector('#drawer [data-act="view-att"] img')?.getAttribute('src'));
  await page.locator('#drawer [data-act="view-att"]').click();
  const img = page.locator('#modal[open] img[alt="Attached image"]');
  await img.waitFor();
  await page.waitForFunction(() => document.querySelector('#modal[open] img[alt="Attached image"]')?.complete);
  await shot('tc-6-attachment');
  const st = await page.evaluate(() => { const d = [...document.querySelectorAll('dialog[open]')]; return { open: d.length, panels: d.reduce((n, x) => n + x.querySelectorAll('[data-evidence-panel], .vpanel').length, 0) }; });
  assert.equal(st.open, 1, 'the attachment viewer is open');
  assert.equal(st.panels, 0, 'the viewer has no evidence panel');
}));
