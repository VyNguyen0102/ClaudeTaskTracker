'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, keys, count, search, waitKeys } = require('./helpers');

test('TC-1: Typing filters task cards by title and by key', { timeout: 120000 }, () => withApp({}, async ({ page, shot }) => {
  assert.equal(await search(page).count(), 1);
  assert.equal(await search(page).inputValue(), '');
  await shot('tc-1-step1-start');

  await search(page).click();
  await page.keyboard.type('dang');
  await waitKeys(page, ['CTT-1', 'CTT-3']);
  assert.deepEqual(await keys(page), ['CTT-1', 'CTT-3']);
  assert.equal(await count(page, 'todo'), '1/2');
  assert.equal(await count(page, 'doing'), '1/1');
  await shot('tc-1-step2-dang');

  await search(page).fill('');
  await search(page).click();
  await page.keyboard.type('ctt-2');
  await waitKeys(page, ['CTT-2']);
  assert.deepEqual(await keys(page), ['CTT-2']);
  await shot('tc-1-step3-ctt-2');

  await search(page).fill('');
  await waitKeys(page, ['CTT-1', 'CTT-2', 'CTT-3']);
  assert.equal(await count(page, 'todo'), '2');
  assert.equal(await count(page, 'doing'), '1');
  for (const c of ['todo', 'doing', 'finished', 'done']) assert.ok(!(await count(page, c)).includes('/'), c);
  await shot('tc-1-step4-cleared');

  await page.locator('#side [data-act=inbox]').click();
  await page.locator('#main h1', { hasText: 'Needs you' }).waitFor();
  assert.equal(await search(page).count(), 0);
  await shot('tc-1-step5-needs-you');
}));
