'use strict';
// TC-13: Close during a pending validateMermaid
const test = require('node:test');
const assert = require('node:assert');
const { setup, SPEC } = require('./helpers');

const withDiagram = { ...SPEC, workflow: { needed: true, reason: 'Two states', mermaid: 'stateDiagram-v2\n    A --> B' } };

test('TC-13: create_tasks and update_task_spec write nothing after a close', async () => {
  let release, calls = 0;
  const gate = new Promise((r) => { release = r; });
  const w = await setup({ validateMermaid: () => { calls++; return gate.then(() => null); } });
  try {
    const mk = () => {
      const r = w.req('Request in interview');
      const rs = w.row('sessions', w.session('interview', { requirement_id: r }, 'running'));
      const t = w.task();
      const tr = w.row('tasks', t);
      const ts = w.row('sessions', w.session('refine', { requirement_id: tr.requirement_id, task_id: t }, 'running'));
      return { r, rs, t, ts };
    };
    const closed = mk(), control = mk();
    const specs = (t) => w.tr.db.get('SELECT COUNT(*) n FROM task_specs WHERE task_id=?', t).n;

    const create = w.tr.tool_create_tasks(closed.rs, { tasks: [{ title: 'New task', ...withDiagram }] });
    const update = w.tr.tool_update_task_spec(closed.ts, withDiagram, w.row('tasks', closed.t));
    const createOk = w.tr.tool_create_tasks(control.rs, { tasks: [{ title: 'Control task', ...withDiagram }] });
    const updateOk = w.tr.tool_update_task_spec(control.ts, withDiagram, w.row('tasks', control.t));
    await new Promise((r) => setImmediate(r));
    assert.strictEqual(calls, 4, 'all four calls are waiting on validateMermaid');

    w.tr.closeRequest(closed.r);
    w.tr.closeTask(closed.t);
    release();

    await assert.rejects(create, /This request is closed/);
    await assert.rejects(update, /This task is closed/);
    assert.strictEqual(w.tr.db.get('SELECT COUNT(*) n FROM tasks WHERE requirement_id=?', closed.r).n, 0, 'no tasks for the closed request');
    assert.strictEqual(w.row('requirements', closed.r).status, 'closed');
    assert.strictEqual(specs(closed.t), 1, 'no new spec version');
    assert.strictEqual(w.row('tasks', closed.t).spec_version, 1);

    // The same calls go through when nothing was closed.
    assert.match(await createOk, /^Created /);
    assert.match(await updateOk, /^Saved/);
    assert.strictEqual(w.row('requirements', control.r).status, 'planned');
    assert.strictEqual(specs(control.t), 2);
    console.log('closed: both calls rejected; control: both calls saved');
  } finally { w.end(); }
});
