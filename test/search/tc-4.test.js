const test = require('node:test');
const assert = require('node:assert');
const { matchTask } = require('../../src/ui/search.js');

const task = { key: 'CTT-12', title: 'Thêm hàm cộng', description: 'Viết hàm trừ' };

test('TC-4: không khớp mô tả và chuỗi không tồn tại', () => {
  assert.strictEqual(matchTask(task, 'trừ'), false);
  assert.strictEqual(matchTask(task, 'xyz'), false);
});
