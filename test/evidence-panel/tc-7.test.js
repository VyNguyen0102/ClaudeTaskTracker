'use strict';
const test = require('node:test');
const assert = require('assert');
const { withApp, openImage, ac, tc, PANEL } = require('./helpers');

const long = (id, part) => `${id} ${part}: ` + 'The user sees a long description of what has to hold here. '.repeat(6);
const many = Array.from({ length: 12 }, (_, i) => `AC-${i + 1}`);
const opts = {
  criteria: [...many.map((id) => ac(id, long(id, 'given'), long(id, 'when'), long(id, 'then'))), ac('AC-13', 'short', 'short', 'short')],
  testCases: [tc('TC-1', many), tc('TC-2', ['AC-13'])],
};

const measure = (page) => page.evaluate((s) => {
  const p = document.querySelector(s), r = document.querySelector('#modal[open] .vimg img').getBoundingClientRect();
  return { scrollHeight: p.scrollHeight, clientHeight: p.clientHeight, w: r.width, h: r.height, left: r.left, top: r.top, right: r.right, bottom: r.bottom, vw: innerWidth, vh: innerHeight, scrollTop: p.scrollTop };
}, PANEL);

test('TC-7: Long panel scrolls and image keeps its size', { timeout: 120000 }, () => withApp(opts, async ({ page, shot, ids }) => {
  for (const a of opts.criteria.slice(0, 12)) for (const k of ['given', 'when', 'then']) assert.ok(a[k].length >= 300, 'each long AC text has at least 300 characters');

  await openImage(page, ids['TC-2']);
  const small = await measure(page);
  assert.ok(small.w > 0 && small.h > 0, 'the image is rendered');
  await page.locator('#modal [data-act="close-viewer"]').click();

  await openImage(page, ids['TC-1']);
  const big = await measure(page);
  assert.ok(big.scrollHeight > big.clientHeight, `the panel scrolls: ${big.scrollHeight} > ${big.clientHeight}`);
  assert.equal(big.w, small.w, 'same image width as with a one-AC test case');
  assert.equal(big.h, small.h, 'same image height as with a one-AC test case');

  await page.locator(PANEL).evaluate((p) => { p.scrollTop = p.scrollHeight; });
  await page.waitForTimeout(200);
  const after = await measure(page);
  assert.ok(after.scrollTop > 0, 'the panel scrolled');
  assert.deepEqual([after.w, after.h, after.left, after.top], [big.w, big.h, big.left, big.top], 'the image does not move while the panel scrolls');
  assert.ok(after.left >= 0 && after.top >= 0 && after.right <= after.vw && after.bottom <= after.vh, `the image is fully inside the viewport: ${JSON.stringify(after)}`);
  await shot('tc-7-long-panel-scrolled');
}));
