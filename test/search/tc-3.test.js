const test = require('node:test');
const assert = require('node:assert');
const { matchTask } = require('../../src/ui/search.js');

const task = { key: 'CTT-12', title: 'Thêm hàm cộng' };

test('TC-3: empty query, spaces only, and surrounding spaces', () => {
  assert.strictEqual(matchTask(task, ''), true);
  assert.strictEqual(matchTask(task, '   '), true);
  assert.strictEqual(matchTask(task, '  cộng  '), true);
  assert.strictEqual(matchTask(task, '  trừ  '), false);
});
