'use strict';
// TC-2: Reject closing tasks outside Todo
const test = require('node:test');
const assert = require('node:assert');
const { setup } = require('./helpers');

test('TC-2: tasks in Doing, Finished or Done cannot be closed', async () => {
  const w = await setup();
  try {
    for (const col of ['doing', 'finished', 'done']) {
      const id = w.task({ col });
      const before = w.dump();
      assert.throws(() => w.tr.closeTask(id), { message: 'Only Todo tasks can be closed' }, col);
      assert.strictEqual(w.dump(), before, `no row changed for the ${col} task`);
      assert.strictEqual(w.row('tasks', id).closed_at, null);
      assert.strictEqual(w.row('tasks', id).col, col);
      console.log(`${col}: rejected, row unchanged`);
    }
  } finally { w.end(); }
});
