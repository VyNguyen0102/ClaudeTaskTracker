'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, counts, labelChip, apiCall } = require('./helpers');

const tasks = [{ key: 'CTT-1', title: 'Task A', col: 'doing' }, { key: 'CTT-2', title: 'Task B', col: 'doing' }];
const paused = (want) => (w) => !!S.data.projects.find((p) => p.id === S.project).paused === w;

test('TC-9: Pause, resume and stop update the crab live', { timeout: 120000 }, () => withApp({ tasks }, 'doing', async ({ page, shot, project, ids }) => {
  assert.deepEqual(await counts(page), { crabs: 2, chips: 2 });

  await apiCall(page, ['updateProject', project, { paused: true }], paused(true), true);
  await page.locator('#main .head .chip', { hasText: /^Paused$/ }).waitFor();
  assert.deepEqual(await counts(page), { crabs: 0, chips: 0 });
  await shot('tc-9-step1-paused');

  await apiCall(page, ['updateProject', project, { paused: false }], paused(false), false);
  await page.locator('#main .head .chip', { hasText: /^Paused$/ }).waitFor({ state: 'detached' });
  assert.deepEqual(await counts(page, 'CTT-1'), { crabs: 1, chips: 1 });
  assert.deepEqual(await counts(page, 'CTT-2'), { crabs: 1, chips: 1 });
  await shot('tc-9-step2-resumed');

  await apiCall(page, ['stopTask', ids['CTT-1']], (id) => S.data.tasks.find((t) => t.id === id).label.text === 'Error', ids['CTT-1']);
  await labelChip(page, 'CTT-1', 'Error').waitFor();
  assert.deepEqual(await counts(page, 'CTT-1'), { crabs: 0, chips: 0 });
  assert.deepEqual(await counts(page, 'CTT-2'), { crabs: 1, chips: 1 });
  await shot('tc-9-step3-stopped');
}));
