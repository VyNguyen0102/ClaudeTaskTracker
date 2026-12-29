'use strict';
// TC-16: npm test runs the close tests
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

test('TC-16: the npm test script includes test/close-todo/*.test.js', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'package.json'), 'utf8'));
  assert.ok(pkg.scripts.test.split(/\s+/).includes('test/close-todo/*.test.js'), pkg.scripts.test);
  console.log(pkg.scripts.test);
});
