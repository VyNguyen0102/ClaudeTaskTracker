'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, reqCards, toast } = require('./helpers');

test('TC-3: Close a request card', { timeout: 120000 }, () => withApp({
  requests: [{ content: 'Interviewing request\nmore detail' }, { content: 'Broken request', status: 'error', error: 'The interview failed' }],
}, async ({ page, shot }) => {
  await reqCards(page).nth(1).waitFor();
  assert.equal(await reqCards(page).count(), 2);
  const drawer = () => page.evaluate(() => ({ hidden: document.querySelector('#drawer').hidden, task: S.task }));
  const before = await drawer();
  // The request button is its own action, not the drawer's ✕.
  for (const b of await page.locator('[data-act=close-req]').all()) {
    assert.equal(await b.textContent(), 'Close request');
    assert.notEqual(await b.getAttribute('aria-label'), 'Close');
  }
  await shot('tc-3-step0-start');

  const interviewing = reqCards(page).filter({ hasText: 'Interviewing request' });
  await interviewing.locator('[data-act=close-req]').click();
  await interviewing.waitFor({ state: 'detached' });
  assert.equal(await reqCards(page).count(), 1);
  assert.equal(await toast(page).textContent(), 'Closed request');
  assert.deepEqual(await drawer(), before);
  await shot('tc-3-step1-interviewing-closed');

  const failed = reqCards(page).filter({ hasText: 'Broken request' });
  assert.equal(await failed.locator('.chip.bad').textContent(), 'Error');
  await failed.locator('[data-act=close-req]').click();
  await failed.waitFor({ state: 'detached' });
  assert.equal(await reqCards(page).count(), 0);
  assert.equal(await toast(page).textContent(), 'Closed request');
  assert.deepEqual(await drawer(), before);
  assert.equal(await page.locator('#toast.err').count(), 0);
  await shot('tc-3-step2-error-closed');
}));
