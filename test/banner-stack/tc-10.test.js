'use strict';
const test = require('node:test'), assert = require('assert'), fs = require('fs'), path = require('path');
const { withApp } = require('./helpers');

test('TC-10: Sign-in banner reads View', { timeout: 120000 }, async () => {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'ui', 'app.js'), 'utf8');
  assert.ok(!src.includes('>Xem<'), 'app.js has no ">Xem<"');

  await withApp({ tasks: [['Plan the work', 'todo']], scenario: 'login' }, async ({ page, shot }) => {
    await page.evaluate(() => acts['login-claude']());
    await page.waitForFunction(() => document.querySelector('#modal').open);
    // Escape hides the dialog and leaves sign-in waiting in the background.
    await page.keyboard.press('Escape');
    const banner = page.locator('#banners .banner[data-key=login]');
    await banner.waitFor();
    assert.equal(await page.evaluate(() => document.querySelector('#modal').open), false);
    assert.match(await banner.textContent(), /Waiting for you to sign in/);
    const btn = banner.locator('button');
    assert.equal(await btn.count(), 1);
    assert.equal(await btn.textContent(), 'View');
    await shot('tc-10-step1-banner');

    await btn.click();
    await page.waitForFunction(() => document.querySelector('#modal').open);
    assert.match(await page.locator('#modal h2').textContent(), /Claude sign-in/);
    await shot('tc-10-step2-dialog');
  });
});
