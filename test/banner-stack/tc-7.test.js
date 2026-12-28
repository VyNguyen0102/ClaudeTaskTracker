'use strict';
const test = require('node:test'), assert = require('assert'), fs = require('fs'), path = require('path');

test('TC-7: index.html loads banners.js before app.js', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'ui', 'index.html'), 'utf8');
  const srcs = [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map((m) => m[1]);
  const b = srcs.indexOf('banners.js'), a = srcs.indexOf('app.js');
  assert.ok(b !== -1, 'banners.js is loaded');
  assert.ok(a !== -1, 'app.js is loaded');
  assert.ok(b < a, `banners.js (${b}) comes before app.js (${a})`);
});
