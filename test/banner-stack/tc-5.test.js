'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, stack, order, askPermission, askQuestion, makeUnpushed } = require('./helpers');

test('TC-5: Summary turning into a permission goes to the top', { timeout: 150000 }, () => withApp({ paused: 0 }, async ({ page, pid, w, shot }) => {
  assert.equal(await stack(page).count(), 0);
  await askQuestion(page, pid);
  await page.locator('#banners .banner[data-key=questions]', { hasText: 'Claude has 1 question' }).waitFor({ timeout: 40000 });
  await shot('tc-5-step1-summary');

  await makeUnpushed(page, w);
  assert.deepEqual(await order(page), ['setup', 'questions'], 'the newer setup banner is on top');
  await shot('tc-5-step2-setup');

  await askPermission(page, pid);
  const keys = await order(page);
  assert.equal(keys.length, 2);
  assert.match(keys[0], /^perm:\d+$/);
  assert.equal(keys[1], 'setup');
  const first = stack(page).first();
  assert.ok(await first.locator('button[data-value=Allow]').isVisible());
  assert.ok(await first.locator('button[data-value=Deny]').isVisible());
  await shot('tc-5-step3-permission-on-top');
}));
