'use strict';
// TC-14: Existing entry points reject closed items
const test = require('node:test');
const assert = require('node:assert');
const { setup } = require('./helpers');

test('TC-14: change, hold, retry and chat tools reject closed items', async () => {
  const w = await setup();
  try {
    const id = w.task({ error: 'Claude stopped' });
    w.session('refine', { requirement_id: w.row('tasks', id).requirement_id, task_id: id }, 'error');
    const r = w.req('Closed request', 'error', { error: 'Claude stopped' });
    w.session('interview', { requirement_id: r }, 'error');
    w.tr.closeTask(id); w.tr.closeRequest(r);
    const key = w.row('tasks', id).key, chat = { project_id: w.pid };
    const before = w.dump();

    const closed = { message: 'This task is closed' };
    assert.throws(() => w.tr.changeTask(id, 'Make it blue'), closed);
    assert.throws(() => w.tr.hold(id, true), closed);
    assert.throws(() => w.tr.retry({ taskId: id }), closed);
    assert.throws(() => w.tr.tool_change_task(chat, { key, instruction: 'Make it blue' }), closed);
    assert.throws(() => w.tr.tool_hold_task(chat, { key, hold: true }), closed);
    assert.throws(() => w.tr.tool_retry_task(chat, { key }), closed);
    assert.throws(() => w.tr.retry({ requirementId: r }), { message: 'This request is closed' });

    assert.strictEqual(w.row('requirements', r).status, 'closed');
    assert.strictEqual(w.row('tasks', id).error, 'Claude stopped');
    assert.strictEqual(w.dump(), before, 'no status, session or row changed');
    console.log('7 calls rejected, rows unchanged');
  } finally { w.end(); }
});
