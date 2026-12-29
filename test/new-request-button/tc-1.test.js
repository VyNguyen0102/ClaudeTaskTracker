'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, newReqButtons, todoButton, widths, firstAfterH2 } = require('./helpers');

test('TC-1: Button sits at the top of Todo above request cards and tasks', { timeout: 120000 }, () => withApp('interviewing', async ({ page, shot }) => {
  const reqCard = page.locator('section[data-col=todo] .card', { hasText: 'Seeded interview request' });
  await reqCard.waitFor();
  await page.locator('section[data-col=todo] .card[data-act=open]').nth(1).waitFor();

  assert.equal(await newReqButtons(page).count(), 1, 'exactly one New request button on the page');
  const b = todoButton(page);
  assert.equal(await b.count(), 1, 'the button is inside the Todo column');
  assert.equal(await b.evaluate((el) => el.parentElement.matches('section[data-col=todo]')), true, 'parent is the Todo section');
  assert.ok(await firstAfterH2(page), 'first element after the Todo h2');
  assert.ok(await b.evaluate((el) => el.classList.contains('primary')), 'has class primary');

  const box = await b.boundingBox();
  const cards = await page.locator('section[data-col=todo] .card').evaluateAll((l) => l.map((c) => c.getBoundingClientRect().top));
  assert.equal(cards.length, 3, 'one request card and two task cards');
  for (const top of cards) assert.ok(box.y + box.height < top, `button bottom ${box.y + box.height} above card top ${top}`);

  const w = await widths(page);
  assert.ok(Math.abs(w.button - w.content) <= 2, `width ${w.button} vs content ${w.content}`);
  await shot('tc-1-button-top-of-todo');
}));
