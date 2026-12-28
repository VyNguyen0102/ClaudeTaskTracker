'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, box, askPermission } = require('./helpers');

const TASKS = Array.from({ length: 15 }, (_, i) => [`Todo task number ${i + 1} with a longer title`, 'todo']);

test('TC-8: Last card scrolls above the stack', { timeout: 120000 }, () => withApp({ tasks: TASKS }, async ({ page, pid, shot }) => {
  await askPermission(page, pid);
  const overflow = await page.locator('#main .board').evaluate((e) => e.scrollHeight > e.clientHeight);
  assert.ok(overflow, 'the Todo column is taller than the window');

  await page.locator('#main .board').evaluate((e) => { e.scrollTop = e.scrollHeight; });
  await page.waitForTimeout(150);
  const last = await box(page, '.col.c-todo .card:last-of-type'), s = await box(page, '#banners');
  assert.ok(last.bottom < s.top, `last card bottom ${last.bottom} is above the stack top ${s.top}`);
  await shot('tc-8-scrolled-to-bottom');
}));
