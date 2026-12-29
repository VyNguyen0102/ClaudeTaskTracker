'use strict';
// TC-4: Gate 1 skips a closed task
const test = require('node:test');
const assert = require('node:assert');
const { passed } = require('../../src/core/gates');
const { setup, sleep } = require('./helpers');

test('TC-4: the pump never moves a closed task to Doing', async () => {
  const w = await setup({ paused: false, start: true });
  try {
    const id = w.task();
    assert.ok(passed(w.tr.gates(w.row('tasks', id))[1]), 'the task passes Gate 1 on its own');

    w.tr.closeTask(id);
    for (let i = 0; i < 3; i++) { await w.settle(); await sleep(100); }

    const row = w.row('tasks', id);
    assert.strictEqual(row.col, 'todo');
    assert.ok(row.closed_at, 'closed_at stays set');
    assert.strictEqual(row.error, null, 'Gate 1 did not try to start it');
    assert.strictEqual(row.branch, null);
    assert.strictEqual(w.tr.db.get('SELECT COUNT(*) n FROM sessions WHERE task_id=?', id).n, 0, 'no session was created');
    assert.ok(!w.tr.db.get("SELECT 1 FROM events WHERE task_id=? AND text LIKE 'Gate 1 passed%'", id));
    console.log('task after pump:', JSON.stringify({ col: row.col, closed_at: row.closed_at }));
  } finally { w.end(); }
});
