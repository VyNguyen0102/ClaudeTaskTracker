'use strict';
const test = require('node:test');
const assert = require('assert');
const { withApp, openImage, waitShown, panelText, next, ac, tc } = require('./helpers');

const opts = { criteria: [ac('AC-1'), ac('AC-2')], testCases: [tc('TC-1', ['AC-1', 'AC-2']), tc('TC-2', ['AC-2'])] };

test('TC-2: Panel follows navigation', { timeout: 120000 }, () => withApp(opts, async ({ page, shot, ids }) => {
  await openImage(page, ids['TC-1']);
  let text = await panelText(page);
  assert.ok(text.includes('Title of TC-1'), 'the panel starts on TC-1');
  assert.ok(text.includes('AC-1 given text'), 'AC-1 is shown for TC-1');

  await next(page).click();
  await waitShown(page, ids['TC-2']);
  await shot('tc-2-after-next');
  text = await panelText(page);
  assert.ok(text.includes('TC-2'), 'the panel shows TC-2');
  assert.ok(text.includes('Title of TC-2'), 'the panel shows TC-2\'s title');
  assert.ok(!text.includes('Title of TC-1'), 'the panel no longer shows TC-1');
  assert.ok(text.includes('AC-2 given text'), 'the panel shows AC-2\'s Given text');
  assert.ok(!text.includes('AC-1 given text'), 'the panel does not show AC-1\'s Given text');
}));
