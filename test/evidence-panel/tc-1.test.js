'use strict';
const test = require('node:test');
const assert = require('assert');
const { withApp, openImage, panelText, ac, tc } = require('./helpers');

const opts = { criteria: [ac('AC-1'), ac('AC-2')], testCases: [tc('TC-1', ['AC-1', 'AC-2'])] };

test('TC-1: Panel shows test case and its ACs', { timeout: 120000 }, () => withApp(opts, async ({ page, shot, ids }) => {
  await openImage(page, ids['TC-1']);
  await shot('tc-1-panel');
  const text = await panelText(page);
  assert.ok(text, 'the viewer shows an evidence panel');
  for (const s of ['TC-1', 'Title of TC-1', 'Expected of TC-1',
    'AC-1', 'AC-1 given text', 'AC-1 when text', 'AC-1 then text',
    'AC-2', 'AC-2 given text', 'AC-2 when text', 'AC-2 then text']) assert.ok(text.includes(s), `the panel contains "${s}": ${text}`);
  assert.ok(text.indexOf('AC-1 given text') < text.indexOf('AC-2 given text'), 'ACs follow the test case order');
}));
