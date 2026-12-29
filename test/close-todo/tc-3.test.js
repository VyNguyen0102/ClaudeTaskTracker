'use strict';
// TC-3: Close stops a running session and cancels all questions, also after restart
const test = require('node:test');
const assert = require('node:assert');
const { spawn } = require('node:child_process');
const { once } = require('node:events');
const { setup, sleep } = require('./helpers');

test('TC-3: closing stops the session, cancels every question and nothing restarts', async () => {
  const w = await setup({ paused: false, start: true });
  let tr2;
  try {
    // need_refine makes the pump start a refine session for any open Todo task without active work.
    const id = w.task({ need_refine: 'Please refine' });
    const t = w.row('tasks', id);
    const sid = w.session('refine', { project_id: w.pid, requirement_id: t.requirement_id, task_id: id }, 'running');
    const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
    const exited = once(child, 'exit');
    w.tr.procs.set(sid, { kill: () => child.kill() });

    const ids = { requirement_id: t.requirement_id, task_id: id, session_id: sid };
    const qs = ['question', 'command', 'override'].map((k) => w.question(k, ids));
    const s = w.row('sessions', sid);
    const caller = w.tr.tool_approve(s, { tool_name: 'Bash', input: { command: 'ls' } }, t, new AbortController().signal);
    const perm = w.tr.db.get("SELECT id FROM questions WHERE kind='permission' AND task_id=?", id).id;
    assert.ok(w.tr.waits.has(perm), 'the permission caller is waiting');

    w.tr.closeTask(id);

    assert.strictEqual(w.row('sessions', sid).status, 'done');
    const [code, signal] = await Promise.race([exited, sleep(5000).then(() => ['timeout'])]);
    assert.notStrictEqual(code, 'timeout', 'the process was killed');
    console.log('process exit:', code, signal);
    const result = JSON.parse(await Promise.race([caller, sleep(2000).then(() => '"pending"')]));
    assert.strictEqual(result.behavior, 'deny', 'the permission caller resolved with deny');
    for (const q of [...qs, perm]) assert.strictEqual(w.row('questions', q).status, 'cancelled', `question ${q} cancelled`);
    assert.strictEqual(w.tr.db.get("SELECT COUNT(*) n FROM questions WHERE task_id=? AND status='open'", id).n, 0);

    await w.tr.pump(); await w.settle(); await sleep(200);
    const plain = (rows) => rows.map((x) => ({ ...x }));
    const sessions = () => plain(w.tr.db.all('SELECT id,status FROM sessions WHERE task_id=?', id));
    assert.deepStrictEqual(sessions(), [{ id: sid, status: 'done' }], 'the pump started nothing for the closed task');

    // Restart on the same data folder. Even a session left 'running' by a crash must not resume.
    w.tr.stop();
    tr2 = w.make();
    tr2.db.update('sessions', sid, { status: 'running' });
    await tr2.start(); await tr2.pump(); while (tr2.pumping) await sleep(20); await sleep(200);
    assert.deepStrictEqual(plain(tr2.db.all('SELECT id,status FROM sessions WHERE task_id=?', id)),[{ id: sid, status: 'done' }], 'no session after restart');
    assert.strictEqual(tr2.procs.size, 0, 'no process was launched');
    const row = tr2.db.get('SELECT col,closed_at FROM tasks WHERE id=?', id);
    assert.strictEqual(row.col, 'todo'); assert.ok(row.closed_at);
    console.log('after restart:', JSON.stringify(tr2.db.all('SELECT id,kind,status FROM sessions')));
  } finally { if (tr2) tr2.stop(); else w.end(); }
});
