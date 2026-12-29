'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, widths, firstAfterH2 } = require('./helpers');

test('TC-6: Button keeps its place and width with chat open', { timeout: 120000 }, () => withApp('allColumns', async ({ page, shot }) => {
  await page.locator('section[data-col=todo] .card[data-act=open]').first().waitFor();
  await page.locator('.head button[data-act=chat]').click();
  await page.locator('#app.chatting #chat textarea').waitFor();
  const cols = await page.evaluate(() => getComputedStyle(document.querySelector('.board')).gridTemplateColumns);
  assert.equal(cols.split(' ').length, 4, `four columns: ${cols}`);
  assert.ok(await firstAfterH2(page), 'button is first after the Todo h2');
  const w = await widths(page);
  assert.ok(Math.abs(w.button - w.content) <= 2, `width ${w.button} vs content ${w.content}`);
  await shot('tc-6-chat-open');
}));
