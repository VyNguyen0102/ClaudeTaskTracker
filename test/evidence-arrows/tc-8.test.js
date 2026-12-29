'use strict';
const test = require('node:test');
const assert = require('assert');
const { withApp } = require('./helpers');

test('TC-8: Arrow keys keep normal behaviour outside the evidence viewer', { timeout: 120000 }, () => withApp({ attachment: true }, async ({ page, shot }) => {
  // The Evidence tab with its thumbnails is open. Open Request a change for this task.
  await page.waitForFunction(() => document.querySelectorAll('#drawer .thumb img[src]').length === 3);
  await page.evaluate(() => acts.change());
  const ta = page.locator('#modal #chg');
  await ta.waitFor();
  await ta.click();
  await page.keyboard.type('abc');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  assert.equal(await ta.evaluate((x) => x.selectionStart), 1, 'two Left presses move the caret to 1');
  await page.keyboard.press('ArrowRight');
  assert.equal(await ta.evaluate((x) => x.selectionStart), 2, 'one Right press moves the caret to 2');
  assert.equal(await ta.inputValue(), 'abc');
  assert.equal(await page.locator('[data-viewer]').count(), 0, 'no evidence viewer is in the DOM');
  await shot('tc-8-change-dialog');
  await page.locator('#modal [data-act=cancel]').click();
  await page.waitForFunction(() => !document.querySelector('#modal').open);

  // The attachment viewer, from the Overview tab.
  await page.locator('#drawer .tabs button[data-id=req]').click();
  const att = page.locator('#drawer [data-act="view-att"]');
  await page.waitForFunction(() => document.querySelector('#drawer [data-act="view-att"] img')?.getAttribute('src'));
  await att.click();
  const img = page.locator('#modal[open] img[alt="Attached image"]');
  await img.waitFor();
  const before = await img.getAttribute('src');
  assert.ok(before.startsWith('data:image/png;base64,'));
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(300);
  assert.equal(await page.locator('#modal').evaluate((m) => m.open), true);
  assert.equal(await img.getAttribute('src'), before, 'the attachment image does not change');
  assert.equal(await page.locator('[data-viewer], [data-act="img-next"], [data-act="img-prev"], [data-counter]').count(), 0, 'the attachment viewer has no arrows and no counter');
  await shot('tc-8-attachment');
}));
