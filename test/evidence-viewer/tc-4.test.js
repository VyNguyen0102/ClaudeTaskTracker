'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, backdropPoint, newRequest } = require('./helpers');

test('TC-4: Backdrop click does not close the New request form', { timeout: 120000 }, () => withApp(async ({ page, shot }) => {
  await newRequest(page, 'keep me');
  const p = await backdropPoint(page, '#modal');
  await page.mouse.click(p.x, p.y);
  await page.waitForTimeout(400);
  const st = await page.evaluate(() => ({ open: document.querySelector('#modal').open, title: document.querySelector('#modal h2')?.textContent, text: document.querySelector('#modal textarea')?.value }));
  assert.deepEqual(st, { open: true, title: 'New request', text: 'keep me' });
  await shot('tc-4-form-kept');
}));
