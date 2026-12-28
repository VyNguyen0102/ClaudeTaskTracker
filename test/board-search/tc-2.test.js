'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, count, search, waitKeys } = require('./helpers');

test('TC-2: No matching tasks and 0/0 for empty columns', { timeout: 120000 }, () => withApp({}, async ({ page, shot }) => {
  await search(page).click();
  await page.keyboard.type('xyz');
  await waitKeys(page, []);
  const col = (c) => page.locator(`.col.c-${c}`);
  for (const [c, total] of [['todo', 2], ['doing', 1]]) {
    assert.equal(await col(c).locator('.card[data-act=open]').count(), 0, c);
    assert.ok((await col(c).textContent()).includes('No matching tasks'), c);
    assert.equal(await count(page, c), `0/${total}`);
  }
  for (const [c, text] of [['finished', 'Finished tasks wait here for your approval.'], ['done', 'Merged tasks.']]) {
    const t = await col(c).textContent();
    assert.ok(t.includes(text), c);
    assert.ok(!t.includes('No matching tasks'), c);
    assert.equal(await count(page, c), '0/0');
  }
  await shot('tc-2-no-match');
}));
