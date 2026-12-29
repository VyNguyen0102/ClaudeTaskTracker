'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, newReqButtons } = require('./helpers');

test('TC-8: Other columns have no button', { timeout: 120000 }, () => withApp('allColumns', async ({ page, shot }) => {
  for (const c of ['todo', 'doing', 'finished', 'done']) await page.locator(`section[data-col=${c}] .card[data-act=open]`).first().waitFor();
  for (const c of ['doing', 'finished', 'done']) {
    const col = page.locator(`section[data-col=${c}]`);
    assert.equal(await newReqButtons(col).count(), 0, `no New request button in ${c}`);
    assert.equal(await col.locator('[data-act=new-req]').count(), 0, `no new-req action in ${c}`);
  }
  assert.equal(await newReqButtons(page.locator('section[data-col=todo]')).count(), 1, 'Todo still has it');
  await shot('tc-8-other-columns');
}));
