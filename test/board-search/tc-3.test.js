'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, keys, search, waitKeys } = require('./helpers');

test('TC-3: Query clears on project change and stays on the same project', { timeout: 120000 }, () => withApp({ withB: true }, async ({ page, shot }) => {
  const side = (name) => page.locator('#side [data-act=project]', { hasText: name });
  const inbox = () => page.locator('#side [data-act=inbox]');
  const onBoard = (name) => page.locator('#main h1', { hasText: name }).waitFor();
  const expectA = async (value, want) => {
    await onBoard('Demo A');
    await waitKeys(page, want);
    assert.equal(await search(page).inputValue(), value);
    assert.deepEqual(await keys(page), want);
  };

  await search(page).click();
  await page.keyboard.type('dang');
  await expectA('dang', ['CTT-1', 'CTT-3']);
  await shot('tc-3-step1-typed');

  await side('Demo A').click();
  await page.waitForTimeout(400);
  await expectA('dang', ['CTT-1', 'CTT-3']);
  await shot('tc-3-step2-same-project');

  await inbox().click();
  await page.locator('#main h1', { hasText: 'Needs you' }).waitFor();
  await side('Demo A').click();
  await expectA('dang', ['CTT-1', 'CTT-3']);
  await shot('tc-3-step3-via-needs-you');

  await side('Demo B').click();
  await onBoard('Demo B');
  await waitKeys(page, ['BBB-1']);
  assert.equal(await search(page).inputValue(), '');
  await shot('tc-3-step4-project-b');

  await side('Demo A').click();
  await expectA('', ['CTT-1', 'CTT-2', 'CTT-3']);
  await shot('tc-3-step5-back-to-a');

  await search(page).click();
  await page.keyboard.type('dang');
  await waitKeys(page, ['CTT-1', 'CTT-3']);
  await inbox().click();
  await page.getByRole('button', { name: 'View evidence' }).click();
  await page.locator('#drawer h2', { hasText: 'Task of B' }).waitFor();
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await onBoard('Demo B');
  await waitKeys(page, ['BBB-1']);
  assert.equal(await search(page).inputValue(), '');
  await shot('tc-3-step6-view-evidence');

  await side('Demo A').click();
  await expectA('', ['CTT-1', 'CTT-2', 'CTT-3']);
  await shot('tc-3-step7-back-to-a');
}));
