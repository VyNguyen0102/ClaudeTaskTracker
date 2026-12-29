'use strict';
const test = require('node:test');
const assert = require('assert');
const { withApp, openImage, panelText, ac, tc, PANEL } = require('./helpers');

const opts = { criteria: [ac('AC-1')], testCases: [tc('TC-1', ['AC-1'])], regression: true };

test('TC-3: Passed Project tests image', { timeout: 120000 }, () => withApp(opts, async ({ page, shot, ids }) => {
  await openImage(page, ids.__regression);
  await shot('tc-3-project-tests-passed');
  const text = (await panelText(page)).trim();
  assert.equal(text, 'Project tests: the full project test suite passed');
  assert.equal(await page.locator(`${PANEL} [data-ac]`).count(), 0, 'no AC block');
  assert.ok(!text.includes('AC-1'), 'no AC text');
}));
