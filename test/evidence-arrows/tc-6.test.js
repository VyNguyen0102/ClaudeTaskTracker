'use strict';
const test = require('node:test');
const assert = require('assert');
const { withApp, openImage, expectShown, viewer, next, imageLog, mainNow } = require('./helpers');

// The fake answers A at once, C after 200 ms and B after 1500 ms, for the thumbnails and the viewer alike.
const images = ([A, B, C]) => ({ [A]: { delay: 0 }, [B]: { delay: 1500 }, [C]: { delay: 200 } });

test('TC-6: Late response for an earlier image is ignored', { timeout: 120000 }, () => withApp({ images }, async ({ app, page, shot, order, data }) => {
  const [A, B, C] = order;
  await openImage(page, A);
  await next(page).click();
  await next(page).click();
  const clickedAt = await mainNow(app);
  let log = await imageLog(app);
  const entry = (id) => log.filter((e) => e.id === id);
  assert.equal(entry(B)[0].settledAt, null, 'B has not resolved when Next is clicked twice');
  assert.equal(entry(C)[0].settledAt, null, 'C has not resolved when Next is clicked twice');
  let v = await viewer(page);
  assert.equal(v.id, C); assert.equal(v.counter, '3 / 3');

  // C resolves.
  await expectShown(page, C, data, '3 / 3');
  await shot('tc-6-after-c');

  // B resolves later and must not replace C.
  for (let i = 0; i < 50; i++) { log = await imageLog(app); if (entry(B)[0].settledAt) break; await page.waitForTimeout(100); }
  assert.ok(entry(B)[0].settledAt, 'B resolved');
  await page.waitForTimeout(300);
  v = await expectShown(page, C, data, '3 / 3');
  await shot('tc-6-after-b');

  log = await imageLog(app);
  assert.ok(entry(C)[0].settledAt >= clickedAt, 'C resolved after the clicks');
  assert.ok(entry(B)[0].settledAt > entry(C)[0].settledAt, 'B resolved after C');
  assert.ok(entry(B)[0].settledAt > clickedAt, 'B resolved after the clicks');
  assert.equal(entry(B).length, 1, 'exactly one image call for B');
  assert.equal(entry(C).length, 1, 'exactly one image call for C');
  assert.equal(entry(A).length, 1, 'exactly one image call for A');
}));
