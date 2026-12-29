'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, state } = require('./helpers');

test('TC-4: short columns fill the board height without a scrollbar', { timeout: 120000 }, () => withApp({ counts: { todo: 1 } }, async ({ page, shot }) => {
  const inner = await page.evaluate(() => { const b = document.querySelector('#main .board'); return b.getBoundingClientRect().bottom - parseFloat(getComputedStyle(b).paddingBottom); });
  const st = await state(page);
  await shot('tc-4-short-columns');
  for (const [c, v] of Object.entries(st.cols)) {
    assert.ok(Math.abs(v.bottom - inner) <= 2, `${c} bottom ${v.bottom} vs board inner bottom ${inner}`);
    assert.equal(v.scrollHeight, v.clientHeight, `${c} has no scrollbar`);
  }
}));
