'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, openDetail, expectClosed } = require('./helpers');

test('TC-5: Click in the chat panel closes the detail and Send still works', { timeout: 120000 }, () => withApp({ chat: true }, async ({ page, shot }) => {
  const box = page.locator('#chat textarea');
  await box.click();
  await expectClosed(page);
  assert.ok(await page.locator('#chat').isVisible());
  assert.ok(await box.evaluate((e) => document.activeElement === e), 'the message box has focus');
  await shot('tc-5-chat-click');

  await openDetail(page, 'CTT-1');
  await box.fill('Hello from the outside click test');
  await page.locator('#chat [data-act=chat-send]').click();
  await expectClosed(page);
  await page.locator('#chat .msg.user', { hasText: 'Hello from the outside click test' }).waitFor({ timeout: 10000 });
  await shot('tc-5-chat-send');
}));
