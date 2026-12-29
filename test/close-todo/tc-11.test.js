'use strict';
// TC-11: Unknown ids and busy task
const test = require('node:test');
const assert = require('node:assert');
const { setup } = require('./helpers');

test('TC-11: unknown ids and a busy task are rejected without changes', async () => {
  const w = await setup();
  try {
    const id = w.task();
    w.tr.busy.add(id);
    const before = w.dump();
    assert.throws(() => w.tr.closeTask(9999), { message: 'Task not found' });
    assert.throws(() => w.tr.reopenTask(9999), { message: 'Task not found' });
    assert.throws(() => w.tr.closeRequest(9999), { message: 'Request not found' });
    assert.throws(() => w.tr.reopenRequest(9999), { message: 'Request not found' });
    assert.throws(() => w.tr.closeTask(id), { message: 'The task is being processed, try again shortly' });
    assert.strictEqual(w.dump(), before, 'no row changed');
    assert.strictEqual(w.row('tasks', id).closed_at, null);
    console.log('all five calls rejected, rows unchanged');
  } finally { w.end(); }
});
