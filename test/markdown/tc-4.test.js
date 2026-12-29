const test = require('node:test');
const assert = require('node:assert');
const { renderMarkdown } = require('../../src/ui/markdown.js');

test('TC-4: empty input and undefined give an empty string', () => {
  assert.strictEqual(renderMarkdown(''), '');
  assert.strictEqual(renderMarkdown(undefined), '');
  assert.strictEqual(renderMarkdown(null), '');
  assert.strictEqual(renderMarkdown(), '');
});

test('TC-4: plain text with two paragraphs gives two <p> elements', () => {
  const text = 'Add a search box to the board header.\nIt filters cards while typing.\n\nOld tasks keep working as before.';
  const html = renderMarkdown(text);
  const ps = html.match(/<p>[\s\S]*?<\/p>/g) || [];
  assert.strictEqual(ps.length, 2);
  assert.strictEqual(html, '<p>Add a search box to the board header.<br>It filters cards while typing.</p><p>Old tasks keep working as before.</p>');
});
