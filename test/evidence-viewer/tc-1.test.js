'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, MAIN, isOpen, tab, openEvidence, backdropPoint } = require('./helpers');

test('TC-1: Backdrop click closes the evidence viewer', { timeout: 120000 }, () => withApp(async ({ page, shot, id }) => {
  await openEvidence(page);
  await shot('tc-1-viewer-open');
  const p = await backdropPoint(page, MAIN);
  await page.mouse.click(p.x, p.y);
  await page.waitForFunction(() => !document.querySelector('#modal').open, null, { timeout: 5000 });
  await page.waitForTimeout(300);
  assert.equal(await isOpen(page, 'dialog[open]'), false, 'no dialog is open');
  assert.deepEqual(await tab(page), { task: id, tab: 'proof', drawerHidden: false, on: 'Evidence' });
  await shot('tc-1-viewer-closed');
}));
