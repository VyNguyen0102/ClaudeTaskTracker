'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, todoButton, widths, firstAfterH2 } = require('./helpers');

test('TC-4: Button visible and full width on empty Todo', { timeout: 120000 }, () => withApp('empty', async ({ page, shot }) => {
  const todo = page.locator('section[data-col=todo]');
  const empty = todo.locator('.empty');
  await empty.waitFor();
  assert.equal(await todo.locator('.card').count(), 0, 'Todo is empty');
  const b = todoButton(page);
  assert.ok(await b.isVisible(), 'button visible');
  assert.ok(await firstAfterH2(page), 'button at the top of Todo');
  const bb = await b.boundingBox(), eb = await empty.boundingBox();
  assert.ok(bb.y + bb.height <= eb.y, 'button above the empty message');
  const w = await widths(page);
  assert.ok(Math.abs(w.button - w.content) <= 2, `width ${w.button} vs content ${w.content}`);
  await shot('tc-4-empty-todo');
}));
