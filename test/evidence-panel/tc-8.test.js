'use strict';
const test = require('node:test');
const assert = require('assert');
const { withApp, openImage, panelText, ac, tc, PANEL } = require('./helpers');

const opts = { criteria: [ac('AC-1')], testCases: [tc('TC-1', ['AC-1', 'AC-99'])] };

test('TC-8: Unknown AC ID', { timeout: 120000 }, () => withApp(opts, async ({ page, shot, ids, errs }) => {
  await openImage(page, ids['TC-1']);
  await shot('tc-8-unknown-ac');
  const text = await panelText(page);
  for (const s of ['AC-1 given text', 'AC-1 when text', 'AC-1 then text']) assert.ok(text.includes(s), `AC-1 is shown: ${s}`);
  const blocks = await page.locator(`${PANEL} [data-ac]`).evaluateAll((l) => l.map((e) => ({ id: e.dataset.ac, text: e.textContent })));
  assert.deepEqual(blocks.map((b) => b.id), ['AC-1', 'AC-99'], 'both IDs are listed in order');
  assert.ok(blocks[1].text.includes('AC-99') && blocks[1].text.includes('AC not found'), `AC-99 reads AC not found: ${blocks[1].text}`);
  assert.ok(!blocks[0].text.includes('AC not found'), 'AC-1 is found');
  assert.deepEqual(errs, [], 'no uncaught page error');
}));
