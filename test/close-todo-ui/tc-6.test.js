'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, keys, count, card, openTask } = require('./helpers');

test('TC-6: Error toast when close fails', { timeout: 120000 }, () => withApp({
  tasks: [{ key: 'CTT-1', title: 'Task that will not close' }],
}, async ({ app, page, shot }) => {
  // Stub in the main process: window.api is frozen by contextBridge, so the page cannot be patched.
  const stubbed = await app.evaluate(({ ipcMain }) => {
    const original = ipcMain._invokeHandlers.get('call');
    if (!original) return false;
    ipcMain.removeHandler('call');
    ipcMain.handle('call', (e, name, args) => (name === 'closeTask' ? { error: 'Only Todo tasks can be closed' } : original(e, name, args)));
    return true;
  });
  assert.equal(stubbed, true);

  await openTask(page, 'CTT-1');
  await page.locator('#drawer [data-act=close-task]').click();
  const err = page.locator('#toast.on.err');
  await err.waitFor();
  assert.equal(await err.textContent(), 'Only Todo tasks can be closed');

  await page.waitForTimeout(6000);
  assert.equal(await err.count(), 1);
  assert.equal(await err.textContent(), 'Only Todo tasks can be closed');
  assert.deepEqual(await keys(page, 'todo'), ['CTT-1']);
  assert.equal(await count(page, 'todo'), '1');
  assert.equal(await card(page, 'CTT-1').count(), 1);
  await shot('tc-6-step1-error-after-6s');

  await err.click();
  await page.locator('#toast.on').waitFor({ state: 'detached' });
  assert.equal(await page.locator('#toast.on').count(), 0);
  assert.deepEqual(await keys(page, 'todo'), ['CTT-1']);
  await shot('tc-6-step2-toast-dismissed');
}));
