'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, openTask } = require('./helpers');

test('TC-2: No Close task outside Todo', { timeout: 120000 }, () => withApp({
  tasks: [{ key: 'CTT-1', title: 'Todo task' }, { key: 'CTT-2', title: 'Doing task', col: 'doing' }, { key: 'CTT-3', title: 'Finished task', col: 'finished' }, { key: 'CTT-4', title: 'Done task', col: 'done' }],
}, async ({ page, shot }) => {
  // Control: the Todo task has the button, so its absence below is meaningful.
  await openTask(page, 'CTT-1');
  assert.equal(await page.locator('#drawer [data-act=close-task]').count(), 1);

  for (const [key, col] of [['CTT-2', 'doing'], ['CTT-3', 'finished'], ['CTT-4', 'done']]) {
    await openTask(page, key);
    // The actions row has rendered: the drawer's own close button is there.
    await page.locator('#drawer [data-act=close]').waitFor();
    assert.equal(await page.locator('#drawer [data-act=close-task]').count(), 0, key);
    assert.equal(await page.locator('#drawer button', { hasText: /^Close task$/ }).count(), 0, key);
    await shot(`tc-2-${col}`);
  }
}));
