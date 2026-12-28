'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp } = require('./helpers');

test('TC-5: Chat text and caret survive a chat repaint while typing by keyboard', { timeout: 120000 }, () => withApp({ withChat: true }, async ({ a, page, shot }) => {
  await page.getByRole('button', { name: 'Chat', exact: true }).click();
  await page.locator('#chat', { hasText: 'Seeded reply' }).waitFor();
  const msg = page.getByRole('textbox', { name: 'Message' });
  await msg.click();
  await page.keyboard.type('hello');

  await page.evaluate((id) => api.call('clearChat', id), a.project);
  await page.waitForFunction(() => !document.querySelector('#chat').textContent.includes('Seeded reply'));
  const st = await page.evaluate(() => { const t = document.querySelector('#chat textarea'); return { active: document.activeElement === t, value: t.value, caret: t.selectionStart }; });
  assert.deepEqual(st, { active: true, value: 'hello', caret: 5 });
  assert.equal(await msg.inputValue(), 'hello');
  await shot('tc-5-chat-cleared');
}));
