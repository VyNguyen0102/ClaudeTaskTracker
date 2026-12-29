'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, keys, count, toast, openTask } = require('./helpers');

test('TC-1: Close a Todo task from its detail panel', { timeout: 120000 }, () => withApp({
  tasks: [{ key: 'CTT-1', title: 'First task' }, { key: 'CTT-2', title: 'Second task' }],
}, async ({ page, shot }) => {
  assert.deepEqual(await keys(page, 'todo'), ['CTT-1', 'CTT-2']);
  assert.equal(await count(page, 'todo'), '2');
  await openTask(page, 'CTT-1');
  const btn = page.locator('#drawer [data-act=close-task]');
  assert.equal(await btn.textContent(), 'Close task');
  await shot('tc-1-step1-detail');

  await btn.click();
  await page.locator('#drawer').waitFor({ state: 'hidden' });
  await page.waitForFunction(() => document.querySelectorAll('.col.c-todo .card[data-act=open]').length === 1);
  assert.deepEqual(await keys(page, 'todo'), ['CTT-2']);
  assert.equal(await count(page, 'todo'), '1');
  assert.equal(await toast(page).textContent(), 'Closed CTT-1');
  assert.equal(await page.locator('#toast.err').count(), 0);
  await shot('tc-1-step2-closed');
}));
