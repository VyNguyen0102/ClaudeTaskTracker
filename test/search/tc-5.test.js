const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const code = fs.readFileSync(path.join(__dirname, '../../src/ui/search.js'), 'utf8');

test('TC-5: chạy được trong ngữ cảnh trình duyệt không có module', () => {
  const context = vm.createContext({ window: {} });
  assert.doesNotThrow(() => vm.runInContext(code, context));
  assert.strictEqual(typeof context.window.matchTask, 'function');
  assert.strictEqual(context.window.matchTask({ key: 'CTT-12', title: 'Thêm hàm cộng' }, 'ctt'), true);
});
