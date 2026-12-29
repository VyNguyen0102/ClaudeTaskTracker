'use strict';
// TC-10: get_board hides closed items
const test = require('node:test');
const assert = require('node:assert');
const { setup } = require('./helpers');

test('TC-10: get_board leaves out closed tasks and requests', async () => {
  const w = await setup();
  try {
    const closedTask = w.task(), openTask = w.task();
    const closedReq = w.req('Closed request text');
    w.tr.closeTask(closedTask); w.tr.closeRequest(closedReq);

    const board = w.tr.tool_get_board({ project_id: w.pid });
    const out = JSON.stringify(board);
    assert.deepStrictEqual(board.tasks.map((t) => t.key), [w.row('tasks', openTask).key], 'only the open task');
    assert.ok(!out.includes(w.row('tasks', closedTask).key), 'closed task key absent');
    assert.ok(!out.includes('Closed request text'), 'closed request absent');
    assert.deepStrictEqual(board.requests, []);
    console.log(out);
  } finally { w.end(); }
});
