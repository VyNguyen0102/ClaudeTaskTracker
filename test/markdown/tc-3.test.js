const test = require('node:test');
const assert = require('node:assert');
const { renderMarkdown } = require('../../src/ui/markdown.js');

test('TC-3: raw HTML and javascript links are neutralised', () => {
  const input = ['<img src=x onerror=alert(1)>', '', '<script>alert(1)</script>', '', '[link](javascript:alert(1))', '', '- **<img src=x>** `<script>`'].join('\n');
  const html = renderMarkdown(input);
  assert.doesNotMatch(html, /<img/i);
  assert.doesNotMatch(html, /<script/i);
  assert.doesNotMatch(html, /<a[\s>]/i);
  assert.doesNotMatch(html, /href/i);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.ok(html.includes('[link](javascript:alert(1))'), 'the link source text is kept exactly');
  // Every tag left in the output is one the renderer makes.
  const tags = html.match(/<\/?([a-z0-9]+)/gi).map((t) => t.replace(/[</]/g, '').toLowerCase());
  for (const t of tags) assert.ok(['p', 'ul', 'li', 'strong', 'code', 'br'].includes(t), 'unexpected tag ' + t);
});

test('TC-3: quotes and ampersands are escaped like h()', () => {
  assert.strictEqual(renderMarkdown(`a & b "c" 'd'`), '<p>a &amp; b &quot;c&quot; &#39;d&#39;</p>');
});
