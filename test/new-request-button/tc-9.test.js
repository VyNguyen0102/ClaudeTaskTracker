'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp } = require('./helpers');

// 1x1 transparent PNG.
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

test('TC-9: Dropping an image still opens the dialog', { timeout: 120000 }, () => withApp('allColumns', async ({ page, shot }) => {
  await page.locator('section[data-col=todo] .card[data-act=open]').first().waitFor();
  await page.evaluate((b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const dt = new DataTransfer();
    dt.items.add(new File([bytes], 'shot.png', { type: 'image/png' }));
    const board = document.querySelector('.board');
    board.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt }));
    board.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
  }, PNG);
  const dialog = page.locator('#modal');
  await dialog.locator('h2', { hasText: 'New request' }).waitFor();
  assert.ok(await dialog.isVisible(), 'New request dialog is visible');
  await dialog.locator('.attbox .att').first().waitFor();
  assert.equal(await dialog.locator('.attbox .att').count(), 1, 'one attached image');
  await shot('tc-9-drop-image');
}));
