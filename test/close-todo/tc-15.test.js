'use strict';
// TC-15: Closed list is newest first
const test = require('node:test');
const assert = require('node:assert');
const { setup, sleep } = require('./helpers');

test('TC-15: snapshot().closed lists the newest close first', async () => {
  const w = await setup();
  try {
    const t = w.task(), r = w.req('Later request');
    w.tr.closeTask(t);
    await sleep(15);
    w.tr.closeRequest(r);
    assert.ok(w.row('requirements', r).closed_at > w.row('tasks', t).closed_at, 'the request closed strictly later');

    const closed = w.tr.snapshot(w.pid).closed;
    assert.strictEqual(closed.length, 2);
    assert.deepStrictEqual([closed[0].type, closed[0].id], ['request', r]);
    assert.deepStrictEqual([closed[1].type, closed[1].id], ['task', t]);
    console.log(JSON.stringify(closed));
  } finally { w.end(); }
});
