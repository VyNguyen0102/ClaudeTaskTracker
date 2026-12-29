'use strict';
// TC-7: Close a request in interview and one in error
const test = require('node:test');
const assert = require('node:assert');
const { setup } = require('./helpers');

test('TC-7: closing requests in interview and in error', async () => {
  const w = await setup();
  try {
    const r1 = w.req('Add a dark mode\nwith a toggle in Settings');
    const sid = w.session('interview', { requirement_id: r1 }, 'running');
    let killed = 0; w.tr.procs.set(sid, { kill: () => { killed++; } });
    const q = w.question('question', { requirement_id: r1, session_id: sid });
    const r2 = w.req('Export the board as CSV', 'error', { error: 'Claude stopped' });

    w.tr.closeRequest(r1);
    w.tr.closeRequest(r2);

    for (const r of [r1, r2]) {
      const row = w.row('requirements', r);
      assert.strictEqual(row.status, 'closed');
      assert.ok(row.closed_at);
    }
    assert.strictEqual(w.row('sessions', sid).status, 'done', 'the interview session is stopped');
    assert.strictEqual(killed, 1, 'its process was killed');
    assert.strictEqual(w.row('questions', q).status, 'cancelled');
    const snap = w.tr.snapshot(w.pid);
    assert.ok(!snap.requirements.some((x) => x.id === r1 || x.id === r2), 'not in requirements');
    const items = snap.closed.filter((x) => x.type === 'request').sort((a, b) => a.id - b.id);
    assert.deepStrictEqual(items, [
      { type: 'request', id: r1, key: null, title: 'Add a dark mode', closed_at: w.row('requirements', r1).closed_at },
      { type: 'request', id: r2, key: null, title: 'Export the board as CSV', closed_at: w.row('requirements', r2).closed_at },
    ]);
    console.log('closed:', JSON.stringify(snap.closed));
  } finally { w.end(); }
});
