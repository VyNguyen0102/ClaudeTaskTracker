'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, todoButton } = require('./helpers');

test('TC-3: Clicking the button opens the dialog and creates a request', { timeout: 120000 }, () => withApp('live', async ({ page, shot }) => {
  await page.locator('section[data-col=todo] .card[data-act=open]').first().waitFor();
  await todoButton(page).click();
  const dialog = page.locator('#modal');
  await dialog.locator('h2', { hasText: 'New request' }).waitFor();
  assert.ok(await dialog.isVisible(), 'dialog is visible');
  await dialog.getByRole('textbox', { name: 'Request' }).fill('Add a dark mode');
  await shot('tc-3-step1-dialog');
  await dialog.locator('button[data-act=save-req]').click();

  const reqCard = page.locator('section[data-col=todo] .card', { hasText: 'Add a dark mode' });
  await reqCard.waitFor({ timeout: 5000 });
  assert.ok(!(await dialog.isVisible()), 'dialog closed');
  // Fake Claude asks a question; leave it unanswered so the request stays in interviewing.
  await reqCard.locator('.chip', { hasText: /to answer|Interviewing/ }).first().waitFor({ timeout: 5000 });

  const following = await page.evaluate(() => {
    const b = document.querySelector('section[data-col=todo] button[data-act=new-req]');
    const c = [...document.querySelectorAll('section[data-col=todo] .card')].find((x) => x.textContent.includes('Add a dark mode'));
    return !!(b.compareDocumentPosition(c) & Node.DOCUMENT_POSITION_FOLLOWING);
  });
  assert.ok(following, 'request card follows the button in DOM order');
  const b = await todoButton(page).boundingBox(), c = await reqCard.boundingBox();
  assert.ok(c.y > b.y + b.height, `card top ${c.y} below button bottom ${b.y + b.height}`);
  await shot('tc-3-step2-request-card');
}));
