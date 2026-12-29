'use strict';
// TC-1: Close a Todo task
const test = require('node:test');
const assert = require('node:assert');
const { setup } = require('./helpers');

test('TC-1: closing a Todo task hides it from the board and lists it as closed', async () => {
  const w = await setup();
  try {
    const id = w.task();
    const before = w.tr.snapshot(w.pid);
    assert.ok(before.tasks.some((t) => t.id === id), 'the task is on the board before closing');
    assert.deepStrictEqual(before.closed, []);

    w.tr.closeTask(id);

    const row = w.row('tasks', id);
    assert.ok(row.closed_at && !Number.isNaN(Date.parse(row.closed_at)), 'closed_at is a timestamp');
    assert.strictEqual(row.col, 'todo', 'a closed task keeps col todo');
    const snap = w.tr.snapshot(w.pid);
    assert.ok(!snap.tasks.some((t) => t.id === id), 'the task is not in snapshot().tasks');
    assert.deepStrictEqual(snap.closed, [{ type: 'task', id, key: row.key, title: row.title, closed_at: row.closed_at }]);
    const ev = w.tr.db.all('SELECT actor,text FROM events WHERE task_id=?', id).map((e) => ({ ...e }));
    assert.deepStrictEqual(ev, [{ actor: 'You', text: 'Close' }]);
    console.log('closed item:', JSON.stringify(snap.closed[0]));
  } finally { w.end(); }
});
