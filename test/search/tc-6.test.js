const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '../../src/ui/index.html'), 'utf8');

test('TC-6: index.html loads search.js before app.js', () => {
  const srcs = [...html.matchAll(/<script\b[^>]*\bsrc\s*=\s*["']([^"']+)["']/gi)].map(m => m[1]);
  const iSearch = srcs.indexOf('search.js');
  const iApp = srcs.indexOf('app.js');
  assert.ok(iSearch !== -1, 'thiếu search.js: ' + srcs.join(', '));
  assert.ok(iApp !== -1, 'thiếu app.js: ' + srcs.join(', '));
  assert.ok(iSearch < iApp, 'search.js phải đứng trước app.js: ' + srcs.join(', '));
});
