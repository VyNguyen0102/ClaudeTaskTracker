'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, askQuestion } = require('./helpers');

// The inbox row appears when a project has more than one question with a suggestion.
test('TC-11: Inbox row stays in the page flow', { timeout: 150000 }, () => withApp({ paused: 0 }, async ({ page, pid, shot }) => {
  await askQuestion(page, pid, 'Add a greeting');
  await askQuestion(page, pid, 'Add a farewell');
  await page.locator('#side [data-act=inbox]').click();
  const row = page.locator('#main .banner.flat');
  await row.waitFor({ timeout: 60000 });
  assert.equal(await row.evaluate((e) => getComputedStyle(e).position), 'static');
  assert.equal(await row.evaluate((e) => !!e.closest('#banners')), false);
  assert.equal(await page.locator('#banners .banner').count(), 0, 'the stack is empty in the inbox');
  await shot('tc-11-inbox-row');
}));
