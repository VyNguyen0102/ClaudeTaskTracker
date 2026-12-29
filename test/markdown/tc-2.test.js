const test = require('node:test');
const assert = require('node:assert');
const { renderMarkdown } = require('../../src/ui/markdown.js');

test('TC-2: a fenced code block keeps its content literal', () => {
  const html = renderMarkdown(['Before', '', '```js', '<b>x</b>', '- not a list', '```', '', 'After'].join('\n'));
  const blocks = html.match(/<pre><code>([\s\S]*?)<\/code><\/pre>/g) || [];
  assert.strictEqual(blocks.length, 1, 'exactly one <pre><code> block');
  const inner = /<pre><code>([\s\S]*?)<\/code><\/pre>/.exec(html)[1];
  assert.strictEqual(inner, '&lt;b&gt;x&lt;/b&gt;\n- not a list');
  assert.doesNotMatch(html, /<ul/);
  assert.doesNotMatch(html, /<li/);
  assert.doesNotMatch(html, /<b>/);
  assert.match(html, /<p>Before<\/p>/);
  assert.match(html, /<p>After<\/p>/);
});
