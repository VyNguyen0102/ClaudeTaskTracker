'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, box, askPermission } = require('./helpers');

const near = (a, b, what) => assert.ok(Math.abs(a - b) <= 2, `${what}: ${a} is not within 2px of ${b}`);

test('TC-2: Stack is fixed bottom-right, with chat closed and open', { timeout: 120000 }, () => withApp({ tasks: [['Plan the work', 'todo']] }, async ({ page, pid, shot }) => {
  await askPermission(page, pid);
  assert.equal(await page.locator('#banners').evaluate((e) => getComputedStyle(e).position), 'fixed');

  const s = await box(page, '#banners'), main = await box(page, '#main');
  near(800 - s.bottom, 20, 'bottom gap, chat closed');
  near(main.right - s.right, 20, 'right gap to main, chat closed');
  assert.ok(s.width <= 420, `width ${s.width}`);
  await shot('tc-2-step1-chat-closed');

  await page.locator('#main .head').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('Meta+j');
  await page.locator('#app.chatting #chat').waitFor();
  await page.waitForTimeout(200);
  assert.equal(await page.locator('#banners').evaluate((e) => getComputedStyle(e).position), 'fixed');
  const s2 = await box(page, '#banners'), chat = await box(page, '#chat');
  near(800 - s2.bottom, 20, 'bottom gap, chat open');
  near(chat.left - s2.right, 20, 'right gap to the chat panel');
  assert.ok(s2.width <= 420, `width ${s2.width}`);
  await shot('tc-2-step2-chat-open');
}));
