const test = require('node:test');
const assert = require('node:assert');
const { matchTask } = require('../../src/ui/search.js');

const task = { key: 'CTT-3', title: 'Đăng nhập GitHub' };

test('TC-2: ignores Vietnamese accents and the letter d with stroke', () => {
  assert.strictEqual(matchTask(task, 'dang nhap'), true);
  assert.strictEqual(matchTask(task, 'ĐĂNG'), true);
  assert.strictEqual(matchTask(task, 'đăng nhập'), true);
  assert.strictEqual(matchTask(task, 'github'), true);
  assert.strictEqual(matchTask(task, 'dang xuat'), false);
});
