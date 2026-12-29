const test = require('node:test');
const assert = require('node:assert');
const { renderMarkdown } = require('../../src/ui/markdown.js');

const count = (s, re) => (s.match(re) || []).length;

test('TC-1: basic Markdown elements render', () => {
  const html = renderMarkdown(['## Goal', '', '- one', '- two', '', '1. first', '', '**bold**', '', '*it*', '', '`code`'].join('\n'));
  assert.match(html, /<h2>Goal<\/h2>/);
  const ul = html.match(/<ul>(.*?)<\/ul>/);
  assert.ok(ul, 'a <ul> exists');
  assert.strictEqual(count(ul[1], /<li>/g), 2, 'the <ul> has two <li>');
  assert.match(ul[1], /<li>one<\/li><li>two<\/li>/);
  const ol = html.match(/<ol>(.*?)<\/ol>/);
  assert.ok(ol, 'an <ol> exists');
  assert.strictEqual(count(ol[1], /<li>/g), 1, 'the <ol> has one <li>');
  assert.match(ol[1], /<li>first<\/li>/);
  assert.match(html, /<strong>bold<\/strong>/);
  assert.match(html, /<em>it<\/em>/);
  assert.match(html, /<code>code<\/code>/);
  assert.strictEqual(count(html, /<ul>/g), 1);
  assert.strictEqual(count(html, /<ol>/g), 1);
});

test('TC-1: the lines also work without blank lines between them', () => {
  const html = renderMarkdown('# Title\n### Small\n- one\n- two\n1. first\n**bold** and *it* and `code`');
  assert.match(html, /<h1>Title<\/h1><h3>Small<\/h3><ul><li>one<\/li><li>two<\/li><\/ul><ol><li>first<\/li><\/ol>/);
  assert.match(html, /<p><strong>bold<\/strong> and <em>it<\/em> and <code>code<\/code><\/p>/);
});

test('TC-1: "*" bullets and inline code keep stars literal', () => {
  const html = renderMarkdown('* a\n* b `**x**`');
  assert.strictEqual(html, '<ul><li>a</li><li>b <code>**x**</code></li></ul>');
});
