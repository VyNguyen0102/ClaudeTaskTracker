'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { withOverview, sections } = require('./helpers');

const description = '## Goal\nTry this: <img src=x onerror=window.__xss=1>\n\n- and <script>window.__xss=2</script>';

test('TC-6: injected HTML in the description is shown as text', async () => {
  await withOverview({ description, summary: '- <img src=x onerror=window.__xss=3>', request: 'Plain request' }, async ({ page, shot }) => {
    await page.waitForTimeout(500);
    const s = await sections(page);
    const d = s['Description'];
    assert.ok(d, 'the Description section is shown');
    assert.match(d.cls, /\bmd\b/);
    assert.strictEqual(d.img, 0, 'no img element in Description');
    assert.strictEqual(s['Change summary'].img, 0, 'no img element in Change summary');
    assert.strictEqual(await page.evaluate(() => document.querySelectorAll('#drawer .md img, #drawer .md script').length), 0);
    assert.strictEqual(await page.evaluate(() => typeof window.__xss), 'undefined', 'window.__xss is undefined');
    assert.ok(d.text.includes('<img src=x onerror=window.__xss=1>'), 'the text <img is visible');
    await page.locator('#drawer .md', { hasText: '<img' }).first().waitFor({ state: 'visible' });
    await shot('tc-6-overview-injected-html');
  });
});
