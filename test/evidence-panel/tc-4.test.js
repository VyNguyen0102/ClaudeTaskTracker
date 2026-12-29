'use strict';
const test = require('node:test');
const assert = require('assert');
const { withApp, openImage, panelText, ac, tc, PANEL } = require('./helpers');

const opts = { criteria: [ac('AC-1')], testCases: [tc('TC-1', ['AC-1'])], regression: false };

test('TC-4: Failed Project tests image', { timeout: 120000 }, () => withApp(opts, async ({ page, shot, ids }) => {
  await openImage(page, ids.__regression);
  await shot('tc-4-project-tests-failed');
  const text = (await panelText(page)).trim();
  assert.equal(text, 'Project tests: the full project test suite failed');
  assert.ok(!/passed/i.test(text), 'the panel does not say passed');
  assert.equal(await page.locator(`${PANEL} [data-ac]`).count(), 0, 'no AC block');
  assert.ok(!text.includes('AC-1'), 'no AC text');
}));
