'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, stack, box, askPermission } = require('./helpers');

test('TC-3: Answering from the stack removes the banner without moving the board', { timeout: 120000 }, () => withApp({ tasks: [['Plan the work', 'todo']] }, async ({ page, pid, shot }) => {
  await askPermission(page, pid);
  const qid = +(await stack(page).first().getAttribute('data-key')).split(':')[1];
  const before = (await box(page, '#main .board')).top;
  await shot('tc-3-step1-permission');

  await page.locator('#banners button[data-value=Allow]').click();
  await page.waitForFunction(() => !document.querySelector('#banners .banner'));
  assert.equal(await stack(page).count(), 0);
  assert.equal((await box(page, '#main .board')).top, before);
  await shot('tc-3-step2-answered');

  const open = await page.evaluate((id) => api.call('snapshot', S.project).then((d) => d.questions.some((q) => q.id === id)), qid);
  assert.equal(open, false, 'the question is no longer open');
  await page.locator('#side [data-act=inbox]').click();
  await page.locator('#main h1', { hasText: 'Needs you' }).waitFor();
  assert.equal(await page.locator('#main .list .box').count(), 0, 'the inbox has no question');
  await shot('tc-3-step3-inbox');
}));
