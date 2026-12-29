'use strict';
// TC-8: Reject closing a planned request
const test = require('node:test');
const assert = require('node:assert');
const { setup } = require('./helpers');

test('TC-8: a planned request cannot be closed', async () => {
  const w = await setup();
  try {
    const r = w.req('Split already', 'planned');
    w.task({ requirementId: r });
    const before = w.dump();
    assert.throws(() => w.tr.closeRequest(r), { message: 'This request already has tasks' });
    assert.strictEqual(w.row('requirements', r).status, 'planned');
    assert.strictEqual(w.dump(), before, 'no row changed');
    console.log('planned request: rejected, status planned');
  } finally { w.end(); }
});
