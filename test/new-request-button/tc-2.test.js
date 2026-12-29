'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, newReqButtons } = require('./helpers');

test('TC-2: Header no longer has the button', { timeout: 120000 }, () => withApp('allColumns', async ({ page, shot }) => {
  const head = page.locator('#main .head');
  await head.waitFor();
  assert.equal(await newReqButtons(head).count(), 0, 'no New request button in .head');
  assert.equal(await head.locator('[data-act=new-req]').count(), 0, 'no new-req action in .head');
  // The seeded project is paused, so the Pause button reads Resume.
  for (const name of ['Resume', 'Settings', 'Chat']) assert.equal(await head.locator('button', { hasText: new RegExp(`^${name}$`) }).count(), 1, `${name} in .head`);
  assert.equal(await head.locator('button[data-act=pause]').count(), 1, 'Pause button in .head');
  assert.equal(await head.locator('input[type=search]').count(), 1, 'search input in .head');
  await shot('tc-2-header');
}));
