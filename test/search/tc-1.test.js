const test = require('node:test');
const assert = require('node:assert');
const { matchTask } = require('../../src/ui/search.js');

const task = { key: 'CTT-12', title: 'Thêm hàm cộng' };

test('TC-1: matches the key, ignoring case', () => {
  assert.strictEqual(matchTask(task, 'ctt-12'), true);
  assert.strictEqual(matchTask(task, 'T-1'), true);
  assert.strictEqual(matchTask(task, 'ctt-13'), false);
});
