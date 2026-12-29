'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, MAIN, isOpen, tab, openEvidence, openFirstThumb } = require('./helpers');

const closed = (page) => page.waitForFunction(() => !document.querySelector('#modal').open, null, { timeout: 5000 });

test('TC-3: Close button and Escape still close the viewer', { timeout: 120000 }, () => withApp(async ({ page, shot, id }) => {
  await openEvidence(page);
  await page.locator(`${MAIN} button`, { hasText: 'Close' }).click();
  await closed(page);
  assert.equal(await isOpen(page, 'dialog[open]'), false);
  await shot('tc-3-closed-by-button');

  await openFirstThumb(page);
  await page.keyboard.press('Escape');
  await closed(page);
  await page.waitForTimeout(300);
  assert.equal(await isOpen(page, 'dialog[open]'), false);
  assert.deepEqual(await tab(page), { task: id, tab: 'proof', drawerHidden: false, on: 'Evidence' });
  await shot('tc-3-closed-by-escape');
}));
