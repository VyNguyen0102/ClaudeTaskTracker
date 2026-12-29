'use strict';
const test = require('node:test');
const assert = require('assert');
const { withApp, openImage, panelText, ac, tc, PANEL } = require('./helpers');

const opts = { criteria: [ac('AC-1', '<i>g</i>')], testCases: [tc('TC-1', ['AC-1'], { title: '<b>x</b>' })] };

test('TC-5: Panel escapes HTML', { timeout: 120000 }, () => withApp(opts, async ({ page, shot, ids }) => {
  await openImage(page, ids['TC-1']);
  await shot('tc-5-escaped');
  const text = await panelText(page);
  assert.ok(text.includes('<b>x</b>'), `the title shows as literal text: ${text}`);
  assert.ok(text.includes('<i>g</i>'), 'AC text shows as literal text');
  const tags = await page.evaluate((s) => ({ b: !!document.querySelector(s).querySelector('b'), i: !!document.querySelector(s).querySelector('i') }), PANEL);
  assert.deepEqual(tags, { b: false, i: false }, 'no element was created from the text');
}));
