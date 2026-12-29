'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { withOverview, sections } = require('./helpers');

const description = '## Goal\nShow the description as Markdown.\n\n## Changes\n- Add a renderer\n- Use it on **Overview**\n\n### Notes\nKeep `h()` escaping.';
const summary = '- Added `markdown.js`\n- Rendered Description and Change summary\n- Added tests';
const request = '## Raw request\n- make it readable';

test('TC-5: Overview shows formatted Description and Change summary', async () => {
  await withOverview({ description, summary, request }, async ({ page, shot }) => {
    const s = await sections(page);
    const d = s['Description'], c = s['Change summary'], o = s['Original request'];
    assert.ok(d && c && o, 'all three sections are shown');
    assert.match(d.cls, /\bmd\b/, 'Description is in a .md container');
    assert.match(c.cls, /\bmd\b/, 'Change summary is in a .md container');
    assert.strictEqual(d.h2, 2, 'Description has two h2');
    assert.strictEqual(d.li, 2, 'Description has two li');
    assert.strictEqual(c.li, 3, 'Change summary has three li');
    assert.doesNotMatch(d.text, /##/, 'no raw ## left in Description');

    const sizes = await page.evaluate(() => {
      const title = [...document.querySelectorAll('#drawer .db h3')].find((x) => x.textContent.trim() === 'Description');
      const px = (el) => parseFloat(getComputedStyle(el).fontSize);
      const md = document.querySelector('#drawer .md');
      return { title: px(title), h2: px(md.querySelector('h2')), h3: px(md.querySelector('h3')),
        h1: (() => { const x = document.createElement('h1'); md.appendChild(x); const v = px(x); x.remove(); return v; })() };
    });
    assert.ok(sizes.h2 <= sizes.title, `.md h2 (${sizes.h2}px) is not larger than the section title (${sizes.title}px)`);
    assert.ok(sizes.h3 <= sizes.title, `.md h3 (${sizes.h3}px) is not larger than the section title (${sizes.title}px)`);
    assert.ok(sizes.h1 <= sizes.title, `.md h1 (${sizes.h1}px) is not larger than the section title (${sizes.title}px)`);

    assert.doesNotMatch(o.cls, /\bmd\b/, 'Original request is not Markdown');
    assert.ok(o.text.includes('## Raw request'), 'Original request shows ## as text');
    assert.ok(o.text.includes('- make it readable'));
    assert.strictEqual(o.li, 0);
    await page.locator('#drawer .md h2').first().scrollIntoViewIfNeeded();
    await shot('tc-5-overview-markdown');
  });
});
