'use strict';
const test = require('node:test'), assert = require('assert');
const { withApp, state, wheel } = require('./helpers');

const searchBox = (page) => page.getByRole('searchbox', { name: 'Search tasks' }).boundingBox();

test('TC-2: column title stays visible and uncovered, page header does not move', { timeout: 120000 }, () => withApp({}, async ({ page, shot }) => {
  const s0 = await searchBox(page);
  await wheel(page, 'done', 800);
  const st = await state(page);
  assert.ok(st.cols.done.scrollTop >= 300, `Done scrolled at least 300px (got ${st.cols.done.scrollTop})`);

  const h = await page.evaluate(() => {
    const col = document.querySelector('#main .col.c-done'), h2 = col.querySelector('h2'), r = h2.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return { top: r.top, colTop: col.getBoundingClientRect().top, bg: getComputedStyle(h2).backgroundColor, text: h2.textContent, onH2: !!hit && h2.contains(hit) };
  });
  assert.ok(h.top - h.colTop >= 0 && h.top - h.colTop <= 20, `h2 top ${h.top} near column top ${h.colTop}`);
  assert.match(h.text, /Done\s+25/);
  const m = h.bg.match(/rgba?\(([^)]+)\)/); assert.ok(m, h.bg);
  const parts = m[1].split(',').map((x) => +x.trim());
  assert.ok(parts.length === 3 || parts[3] === 1, `opaque background, got ${h.bg}`);
  assert.ok(h.onH2, 'elementFromPoint at the h2 centre is the h2 or a child');

  const s1 = await searchBox(page);
  assert.deepEqual(s1, s0);
  await shot('tc-2-sticky-title');
}));
