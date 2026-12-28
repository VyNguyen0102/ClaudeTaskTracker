'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, stack, order, askPermission } = require('./helpers');

test('TC-4: Newer permission banner goes above an older setup banner', { timeout: 120000 }, () => withApp({ tasks: [['Plan the work', 'todo']], unpushed: true }, async ({ page, pid, shot }) => {
  await page.locator('#banners .banner[data-key=setup]').waitFor({ timeout: 20000 });
  assert.match(await stack(page).first().textContent(), /Unpushed commits/);
  assert.ok(await page.locator('#banners .banner[data-key=setup] button', { hasText: 'Push' }).isVisible());
  await shot('tc-4-step1-setup');

  await askPermission(page, pid);
  const keys = await order(page);
  assert.equal(keys.length, 2);
  assert.match(keys[0], /^perm:\d+$/);
  assert.equal(keys[1], 'setup');
  assert.ok(await stack(page).first().locator('button[data-value=Allow]').isVisible());
  await shot('tc-4-step2-permission-on-top');
}));
