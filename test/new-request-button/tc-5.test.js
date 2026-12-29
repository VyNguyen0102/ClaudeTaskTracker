'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, todoButton, widths, firstAfterH2 } = require('./helpers');

test('TC-5: Button visible while search matches nothing', { timeout: 120000 }, () => withApp('allColumns', async ({ page, shot }) => {
  const todo = page.locator('section[data-col=todo]');
  await todo.locator('.card[data-act=open]').first().waitFor();
  const search = page.getByRole('searchbox', { name: 'Search tasks' });
  await search.click();
  await page.keyboard.type('zzz-no-match');
  await todo.locator('.empty', { hasText: 'No matching tasks' }).waitFor();
  assert.equal(await todo.locator('.card[data-act=open]').count(), 0, 'no Todo task shown');
  assert.ok(await todoButton(page).isVisible(), 'button visible');
  assert.ok(await firstAfterH2(page), 'button at the top of Todo');
  const w = await widths(page);
  assert.ok(Math.abs(w.button - w.content) <= 2, `width ${w.button} vs content ${w.content}`);
  await shot('tc-5-search-no-match');
}));
