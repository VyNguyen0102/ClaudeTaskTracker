'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, MAIN, isOpen, tab, waitImage, backdropPoint } = require('./helpers');

test('TC-5: Backdrop click closes an attached image viewer', { timeout: 120000 }, () => withApp(async ({ page, shot, id }) => {
  await page.locator('.col.c-finished .card[data-act=open]').first().click();
  await page.locator('#drawer .tabs button', { hasText: 'Overview' }).click();
  await page.locator('#drawer .tabs .on', { hasText: 'Overview' }).waitFor();
  await page.locator('#drawer [data-act=view-att] img[src]').waitFor();
  await page.locator('#drawer [data-act=view-att]').click();
  await page.locator(`${MAIN} img[alt="Attached image"]`).waitFor();
  await waitImage(page, MAIN);
  assert.equal(await isOpen(page, 'dialog.nested'), false, 'the main viewer is used, not the nested one');
  await shot('tc-5-attachment-open');

  const p = await backdropPoint(page, MAIN);
  await page.mouse.click(p.x, p.y);
  await page.waitForFunction(() => !document.querySelector('#modal').open, null, { timeout: 5000 });
  await page.waitForTimeout(300);
  assert.equal(await isOpen(page, 'dialog[open]'), false);
  assert.deepEqual(await tab(page), { task: id, tab: 'req', drawerHidden: false, on: 'Overview' });
  await shot('tc-5-attachment-closed');
}));
