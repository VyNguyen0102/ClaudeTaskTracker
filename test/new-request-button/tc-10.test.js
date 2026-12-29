'use strict';
const test = require('node:test'), assert = require('assert'), fs = require('fs'), path = require('path');

test('TC-10: npm script runs the tests one at a time', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', 'package.json'), 'utf8'));
  assert.equal(pkg.scripts['test:new-request-button'], 'node --test --test-concurrency=1 test/new-request-button/*.test.js');
});
