'use strict';
// TC-5: Closing removes dependency links
const test = require('node:test');
const assert = require('node:assert');
const { setup } = require('./helpers');

test('TC-5: closing task A removes the (B, A) dependency', async () => {
  const w = await setup();
  try {
    const a = w.task(), b = w.task();
    const keyA = w.row('tasks', a).key;
    w.tr.db.insert('task_dependencies', { task_id: b, depends_on_id: a });
    const g17 = () => w.tr.gates(w.row('tasks', b))[1].find((x) => x.id === 'G1-7');
    assert.deepStrictEqual(g17().problems, [`Waiting for ${keyA}`], 'B waits for A before the close');

    w.tr.closeTask(a);

    assert.strictEqual(w.tr.db.get('SELECT COUNT(*) n FROM task_dependencies WHERE task_id=? AND depends_on_id=?', b, a).n, 0);
    assert.ok(g17().ok, 'G1-7 passes for B');
    assert.ok(!g17().problems.some((p) => p.includes(keyA)));
    console.log('G1-7 for B after close:', JSON.stringify(g17()));
  } finally { w.end(); }
});
