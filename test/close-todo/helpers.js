'use strict';
const { world } = require('../helpers');
const crypto = require('node:crypto');

const now = () => new Date().toISOString();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// A spec that passes every Gate 1 check on its own.
const SPEC = {
  description: '## Goal\nA test task.',
  workflow: { needed: false, reason: 'One simple step' },
  criteria: [{ id: 'AC-1', given: 'a', when: 'b', then: 'c' }],
  testCases: [{ id: 'TC-1', title: 'T', criteria: ['AC-1'], precondition: 'p', steps: 's', expected: 'e', command: 'node --test', evidenceType: 'terminal', manualReason: '' }],
};

// A service with one project. Paused by default so the pump launches nothing.
async function setup({ paused = true, start = false, validateMermaid } = {}) {
  const w = world();
  if (validateMermaid) w.tr.validateMermaid = validateMermaid;
  if (start) await w.tr.start();
  w.pid = await w.tr.addProject(w.repo);
  if (paused) w.tr.db.update('projects', w.pid, { paused: 1 });
  const db = () => w.tr.db;
  let n = 1;
  w.req = (content = 'Close test request', status = 'interviewing', extra = {}) => db().insert('requirements', { project_id: w.pid, content, status, created_at: now(), ...extra });
  w.task = ({ col = 'todo', reviewed = true, spec = SPEC, requirementId, ...rest } = {}) => {
    const rid = requirementId || w.req(`Parent ${n}`, 'planned');
    const key = `DEM-${100 + n++}`;
    const id = db().insert('tasks', { key, project_id: w.pid, requirement_id: rid, title: `Task ${key}`, col, review_version: reviewed ? 1 : 0, updated_at: now(), ...rest });
    db().insert('task_specs', { task_id: id, version: 1, spec: JSON.stringify(spec) });
    return id;
  };
  w.session = (kind, ids, status = 'running', prompt = 'p') => db().insert('sessions', { kind, claude_id: crypto.randomUUID(), token: crypto.randomUUID(), project_id: w.pid,
    requirement_id: ids.requirement_id ?? null, task_id: ids.task_id ?? null, status, prompt, created_at: now() });
  w.question = (kind, ids) => db().insert('questions', { project_id: w.pid, requirement_id: ids.requirement_id ?? null, task_id: ids.task_id ?? null, session_id: ids.session_id ?? null,
    kind, content: `A ${kind} question`, options: JSON.stringify(['Yes', 'No']), created_at: now() });
  w.row = (table, id) => db().get(`SELECT * FROM ${table} WHERE id=?`, id);
  // Every row the close and reopen calls could touch.
  w.dump = () => JSON.stringify(['tasks', 'requirements', 'sessions', 'questions', 'task_dependencies', 'task_specs', 'events'].map((t) => db().all(`SELECT * FROM ${t}`)));
  w.settle = async () => { await w.tr.pump(); while (w.tr.pumping) await sleep(20); };
  return w;
}
module.exports = { setup, SPEC, sleep, now };
