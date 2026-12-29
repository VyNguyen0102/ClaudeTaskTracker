'use strict';
// TC-6: Reopen a closed task
const test = require('node:test');
const assert = require('node:assert');
const { setup } = require('./helpers');

test('TC-6: reopening puts the task back in Todo without its old dependents', async () => {
  const w = await setup();
  try {
    const a = w.task(), b = w.task();
    w.tr.db.insert('task_dependencies', { task_id: b, depends_on_id: a });
    w.tr.closeTask(a);

    w.tr.reopenTask(a);

    assert.strictEqual(w.row('tasks', a).closed_at, null);
    const snap = w.tr.snapshot(w.pid);
    const t = snap.tasks.find((x) => x.id === a);
    assert.ok(t, 'A is in snapshot().tasks');
    assert.strictEqual(t.col, 'todo');
    assert.ok(!snap.closed.some((x) => x.type === 'task' && x.id === a), 'A is not in snapshot().closed');
    const ev = w.tr.db.all('SELECT actor,text FROM events WHERE task_id=? ORDER BY id', a).map((e) => ({ ...e }));
    assert.deepStrictEqual(ev, [{ actor: 'You', text: 'Close' }, { actor: 'You', text: 'Reopen' }]);
    assert.strictEqual(w.tr.db.get('SELECT COUNT(*) n FROM task_dependencies WHERE task_id=? AND depends_on_id=?', b, a).n, 0, 'the link is not restored');
    console.log('events:', JSON.stringify(ev));
  } finally { w.end(); }
});
