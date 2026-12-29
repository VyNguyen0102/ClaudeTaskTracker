'use strict';
// TC-9: Reopen a closed request
const test = require('node:test');
const assert = require('node:assert');
const { setup } = require('./helpers');

test('TC-9: reopening a request starts a new interview with the full text', async () => {
  const w = await setup();
  try {
    const text = 'Add a dark mode\nwith a toggle in Settings\nand remember the choice';
    const r = w.req(text, 'error', { error: 'Claude stopped' });
    const old = w.session('interview', { requirement_id: r }, 'error');
    w.tr.closeRequest(r);

    w.tr.reopenRequest(r);

    const row = w.row('requirements', r);
    assert.strictEqual(row.status, 'interviewing');
    assert.strictEqual(row.error, null);
    assert.strictEqual(row.closed_at, null);
    const s = w.tr.db.all("SELECT * FROM sessions WHERE requirement_id=? AND kind='interview' AND id<>?", r, old);
    assert.strictEqual(s.length, 1, 'one new interview session');
    assert.strictEqual(s[0].status, 'queued');
    assert.ok(s[0].prompt.includes(text), 'the prompt has the full request text');
    assert.ok(w.tr.snapshot(w.pid).requirements.some((x) => x.id === r), 'back on the board');
    console.log('new session:', JSON.stringify({ id: s[0].id, kind: s[0].kind, status: s[0].status }));
  } finally { w.end(); }
});
