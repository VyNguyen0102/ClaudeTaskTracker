'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, card, imeStart, imeEnd } = require('./helpers');

test('TC-6: IME composition in chat defers only the chat panel', { timeout: 120000 }, () => withApp({ withChat: true }, async ({ a, page, shot }) => {
  await page.getByRole('button', { name: 'Chat', exact: true }).click();
  await page.locator('#chat', { hasText: 'Seeded reply' }).waitFor();
  const ta = '#chat textarea[data-draft]';
  await imeStart(page, ta, '__chat', 'xin cha');

  await page.evaluate(([p, t]) => Promise.all([api.call('clearChat', p), api.call('hold', t, true)]), [a.project, a.ids['CTT-1']]);
  await page.waitForFunction(() => S.chat.messages.length === 0);
  await card(page, 'CTT-1').locator('.chip', { hasText: /^Hold$/ }).waitFor();
  await page.waitForTimeout(300);

  const before = await page.evaluate((sel) => { const t = document.querySelector(sel); return { same: window.__chat === t, active: document.activeElement === t, value: t.value, seeded: document.querySelector('#chat').textContent.includes('Seeded reply') }; }, ta);
  assert.deepEqual(before, { same: true, active: true, value: 'xin cha', seeded: true });
  await shot('tc-6-step4-composing');

  await imeEnd(page, '__chat', 'xin chào');
  await page.waitForFunction(() => !document.querySelector('#chat').textContent.includes('Seeded reply'));
  const after = await page.evaluate((sel) => { const t = document.querySelector(sel); return { active: document.activeElement === t, value: t.value }; }, ta);
  assert.deepEqual(after, { active: true, value: 'xin chào' });
  await shot('tc-6-step6-ended');
}));
