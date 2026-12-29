'use strict';
const test = require('node:test');
const assert = require('assert');
const { withApp, openImage, expectShown, viewer, next, thumb, imageLog } = require('./helpers');

const images = ([, B]) => ({ [B]: { fail: true } });

test('TC-7: Failed image still counts and arrows keep working', { timeout: 120000 }, () => withApp({ images }, async ({ app, page, shot, order, data }) => {
  const [A, B, C] = order;
  // The thumbnail of B shows the error text.
  await page.waitForFunction((i) => /Fake image failure/.test(document.querySelector(`#drawer .thumb[data-id="${i}"]`)?.textContent || ''), B);
  assert.equal(await thumb(page, B).locator('img').count(), 0);

  await openImage(page, A);
  await expectShown(page, A, data, '1 / 3');
  await next(page).click();
  await page.waitForFunction(() => /Could not load this image/.test(document.querySelector('#modal [data-viewer] .vimg')?.textContent || ''));
  let v = await viewer(page);
  assert.equal(v.open, true, 'the dialog stays open');
  assert.equal(v.viewer, true);
  assert.equal(v.text, 'Could not load this image. Try the next one or close.');
  assert.equal(v.id, null, 'no picture is shown in place of the error');
  assert.equal(v.counter, '2 / 3');
  assert.equal(v.nextDisabled, false);
  assert.equal(v.prevDisabled, false);
  await shot('tc-7-failed');

  await next(page).click();
  await expectShown(page, C, data, '3 / 3');
  await shot('tc-7-next');

  const log = await imageLog(app);
  assert.equal(log.filter((e) => e.id === B).length, 1, 'the failed image was requested once');
}));
