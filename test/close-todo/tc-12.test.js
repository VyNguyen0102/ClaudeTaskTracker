'use strict';
// TC-12: Wrong-state close and reopen calls
const test = require('node:test');
const assert = require('node:assert');
const { setup } = require('./helpers');

test('TC-12: closing a closed item or reopening an open one is rejected', async () => {
  const w = await setup();
  try {
    const closedTask = w.task(), openTask = w.task();
    const closedReq = w.req('Closed one'), liveReq = w.req('In interview');
    w.session('interview', { requirement_id: liveReq }, 'queued');
    w.tr.closeTask(closedTask); w.tr.closeRequest(closedReq);
    const before = w.dump(), sessions = w.tr.db.get('SELECT COUNT(*) n FROM sessions').n;

    assert.throws(() => w.tr.closeTask(closedTask), { message: 'This task is already closed' });
    assert.throws(() => w.tr.reopenTask(openTask), { message: 'This task is not closed' });
    assert.throws(() => w.tr.closeRequest(closedReq), { message: 'This request is already closed' });
    assert.throws(() => w.tr.reopenRequest(liveReq), { message: 'This request is not closed' });

    assert.strictEqual(w.tr.db.get('SELECT COUNT(*) n FROM sessions').n, sessions, 'session count unchanged');
    assert.strictEqual(w.dump(), before, 'no row changed');
    console.log(`sessions: ${sessions}, rows unchanged`);
  } finally { w.end(); }
});
