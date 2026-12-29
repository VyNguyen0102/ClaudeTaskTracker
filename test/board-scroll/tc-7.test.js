'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, state, wheel } = require('./helpers');

test('TC-7: drag a card onto a scrolled column', { timeout: 120000 }, () => withApp({}, async ({ page, ids, shot }) => {
  await wheel(page, 'done', 600);
  assert.ok((await state(page)).cols.done.scrollTop > 0, 'Done scrolled');

  const src = await page.locator('#main .col.c-finished .card[draggable=true]').first().boundingBox();
  const dst = await page.locator('#main .col.c-done').boundingBox();
  await page.mouse.move(src.x + src.width / 2, src.y + src.height / 2);
  await page.mouse.down();
  await page.mouse.move(src.x + src.width / 2 + 10, src.y + src.height / 2, { steps: 3 });
  await page.mouse.move(dst.x + dst.width / 2, dst.y + dst.height / 2, { steps: 10 });
  await page.mouse.move(dst.x + dst.width / 2, dst.y + dst.height / 2 + 5, { steps: 2 });

  const over = await page.evaluate(() => [...document.querySelectorAll('#main .col.over')].map((c) => c.dataset.col));
  await shot('tc-7-dragging-over-done');
  assert.deepEqual(over, ['done']);

  await page.mouse.up();
  await page.locator('#drawer:not([hidden]) .tabs button.on', { hasText: 'Evidence' }).waitFor({ timeout: 10000 });
  await page.waitForTimeout(200);
  await shot('tc-7-after-drop');
  assert.equal(await page.evaluate(() => S.tab), 'proof');
  assert.equal(await page.evaluate(() => S.task), ids.finished);
  assert.equal(await page.evaluate((id) => S.data.tasks.find((t) => t.id === id).col, ids.finished), 'finished');
  assert.equal(await page.locator('#main .col.c-finished .card[draggable=true]').count(), 1, 'card still in Finished');
}));
