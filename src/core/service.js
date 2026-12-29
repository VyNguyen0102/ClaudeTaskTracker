'use strict';
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { openDb } = require('./db');
const { gate1, gate2, gate3, passed, missing, REGRESSION } = require('./gates');
const { parseCommand, isAllowed } = require('./command');
const { run, killTree, killAll } = require('./exec');
const { startMcp, newToken } = require('./mcp');
const { launch } = require('./claude');
const P = require('./prompts');

const now = () => new Date().toISOString();
const ACTIVE = "('queued','running','waiting')";
const stripAnsi = (s) => s.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*(\x07|\x1b\\)|[\x00-\x08\x0b-\x1f]/g, '');
const slug = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\u0111/gi, 'd').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32).replace(/-$/, '') || 'task';
const isImage = (b) => b.length > 100 && ((b[0] === 0x89 && b[1] === 0x50) || (b[0] === 0xff && b[1] === 0xd8));

class Tracker extends EventEmitter {
  constructor({ dataDir, env = process.env, renderTerminal, validateMermaid = async () => null, claudeBin = 'claude', ghBin = 'gh', testTimeout = 600000, ghRelease = 'https://api.github.com/repos/cli/cli/releases/latest' }) {
    super();
    fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    env = { ...env, PATH: `${env.PATH || '/usr/bin:/bin'}:${path.join(dataDir, 'bin')}` }; // where the app puts the gh it downloads
    Object.assign(this, { ghRelease, dataDir, env, renderTerminal, validateMermaid, claudeBin, ghBin, testTimeout });
    this.db = openDb(path.join(dataDir, 'tracker.db'));
    this.procs = new Map(); this.logs = new Map(); this.waits = new Map(); this.busy = new Set(); this.closed = false;
  }
  async start() {
    this.mcp = await startMcp({
      findSession: (t) => this.db.get("SELECT * FROM sessions WHERE token=? AND status='running'", t),
      call: (s, n, a, sig) => this.callTool(s, n, a, sig),
    });
    // The app just reopened: old permission requests lost their caller; resume sessions that were running.
    this.db.run("UPDATE questions SET status='cancelled' WHERE status='open' AND kind='permission'");
    this.db.run("UPDATE sessions SET status='idle' WHERE kind='chat' AND status='running'");
    for (const s of this.db.all("SELECT * FROM sessions WHERE status IN('running','queued','waiting')")) {
      if (this.isClosed(s)) this.db.update('sessions', s.id, { status: 'done' }); // Closed items never resume
      else if (s.status === 'running') this.db.update('sessions', s.id, { status: 'queued', prompt: s.started ? 'The app was just reopened. Check the state with get_context and continue.' : s.prompt });
    }
    this.pump();
  }
  stop() { this.closed = true; for (const p of this.procs.values()) p.kill(); if (this.loginChild) killTree(this.loginChild); killAll(); if (this.mcp) this.mcp.close(); }
  changed() { this.emit('changed'); }
  log(taskId, actor, text) { this.db.insert('events', { task_id: taskId, actor, text, created_at: now() }); }
  task(id) { const t = this.db.get('SELECT * FROM tasks WHERE id=?', id); if (!t) throw new Error('Task not found'); return t; }
  project(id) { const p = this.db.get('SELECT * FROM projects WHERE id=?', id); if (!p) throw new Error('Project not found'); return { ...p, allowed: JSON.parse(p.allowed_commands) }; }
  spec(t) { return JSON.parse(this.db.get('SELECT spec FROM task_specs WHERE task_id=? AND version=?', t.id, t.spec_version).spec); }
  setTask(id, row) { this.db.update('tasks', id, { ...row, updated_at: now() }); }
  deps(t) { return this.db.all('SELECT t.key,t.col FROM task_dependencies d JOIN tasks t ON t.id=d.depends_on_id WHERE d.task_id=?', t.id); }
  openQ(t) { return this.db.get("SELECT COUNT(*) n FROM questions WHERE task_id=? AND status='open'", t.id).n; }
  request(id) { const r = this.db.get('SELECT * FROM requirements WHERE id=?', id); if (!r) throw new Error('Request not found'); return r; }
  open(t) { if (t.closed_at) throw new Error('This task is closed'); return t; }
  // A session belongs to a closed item: its task, or for interviews its request, is closed.
  isClosed(s) {
    if (s.task_id) return !!(this.db.get('SELECT closed_at FROM tasks WHERE id=?', s.task_id) || {}).closed_at;
    return !!(s.requirement_id && this.db.get("SELECT 1 FROM requirements WHERE id=? AND status='closed'", s.requirement_id));
  }

  // ---------- Project ----------
  async addProject(folder) {
    folder = fs.realpathSync(folder);
    if (!fs.statSync(folder).isDirectory()) throw new Error('Choose a folder');
    if (this.db.get('SELECT 1 FROM projects WHERE folder=?', folder)) throw new Error('This folder is already in the app');
    const name = path.basename(folder);
    const base = (slug(name).replace(/[^a-z]/g, '').slice(0, 3) || 'prj').toUpperCase();
    let prefix = base, n = 2;
    while (this.db.get('SELECT 1 FROM projects WHERE prefix=?', prefix)) prefix = base + n++;
    const has = (f) => fs.existsSync(path.join(folder, f));
    const allowed = [];
    if (has('package.json')) allowed.push('npm test', 'npm run', 'npm install', 'npm ci', 'npx playwright test', 'node --test');
    if (has('Package.swift')) allowed.push('swift test', 'swift build');
    if (has('pyproject.toml') || has('requirements.txt')) allowed.push('pytest', 'python3 -m pytest');
    if (has('go.mod')) allowed.push('go test', 'go build');
    if (has('Cargo.toml')) allowed.push('cargo test', 'cargo build');
    const r = await this.git(folder, ['symbolic-ref', '--short', 'refs/remotes/origin/HEAD']);
    const id = this.db.insert('projects', { name, prefix, folder, allowed_commands: JSON.stringify(allowed), main_branch: r.code === 0 ? r.stdout.trim().replace(/^origin\//, '') : 'main' });
    this.changed(); return id;
  }
  updateProject(id, { main_branch, allowed, regression_command, model, paused }) {
    const row = {};
    if (main_branch !== undefined) { if (!/^[\w][\w./-]*$/.test(main_branch)) throw new Error('Invalid branch name'); row.main_branch = main_branch; }
    if (allowed !== undefined) {
      for (const a of allowed) { const c = parseCommand(a); if (c.error) throw new Error(`"${a}": ${c.error}`); }
      row.allowed_commands = JSON.stringify([...new Set(allowed)]);
    }
    if (regression_command !== undefined) { if (regression_command.trim()) { const c = parseCommand(regression_command); if (c.error) throw new Error(c.error); } row.regression_command = regression_command.trim(); }
    if (model !== undefined) { if (model && !/^[\w][\w.[\]-]*$/.test(model)) throw new Error('Invalid model name'); row.model = model; }
    if (paused !== undefined) row.paused = paused ? 1 : 0;
    if (Object.keys(row).length) this.db.update('projects', id, row);
    this.changed(); this.pump();
  }
  removeProject(id) {
    if (this.db.get(`SELECT 1 FROM sessions WHERE project_id=? AND status='running'`, id)) throw new Error('Pause the project and wait for the running session to end before removing it');
    this.db.run('DELETE FROM projects WHERE id=?', id); fs.rmSync(path.join(this.dataDir, 'attachments', String(id)), { recursive: true, force: true }); this.changed();
  }
  // ---------- Images ----------
  attachDir(projectId) { const d = path.join(this.dataDir, 'attachments', String(projectId)); fs.mkdirSync(d, { recursive: true }); return d; }
  addImage(projectId, name, bytes) {
    this.project(projectId); const b = Buffer.from(bytes);
    const ext = b[0] === 0x89 && b[1] === 0x50 ? 'png' : b[0] === 0xff && b[1] === 0xd8 ? 'jpg' : b.subarray(0, 4).toString() === 'GIF8' ? 'gif' : b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP' ? 'webp' : null;
    if (!ext) throw new Error(`${String(name || 'This file').slice(0, 80)} is not a PNG, JPG, GIF or WebP image`);
    if (b.length > 2e7) throw new Error('Images can be up to 20 MB');
    const file = path.join(this.attachDir(projectId), `${crypto.randomUUID()}.${ext}`); fs.writeFileSync(file, b, { mode: 0o600 });
    return this.db.insert('attachments', { project_id: projectId, name: String(name || `image.${ext}`).slice(0, 120), path: file, created_at: now() });
  }
  removeImage(id) { const a = this.db.get('SELECT * FROM attachments WHERE id=? AND used=0', id); if (a) { fs.rmSync(a.path, { force: true }); this.db.run('DELETE FROM attachments WHERE id=?', id); } }
  attachment(id) {
    const a = this.db.get('SELECT * FROM attachments WHERE id=?', id); if (!a) throw new Error('Image not found');
    const ext = path.extname(a.path).slice(1); return `data:image/${ext === 'jpg' ? 'jpeg' : ext};base64,${fs.readFileSync(a.path).toString('base64')}`;
  }
  useImages(projectId, ids = []) {
    ids = [...new Set((ids || []).map(Number))]; if (ids.length > 10) throw new Error('Send up to 10 images at a time');
    for (const id of ids) if (!this.db.get('SELECT 1 FROM attachments WHERE id=? AND project_id=?', id, projectId)) throw new Error('An image is missing, add it again');
    for (const id of ids) this.db.update('attachments', id, { used: 1 });
    return ids;
  }
  withImages(text, ids) {
    const files = ids.map((id) => this.db.get('SELECT path FROM attachments WHERE id=?', id)).filter(Boolean).map((a) => `- ${a.path}`);
    return files.length ? `${text}\n\nThe user attached ${files.length === 1 ? 'an image' : `${files.length} images`}. Open with the Read tool before you continue:\n${files.join('\n')}`.trim() : text;
  }
  requestText(id) { const r = this.db.get('SELECT content,images FROM requirements WHERE id=?', id); return this.withImages(r.content, JSON.parse(r.images)); }

  // ---------- User actions ----------
  addRequirement(projectId, content, images) {
    content = String(content || '').trim() || (images && images.length ? 'See the attached images.' : '');
    if (!content) throw new Error('Enter a request');
    const p = this.project(projectId);
    const id = this.db.insert('requirements', { project_id: projectId, content, images: JSON.stringify(this.useImages(projectId, images)), created_at: now() });
    this.newSession('interview', { project_id: projectId, requirement_id: id }, P.interview(this.requestText(id), p.allowed));
    this.changed(); this.pump(); return id;
  }
  answer(id, text) {
    const q = this.db.get("SELECT * FROM questions WHERE id=? AND status='open'", id);
    if (!q) throw new Error('This question was already handled');
    text = String(text || '').trim();
    if (!text) throw new Error('Enter an answer');
    const pay = q.payload ? JSON.parse(q.payload) : {};
    this.db.update('questions', id, { status: 'answered', answer: text, delivered: ['permission', 'command', 'override'].includes(q.kind) ? 1 : 0 });
    if (q.task_id) this.log(q.task_id, 'You', `Answer: ${text}`);
    if (q.kind === 'permission') {
      const w = this.waits.get(id); this.waits.delete(id);
      if (text === 'Always allow' && pay.always) this.allow(q.project_id, pay.always);
      if (w) w(text === 'Allow' || text === 'Always allow');
    } else if (q.kind === 'command') {
      if (text === 'Allow') {
        this.allow(q.project_id, pay.command);
        for (const o of this.db.all("SELECT * FROM questions WHERE project_id=? AND kind='command' AND status='open'", q.project_id))
          if (isAllowed(JSON.parse(o.payload).command, this.project(q.project_id).allowed)) this.db.update('questions', o.id, { status: 'answered', answer: 'Allow', delivered: 1 });
      } else this.setTask(q.task_id, { need_refine: `The user did not allow the command "${pay.command}". ${text === 'Deny' ? '' : text}` });
    } else if (q.kind === 'override') {
      const t = this.task(q.task_id);
      if (text === 'Accept and continue') this.setTask(t.id, { review_version: t.spec_version, need_refine: null });
      else this.setTask(t.id, { need_refine: `${pay.reason}\nUser guidance: ${text}`, review_rounds: 0 });
    }
    this.changed(); this.pump();
  }
  answerSuggested(projectId) {
    for (const q of this.db.all("SELECT id,recommended FROM questions WHERE project_id=? AND status='open' AND kind IN('question','override') AND recommended IS NOT NULL ORDER BY id", projectId)) this.answer(q.id, q.recommended);
  }
  changeTask(id, text, images) {
    const t = this.open(this.task(id)); text = String(text || '').trim();
    if (!text) throw new Error('Describe the change');
    if (t.col === 'done') throw new Error('This task is Done. Create a new request instead.');
    if (this.busy.has(id)) throw new Error('The task is being processed, try again shortly');
    if (t.col === 'finished') return this.reject(id, 'change', text, images);
    const full = this.withImages(text, this.useImages(t.project_id, images));
    if (t.col === 'doing') {
      for (const s of this.db.all(`SELECT id FROM sessions WHERE task_id=? AND status IN ${ACTIVE}`, id)) { this.db.update('sessions', s.id, { status: 'error' }); const p = this.procs.get(s.id); if (p) p.kill(); }
      this.cancelPermissions(id); this.setTask(id, { error: null }); this.toTodo(t, full, 'You', text);
    } else {
      this.setTask(id, { need_refine: [t.need_refine, `The user asked for this change:\n${full}`].filter(Boolean).join('\n\n'), review_rounds: 0, error: null });
      // The change replaces open questions about the old spec.
      this.db.run("UPDATE questions SET status='cancelled' WHERE task_id=? AND status='open'", id);
      for (const s of this.db.all("SELECT id FROM sessions WHERE task_id=? AND status='waiting'", id)) this.db.update('sessions', s.id, { status: 'done' });
      this.log(id, 'You', `Asked for a change: ${text}`);
    }
    this.changed(); this.pump();
  }

  // ---------- Chat ----------
  chat(projectId) {
    const s = this.db.get("SELECT * FROM sessions WHERE project_id=? AND kind='chat' AND status<>'done' ORDER BY id DESC LIMIT 1", projectId);
    return { running: !!(s && this.procs.has(s.id)), messages: this.db.all('SELECT * FROM (SELECT id,role,text,images,created_at FROM chat_messages WHERE project_id=? ORDER BY id DESC LIMIT 300) ORDER BY id', projectId).map((m) => ({ ...m, images: JSON.parse(m.images) })) };
  }
  say(projectId, role, text, delivered = 1, images = []) { this.db.insert('chat_messages', { project_id: projectId, role, text, images: JSON.stringify(images), delivered, created_at: now() }); this.changed(); }
  sendChat(projectId, text, images) {
    text = String(text || '').trim(); if (!text && !(images && images.length)) throw new Error('Type a message');
    this.project(projectId); this.say(projectId, 'user', text, 0, this.useImages(projectId, images)); this.runChat(projectId);
  }
  runChat(projectId) {
    let s = this.db.get("SELECT * FROM sessions WHERE project_id=? AND kind='chat' AND status<>'done' ORDER BY id DESC LIMIT 1", projectId);
    if (s && this.procs.has(s.id)) return; // sent when the current reply ends
    const msgs = this.db.all("SELECT * FROM chat_messages WHERE project_id=? AND role='user' AND delivered=0 ORDER BY id", projectId);
    if (!msgs.length) return;
    if (!s) s = this.db.get('SELECT * FROM sessions WHERE id=?', this.newSession('chat', { project_id: projectId }, ''));
    for (const m of msgs) this.db.update('chat_messages', m.id, { delivered: 1 });
    this.launch({ ...s, prompt: msgs.map((m) => this.withImages(m.text, JSON.parse(m.images))).join('\n\n') }, this.project(projectId));
  }
  stopChat(projectId) { const s = this.db.get("SELECT id FROM sessions WHERE project_id=? AND kind='chat' AND status='running'", projectId); const p = s && this.procs.get(s.id); if (p) { this.db.update('sessions', s.id, { status: 'idle' }); p.kill(); this.say(projectId, 'info', 'Stopped'); } }
  clearChat(projectId) { this.stopChat(projectId); this.db.run("UPDATE sessions SET status='done' WHERE project_id=? AND kind='chat'", projectId); this.db.run('DELETE FROM chat_messages WHERE project_id=?', projectId); this.changed(); }
  byKey(s, key) { const t = this.db.get('SELECT * FROM tasks WHERE project_id=? AND key=?', s.project_id, String(key).trim().toUpperCase()); if (!t) throw new Error(`No task ${key} in this project`); return t; }
  tool_get_board(s) { const b = this.snapshot(s.project_id); return { requests: b.requirements.map((q) => ({ content: q.content, status: q.status, error: q.error })), openQuestions: b.questions.filter((q) => q.project_id === s.project_id).map((q) => ({ task: q.task_key, question: q.content })), tasks: b.tasks.map((t) => ({ key: t.key, title: t.title, column: t.col, status: t.label.text, missing: t.missing, pr: t.pr && t.pr.url })) }; }
  tool_new_request(s, a) { this.addRequirement(s.project_id, a.content); return 'Added. The interview started; questions will appear in the app under "Needs you".'; }
  tool_change_task(s, a) { this.changeTask(this.byKey(s, a.key).id, a.instruction); return 'The task is being revised.'; }
  tool_hold_task(s, a) { const t = this.open(this.byKey(s, a.key)); if (t.col !== 'todo') throw new Error('Only Todo tasks can be held'); this.hold(t.id, a.hold); return a.hold ? 'On hold.' : 'Released.'; }
  tool_retry_task(s, a) { const t = this.open(this.byKey(s, a.key)); if (!t.error) throw new Error('This task has no error'); this.retry({ taskId: t.id }); return 'Retrying.'; }

  allow(projectId, cmd) {
    const p = this.project(projectId);
    if (!isAllowed(cmd, p.allowed)) this.db.update('projects', projectId, { allowed_commands: JSON.stringify([...p.allowed, cmd]) });
  }
  hold(id, on) { this.open(this.task(id)); this.setTask(id, { on_hold: on ? 1 : 0 }); this.log(id, 'You', on ? 'Hold' : 'Release hold'); this.changed(); this.pump(); }
  stopTask(id) {
    this.setTask(id, { error: 'You stopped this task' });
    for (const s of this.db.all(`SELECT * FROM sessions WHERE task_id=? AND status IN ${ACTIVE}`, id)) {
      this.db.update('sessions', s.id, { status: 'error', prompt: s.started ? 'The user stopped and then restarted this. Check the state with get_context and continue.' : s.prompt });
      const p = this.procs.get(s.id); if (p) p.kill();
    }
    this.cancelPermissions(id); this.log(id, 'You', 'Stop'); this.changed();
  }
  // ---------- Close and reopen ----------
  // Stops the item's sessions and cancels its open questions. `col` picks the task's or the interview's rows.
  shutDown(id, col) {
    const sessions = col === 'task_id' ? `SELECT id FROM sessions WHERE task_id=? AND status IN ${ACTIVE}` : `SELECT id FROM sessions WHERE requirement_id=? AND task_id IS NULL AND kind<>'chat' AND status IN ${ACTIVE}`;
    for (const s of this.db.all(sessions, id)) { this.db.update('sessions', s.id, { status: 'done' }); const p = this.procs.get(s.id); if (p) p.kill(); }
    this.cancelPermissions(id, col);
    this.db.run(`UPDATE questions SET status='cancelled' WHERE ${col}=? AND status='open'`, id);
  }
  closeTask(id) {
    const t = this.task(id);
    if (t.closed_at) throw new Error('This task is already closed');
    if (t.col !== 'todo') throw new Error('Only Todo tasks can be closed');
    if (this.busy.has(id)) throw new Error('The task is being processed, try again shortly');
    this.db.tx(() => {
      this.shutDown(id, 'task_id');
      this.db.run('DELETE FROM task_dependencies WHERE depends_on_id=?', id);
      this.setTask(id, { closed_at: now() });
      this.log(id, 'You', 'Close');
    });
    this.changed(); this.pump();
  }
  reopenTask(id) {
    const t = this.task(id);
    if (!t.closed_at) throw new Error('This task is not closed');
    if (this.busy.has(id)) throw new Error('The task is being processed, try again shortly');
    this.setTask(id, { closed_at: null }); this.log(id, 'You', 'Reopen');
    this.changed(); this.pump();
  }
  closeRequest(id) {
    const r = this.request(id);
    if (r.status === 'closed') throw new Error('This request is already closed');
    if (r.status === 'planned' || this.db.get('SELECT 1 FROM tasks WHERE requirement_id=?', id)) throw new Error('This request already has tasks');
    this.db.tx(() => {
      this.shutDown(id, 'requirement_id');
      this.db.update('requirements', id, { status: 'closed', closed_at: now() });
    });
    this.changed(); this.pump();
  }
  reopenRequest(id) {
    const r = this.request(id);
    if (r.status !== 'closed') throw new Error('This request is not closed');
    this.db.tx(() => {
      this.db.update('requirements', id, { status: 'interviewing', error: null, closed_at: null });
      this.newSession('interview', { project_id: r.project_id, requirement_id: id }, P.interview(this.requestText(id), this.project(r.project_id).allowed));
    });
    this.changed(); this.pump();
  }
  cancelPermissions(id, col = 'task_id') {
    for (const q of this.db.all(`SELECT id FROM questions WHERE ${col}=? AND kind='permission' AND status='open'`, id)) {
      this.db.update('questions', q.id, { status: 'cancelled' });
      const w = this.waits.get(q.id); this.waits.delete(q.id); if (w) w(false);
    }
  }
  retry({ taskId, requirementId }) {
    if (taskId) this.open(this.task(taskId));
    else if (this.request(requirementId).status === 'closed') throw new Error('This request is closed');
    const s = taskId ? this.db.get('SELECT * FROM sessions WHERE task_id=? ORDER BY id DESC LIMIT 1', taskId)
      : this.db.get("SELECT * FROM sessions WHERE requirement_id=? AND kind='interview' ORDER BY id DESC LIMIT 1", requirementId);
    if (s && this.procs.has(s.id)) throw new Error('The previous session is still stopping, try again in a few seconds');
    if (taskId) { this.setTask(taskId, { error: null, fail_count: 0 }); this.log(taskId, 'You', 'Retry'); }
    else this.db.update('requirements', requirementId, { status: 'interviewing', error: null });
    // The interview failed before asking anything: open a new session with the full request.
    if (s && s.status === 'error' && requirementId && !this.db.get('SELECT 1 FROM questions WHERE session_id=?', s.id)) {
      const q = this.db.get('SELECT * FROM requirements WHERE id=?', requirementId);
      this.db.update('sessions', s.id, { status: 'done' });
      this.newSession('interview', { project_id: q.project_id, requirement_id: q.id }, P.interview(this.requestText(q.id), this.project(q.project_id).allowed));
    } else if (s && s.status === 'error') this.db.update('sessions', s.id, { status: 'queued', nudges: 0, error: null });
    this.changed(); this.pump();
  }
  confirmRun(runId, on) { this.db.run("UPDATE test_runs SET confirmed=? WHERE id=? AND source='claude'", on ? 1 : 0, runId); this.changed(); }
  async accept(id) {
    return this.exclusive(id, async () => {
      let t = this.task(id); const p = this.project(t.project_id);
      if (t.col !== 'finished') throw new Error('The task is not in Finished');
      await this.refreshPr(t); t = this.task(id);
      const pr = JSON.parse(t.pr || 'null');
      if (!(pr && pr.state === 'MERGED' && pr.headRefOid === t.head_sha)) {
        // The main branch moved on after testing: Claude resolves it and brings the task back.
        if (pr && pr.state === 'OPEN' && pr.mergeable === 'CONFLICTING') {
          this.setTask(id, { col: 'doing', fail_count: 0, merge_error: null }); this.log(id, 'App', 'The PR conflicts with the main branch, sent back to Claude');
          this.resumeExecute(t, `The PR conflicts with ${p.main_branch}. Run git fetch origin, git merge origin/${p.main_branch}, resolve the conflicts keeping both sides' behaviour, commit, open_pr, run_test_cases, then request_finish.`);
          this.changed(); this.pump(); return { conflict: true };
        }
        const g = this.gates(t)[3];
        if (!passed(g)) throw new Error(missing(g).join('\n'));
        const r = await this.gh(t, ['pr', 'merge', String(pr.number), '--squash', '--match-head-commit', t.head_sha]);
        await this.refreshPr(t);
        const after = JSON.parse(this.task(id).pr || 'null');
        if (!after || after.state !== 'MERGED') {
          const why = r.out.trim().slice(0, 600) || 'GitHub has not reported the merge yet';
          this.setTask(id, { merge_error: why }); this.log(id, 'App', `Merge failed: ${why}`); this.changed();
          throw new Error(`Merge did not go through: ${why}`);
        }
      }
      this.setTask(id, { col: 'done', merge_error: null }); this.log(id, 'You', 'Accepted, PR merged');
      this.changed(); this.pump();
      // Clean-up: errors here do not affect the merge.
      await this.git(p.folder, ['worktree', 'remove', '--force', t.worktree]);
      await this.git(p.folder, ['branch', '-D', t.branch]);
      await this.git(p.folder, ['push', 'origin', '--delete', t.branch], 60000);
    });
  }
  reject(id, kind, reason, images) {
    const t = this.task(id);
    if (t.col !== 'finished') throw new Error('The task is not in Finished');
    if (this.busy.has(id)) throw new Error('The task is being processed');
    reason = String(reason || '').trim(); if (!reason) throw new Error('Enter a reason');
    const full = this.withImages(reason, this.useImages(t.project_id, images));
    if (kind === 'change') this.toTodo(t, full, 'You', reason);
    else {
      this.setTask(id, { col: 'doing', fail_count: 0, merge_error: null });
      this.log(id, 'You', `Not accepted: ${reason}`);
      this.resumeExecute(t, `The user did not accept the work because it does not meet the requirement:\n${full}\n\nFix the code and related tests, commit, open_pr, run_test_cases, then request_finish.`);
    }
    this.changed(); this.pump();
  }
  async exclusive(id, fn) {
    if (this.busy.has(id)) throw new Error('The task is being processed, try again shortly');
    this.busy.add(id); this.changed(); try { return await fn(); } finally { this.busy.delete(id); this.changed(); }
  }

  // ---------- Claude sessions ----------
  newSession(kind, ids, prompt) {
    const t = ids.task_id && this.task(ids.task_id);
    return this.db.insert('sessions', { kind, claude_id: crypto.randomUUID(), token: newToken(), project_id: ids.project_id, requirement_id: ids.requirement_id ?? null,
      task_id: ids.task_id ?? null, status: 'queued', prompt, start_version: t ? t.spec_version : 0, created_at: now() });
  }
  resumeExecute(t, prompt) {
    const s = this.db.get("SELECT * FROM sessions WHERE task_id=? AND kind='execute' ORDER BY id DESC LIMIT 1", t.id);
    if (s) this.db.update('sessions', s.id, { status: 'queued', prompt, nudges: 0, error: null });
    else this.newSession('execute', { project_id: t.project_id, requirement_id: t.requirement_id, task_id: t.id }, prompt);
  }
  toTodo(t, reason, actor, short = reason) {
    this.setTask(t.id, { col: 'todo', need_refine: reason, review_rounds: 0, review_version: 0, summary: null, merge_error: null, fail_count: 0 });
    this.log(t.id, actor, `Back to Todo: ${short}`);
  }
  async pump() {
    if (this.closed) return;
    if (this.pumping) { this.again = true; return; }
    this.pumping = true;
    try { do { this.again = false; await this.step(); } while (this.again && !this.closed); }
    catch (e) { this.emit('problem', e); }
    finally { this.pumping = false; }
  }
  async step() {
    const running = (pid, exec) => this.db.get(`SELECT COUNT(*) n FROM sessions WHERE project_id=? AND status='running' AND kind${exec ? '=' : '<>'}'execute'`, pid).n;
    for (const { id: pid } of this.db.all('SELECT id FROM projects WHERE paused=0')) {
      const p = this.project(pid);
      for (const s of this.db.all("SELECT * FROM sessions WHERE project_id=? AND status='waiting'", pid)) this.deliver(s);
      for (const s of this.db.all("SELECT * FROM sessions WHERE project_id=? AND status='queued' ORDER BY id", pid)) {
        const exec = s.kind === 'execute';
        if (this.procs.has(s.id) || running(pid, exec) >= (exec ? 1 : 2) || this.isClosed(s)) continue;
        if (s.task_id && !exec && this.task(s.task_id).on_hold) continue;
        this.launch(s, p);
      }
      for (const row of this.db.all("SELECT id FROM tasks WHERE project_id=? AND col='todo' AND closed_at IS NULL AND error IS NULL AND on_hold=0 ORDER BY id", pid)) {
        const t = this.task(row.id), ids = { project_id: pid, requirement_id: t.requirement_id, task_id: t.id };
        if (this.db.get(`SELECT 1 FROM sessions WHERE task_id=? AND status IN ${ACTIVE}`, t.id) || this.openQ(t)) continue;
        if (t.need_refine) {
          const qs = this.takeAnswers('task_id=? AND session_id IS NULL', t.id);
          this.newSession('refine', ids, P.refine(t, this.spec(t), t.need_refine, qs, p.allowed, this.requestText(t.requirement_id)));
          this.setTask(t.id, { need_refine: null }); this.again = true; continue;
        }
        const g = this.gates(t)[1], failed = g.filter((x) => !x.ok).map((x) => x.id);
        if (failed.some((x) => ['G1-2', 'G1-3', 'G1-4', 'G1-5'].includes(x))) {
          if (!this.askCommands(t)) this.setTask(t.id, { need_refine: missing(g).join('\n') });
          this.again = true; continue;
        }
        if (failed.includes('G1-6')) {
          const req = this.requestText(t.requirement_id);
          const others = this.db.all('SELECT * FROM tasks WHERE requirement_id=? AND id<>?', t.requirement_id, t.id).map((o) => `- ${o.key} ${o.title}: ${this.spec(o).description}`).join('\n');
          this.newSession('review', ids, P.review(t, this.spec(t), req, others, t.review_rounds ? this.db.all("SELECT text FROM events WHERE task_id=? AND actor='Review' ORDER BY id DESC LIMIT ?", t.id, Math.min(t.review_rounds, 2)).map((e) => e.text).join('\n') : '')); this.again = true; continue;
        }
        if (!failed.length && !this.db.get("SELECT 1 FROM sessions WHERE project_id=? AND kind='execute' AND status IN('running','queued')", pid)) { await this.begin(t, p); this.again = true; }
      }
    }
    this.changed();
  }
  askCommands(t) {
    let asked = false; const p = this.project(t.project_id);
    for (const c of new Set(this.spec(t).testCases.filter((x) => !x.manualReason && !parseCommand(x.command).error).map((x) => x.command.trim())))
      if (!isAllowed(c, p.allowed)) {
        asked = true;
        this.ask({ project_id: p.id, requirement_id: t.requirement_id, task_id: t.id, kind: 'command', content: `Allow the app to run this test command in project ${p.name}?`, options: ['Allow', 'Deny'], payload: { command: c } });
      }
    return asked;
  }
  ask({ options = [], recommended, reason, payload, ...q }) {
    options = options.slice(0, 4); if (!options.includes(recommended)) recommended = null;
    const id = this.db.insert('questions', { ...q, options: JSON.stringify(options), recommended: recommended ?? null, reason: recommended && reason ? String(reason) : null, payload: payload ? JSON.stringify(payload) : null, created_at: now() });
    if (q.task_id) this.log(q.task_id, 'Claude', `Asked: ${q.content}`);
    this.emit('notify', { title: 'Claude needs your answer', body: q.content }); this.changed(); return id;
  }
  takeAnswers(where, id) {
    const qs = this.db.all(`SELECT * FROM questions WHERE ${where} AND status='answered' AND delivered=0 ORDER BY id`, id);
    for (const q of qs) this.db.update('questions', q.id, { delivered: 1 });
    return qs;
  }
  async begin(t, p) {
    try {
      const branch = t.branch || `task/${t.key.toLowerCase()}-${slug(t.title)}`;
      const worktree = t.worktree || path.join(this.dataDir, 'worktrees', String(p.id), t.key);
      if (!(await this.isRepo(p.folder)) || (await this.git(p.folder, ['remote', 'get-url', 'origin'])).code) throw new Error('This project is not connected to GitHub yet. Follow the banner on the board and the app will continue on its own.');
      const f = await this.git(p.folder, ['fetch', 'origin', p.main_branch], 120000);
      if (f.code) throw new Error(`Could not fetch branch ${p.main_branch} from GitHub: ${f.out.trim()}`);
      if (!fs.existsSync(path.join(worktree, '.git'))) {
        fs.mkdirSync(path.dirname(worktree), { recursive: true });
        await this.git(p.folder, ['worktree', 'prune']);
        const exists = (await this.git(p.folder, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`])).code === 0;
        const w = await this.git(p.folder, exists ? ['worktree', 'add', worktree, branch] : ['worktree', 'add', '--no-track', '-b', branch, worktree, `origin/${p.main_branch}`]);
        if (w.code) throw new Error(`Could not create the working folder: ${w.out.trim()}`);
      }
      // While git was running, the user may have held or stopped the task.
      const cur = this.task(t.id);
      if (cur.on_hold || cur.error || cur.closed_at || cur.col !== 'todo' || cur.spec_version !== t.spec_version) return;
      fs.mkdirSync(this.inbox(t), { recursive: true });
      this.db.run('UPDATE task_specs SET locked_at=? WHERE task_id=? AND version=?', now(), t.id, t.spec_version);
      this.setTask(t.id, { col: 'doing', branch, worktree, fail_count: 0 });
      this.log(t.id, 'App', `Gate 1 passed, locked spec v${t.spec_version} and started`);
      const old = this.db.get("SELECT 1 FROM sessions WHERE task_id=? AND kind='execute'", t.id);
      this.resumeExecute(t, old ? P.revised(t, this.spec(t)) : P.execute(t, this.spec(t), branch, p.main_branch, this.inbox(t), p.allowed, this.requestText(t.requirement_id)));
    } catch (e) { this.setTask(t.id, { error: e.message }); this.log(t.id, 'App', e.message); }
  }
  inbox(t) { return path.join(this.dataDir, 'inbox', t.key); }
  launch(s, p) {
    if (!s.started) { s.claude_id = crypto.randomUUID(); this.db.update('sessions', s.id, { claude_id: s.claude_id }); } // An id that was already used cannot be opened as new
    this.db.update('sessions', s.id, { status: 'running', submitted: 0, start_version: s.task_id ? this.task(s.task_id).spec_version : 0 });
    const t = s.task_id && this.task(s.task_id);
    const line = (x, type) => { if (s.kind === 'chat') return this.say(s.project_id, type === 'text' ? 'assistant' : 'tool', x); x = x.slice(0, 600); const l = this.logs.get(s.id) || []; l.push(x); if (l.length > 200) l.shift(); this.logs.set(s.id, l); this.emit('activity', { taskId: s.task_id, line: x }); };
    let h;
    try {
      h = launch({ bin: this.claudeBin, session: s, prompt: s.prompt, env: this.env, port: this.mcp.port, dir: path.join(this.dataDir, 'sessions'), model: p.model, allowed: p.allowed,
        cwd: s.kind === 'execute' ? t.worktree : p.folder, addDirs: [this.attachDir(p.id), ...(s.kind === 'execute' ? [this.inbox(t)] : [])],
        onStarted: (cid) => { if (!this.closed) this.db.update('sessions', s.id, { started: 1, claude_id: cid || s.claude_id }); },
        onLine: line, onExit: (err, moved) => { this.procs.delete(s.id); if (!this.closed) this.onExit(s.id, err, moved); } });
    } catch (e) { return this.fail(this.db.get('SELECT * FROM sessions WHERE id=?', s.id), e.message); }
    this.procs.set(s.id, h); this.changed();
  }
  fail(s, msg, moved) {
    if (/authenticat|OAuth|not logged in|\/login/i.test(msg)) msg = `Claude Code is not signed in or its sign-in expired.`;
    this.db.update('sessions', s.id, { status: 'error', error: msg, prompt: moved ? 'The previous run was interrupted. Check the state with get_context and continue.' : s.prompt });
    if (s.task_id) { this.setTask(s.task_id, { error: msg }); this.log(s.task_id, 'App', `Error: ${msg}`); }
    else this.db.update('requirements', s.requirement_id, { status: 'error', error: msg });
    this.emit('notify', { title: 'A task hit an error', body: msg }); this.changed(); this.pump();
  }
  onExit(id, err, moved) {
    const s = this.db.get('SELECT * FROM sessions WHERE id=?', id);
    if (!s) return;
    this.cancelPermissions(s.id, 'session_id');
    if (s.kind === 'chat') {
      if (s.status === 'running') { this.db.update('sessions', id, { status: 'idle' }); if (err) this.say(s.project_id, 'error', /authenticat|OAuth|not logged in|\/login/i.test(err) ? 'Claude Code is not signed in or its sign-in expired.' : err); }
      this.changed(); return this.runChat(s.project_id);
    }
    if (s.status !== 'running') { this.changed(); return this.pump(); } // stopped or already queued again
    const t = s.task_id && this.task(s.task_id);
    const finished = s.kind === 'interview' ? !!this.db.get('SELECT 1 FROM tasks WHERE requirement_id=?', s.requirement_id)
      : s.kind === 'refine' ? t.spec_version > s.start_version : s.kind === 'review' ? !!s.submitted : t.col !== 'doing';
    const set = (row) => { this.db.update('sessions', id, row); this.changed(); this.pump(); };
    if (finished) return set({ status: 'done' });
    if (err) return this.fail(s, err, moved);
    if (this.db.get("SELECT 1 FROM questions WHERE session_id=? AND status='open'", id)) return set({ status: 'waiting' });
    if (this.deliver(s)) return this.pump();
    if (s.nudges >= 2) return this.fail(s, 'Claude stopped several times without finishing. Check the log, then retry.');
    const todo = { interview: 'You have not called ask_user or create_tasks.', refine: 'You have not called ask_user or update_task_spec.', review: 'You have not called submit_review.',
      execute: t && `The task is not finished. Still missing:\n${missing(this.gates(t)[2]).join('\n')}\nContinue, or call ask_user if you are blocked.` }[s.kind];
    set({ status: 'queued', prompt: todo, nudges: s.nudges + 1 });
  }
  // Deliver answers to the session that asked, once none of its questions is open.
  deliver(s) {
    if (this.db.get("SELECT 1 FROM questions WHERE session_id=? AND status='open'", s.id)) return false;
    const qs = this.takeAnswers("kind='question' AND session_id=?", s.id);
    if (!qs.length) return false;
    this.db.update('sessions', s.id, { status: 'queued', nudges: 0, prompt: `The user answered:\n\n${P.answers(qs)}\n\nIf an answer changes the locked requirement, call return_to_todo. Otherwise continue.` });
    this.changed(); return true;
  }

  // ---------- Tool MCP ----------
  async callTool(s, name, a, signal) {
    s = this.db.get('SELECT * FROM sessions WHERE id=?', s.id);
    const t = s.task_id && this.task(s.task_id);
    if (s.kind === 'execute' && t.col !== 'doing') throw new Error('The task is no longer in Doing. End your turn.');
    const r = await this['tool_' + name](s, a, t, signal);
    this.changed(); return r;
  }
  tool_get_context(s, a, t) {
    const answered = this.db.all("SELECT content,answer FROM questions WHERE requirement_id=? AND kind='question' AND status='answered'", s.requirement_id);
    const out = { requirement: this.requestText(s.requirement_id), answered,
      allowedCommands: this.project(s.project_id).allowed,
      tasks: this.db.all('SELECT key,title,col FROM tasks WHERE requirement_id=?', s.requirement_id) };
    if (t) Object.assign(out, { task: { key: t.key, title: t.title, column: t.col, specVersion: t.spec_version, spec: this.spec(t) }, missing: missing(this.gates(t)[t.col === 'todo' ? 1 : 2]),
      testRuns: this.runs(t).map((r) => ({ testCase: r.tc_id, passed: !!r.passed, actual: r.actual })) });
    return out;
  }
  tool_ask_user(s, a) {
    if (!String(a.question).trim()) throw new Error('The question is empty');
    const opts = (a.options || []).map(String);
    if (opts.length < 2 || opts.length > 4) throw new Error('Give 2 to 4 options');
    if (!opts.includes(String(a.recommended))) throw new Error('recommended must be copied exactly from options');
    this.ask({ project_id: s.project_id, requirement_id: s.requirement_id, task_id: s.task_id, session_id: s.id, kind: 'question', content: String(a.question), options: opts, recommended: String(a.recommended), reason: a.reason });
    return 'Question sent. When you have asked everything, end your turn; the app calls you back with the answers.';
  }
  async cleanSpec(a, projectId) {
    const s = (x) => (x == null ? '' : String(x).trim());
    const spec = {
      description: s(a.description),
      workflow: { needed: a.workflow && a.workflow.needed, reason: s(a.workflow && a.workflow.reason), mermaid: s(a.workflow && a.workflow.mermaid) },
      criteria: (a.criteria || []).map((c) => ({ id: s(c.id), given: s(c.given), when: s(c.when), then: s(c.then) })),
      testCases: (a.testCases || []).map((c) => ({ id: s(c.id), title: s(c.title), criteria: (c.criteria || []).map(s), precondition: s(c.precondition), steps: s(c.steps), expected: s(c.expected), command: s(c.command), evidenceType: s(c.evidenceType), manualReason: s(c.manualReason) })),
    };
    if (spec.workflow.needed && spec.workflow.mermaid) { const e = await this.validateMermaid(spec.workflow.mermaid); if (e) spec.workflow.error = e; }
    for (const c of spec.testCases) if (!/^[\w.-]{1,40}$/.test(c.id)) throw new Error(`Invalid test case id: "${c.id}"`);
    // A command that is not allowed yet is not a spec error; the user is asked separately.
    const allowAll = spec.testCases.map((c) => c.command).filter((c) => !parseCommand(c).error);
    const bad = missing(gate1({ spec, openQuestions: 0, deps: [], reviewed: true, onHold: false, allowed: allowAll }));
    if (!spec.description) bad.unshift('Missing description');
    return { spec, bad };
  }
  async tool_create_tasks(s, a) {
    if (!Array.isArray(a.tasks) || !a.tasks.length) throw new Error('The task list is empty');
    if (this.db.get("SELECT 1 FROM questions WHERE session_id=? AND status='open'", s.id)) throw new Error('Some questions are unanswered. End your turn and wait.');
    const specs = [], bad = [];
    for (const [i, x] of a.tasks.entries()) {
      const c = await this.cleanSpec(x, s.project_id); specs.push(c.spec);
      if (!x.title || !String(x.title).trim()) c.bad.push('Missing title');
      for (const d of x.dependsOn || []) if (!Number.isInteger(d) || d < 0 || d >= i) c.bad.push(`dependsOn ${d} must point to an earlier task in the list`);
      bad.push(...c.bad.map((b) => `Task ${i}: ${b}`));
    }
    if (bad.length) throw new Error(`No task was created. Fix these and call again:\n${bad.join('\n')}`);
    const made = this.db.tx(() => {
      // The user may have closed the request while the diagrams were being checked.
      if (this.request(s.requirement_id).status === 'closed') throw new Error('This request is closed. End your turn.');
      if (this.db.get('SELECT 1 FROM tasks WHERE requirement_id=?', s.requirement_id)) throw new Error('This request was already split into tasks');
      const p = this.project(s.project_id); let no = p.next_no; const ids = [];
      a.tasks.forEach((x, i) => {
        const key = `${p.prefix}-${no++}`;
        const id = this.db.insert('tasks', { key, project_id: p.id, requirement_id: s.requirement_id, title: String(x.title).trim(), updated_at: now() });
        ids.push({ id, key });
        this.db.insert('task_specs', { task_id: id, version: 1, spec: JSON.stringify(specs[i]) });
        for (const d of new Set(x.dependsOn || [])) this.db.insert('task_dependencies', { task_id: id, depends_on_id: ids[d].id });
        this.log(id, 'Claude', 'Created the task');
      });
      this.db.update('projects', p.id, { next_no: no });
      this.db.update('requirements', s.requirement_id, { status: 'planned' });
      return ids;
    });
    this.pump();
    return `Created ${made.map((x) => x.key).join(', ')}. End your turn.`;
  }
  async tool_update_task_spec(s, a, t) {
    if (t.col !== 'todo') throw new Error('The spec is locked');
    if (this.openQ(t)) throw new Error('Some questions are unanswered. End your turn and wait.');
    const { spec, bad } = await this.cleanSpec(a, s.project_id);
    if (bad.length) throw new Error(`Not saved. Fix these and call again:\n${bad.join('\n')}`);
    this.db.tx(() => {
      const cur = this.task(t.id);
      if (cur.closed_at) throw new Error('This task is closed. End your turn.');
      if (cur.col !== 'todo') throw new Error('The spec is locked');
      const v = cur.spec_version + 1;
      this.db.insert('task_specs', { task_id: t.id, version: v, spec: JSON.stringify(spec) });
      this.setTask(t.id, { spec_version: v, ...(a.title && String(a.title).trim() ? { title: String(a.title).trim() } : {}) });
      this.log(t.id, 'Claude', `Updated the spec to v${v}`);
    });
    return 'Saved. End your turn; the app will have it reviewed again.';
  }
  tool_submit_review(s, a, t) {
    if (s.submitted) throw new Error('The result was already submitted');
    if (t.spec_version !== s.start_version) throw new Error('The spec changed, so this result no longer applies');
    const issues = (a.issues || []).filter((i) => i && i.text);
    if (a.passed && issues.length) throw new Error('passed=true cannot come with issues. Choose one.');
    if (!a.passed && !issues.length) throw new Error('A failed review must list issues');
    this.db.update('sessions', s.id, { submitted: 1 });
    if (a.passed) { this.setTask(t.id, { review_version: t.spec_version }); this.log(t.id, 'Review', 'Passed'); return 'Recorded. End your turn.'; }
    const text = issues.map((i) => `- ${i.text}`).join('\n'), rounds = t.review_rounds + 1;
    this.log(t.id, 'Review', `Not passed, round ${rounds}:\n${text}`);
    const ref = { project_id: t.project_id, requirement_id: t.requirement_id, task_id: t.id };
    if (rounds >= 5) {
      this.setTask(t.id, { review_rounds: rounds });
      this.ask({ ...ref, kind: 'override', content: `The spec of ${t.key} still has ${issues.length} open point${issues.length === 1 ? '' : 's'} after ${rounds} reviews. Let Claude keep improving it, or build it as it is?`, options: ['Fix as suggested', 'Accept and continue'], recommended: 'Fix as suggested', reason: 'The spec gets more precise before any code is written.', payload: { reason: text, details: text } });
    } else {
      this.setTask(t.id, { review_rounds: rounds, need_refine: text });
      for (const i of issues.filter((x) => x.type === 'question')) this.ask({ ...ref, kind: 'question', content: String(i.text), options: (i.options || []).map(String), recommended: i.recommended && String(i.recommended), reason: i.reason });
    }
    return 'Recorded. End your turn.';
  }
  async head(t) {
    const b = await this.git(t.worktree, ['rev-parse', '--abbrev-ref', 'HEAD']);
    if (b.stdout.trim() !== t.branch) throw new Error(`The working folder must be on branch ${t.branch}, it is on ${b.stdout.trim()}`);
    const st = await this.git(t.worktree, ['status', '--porcelain']);
    if (st.code) throw new Error(st.out);
    if (st.stdout.trim()) throw new Error(`Uncommitted changes:\n${st.stdout.trim().slice(0, 1500)}`);
    return (await this.git(t.worktree, ['rev-parse', 'HEAD'])).stdout.trim();
  }
  async push(t) { const r = await this.pushRetry(t.worktree, ['--force-with-lease', '-u', 'origin', `HEAD:refs/heads/${t.branch}`]); if (r.code) throw new Error(`Push failed: ${r.out.trim().slice(0, 1000)}`); }
  async refreshPr(t) {
    let pr = null;
    for (let i = 0; i < 6; i++) {
      const r = await this.ghRead(t, ['pr', 'view', t.branch, '--json', 'number,url,state,headRefOid,mergeable']);
      if (r.code) { if (!/no pull requests? found/i.test(r.out)) throw new Error(`Could not read the PR: ${r.out.trim().slice(0, 500)}`); break; }
      pr = JSON.parse(r.stdout);
      if (pr.state !== 'OPEN' || pr.mergeable !== 'UNKNOWN') break;
      await new Promise((z) => setTimeout(z, 2000)); // GitHub computes mergeability in the background
    }
    this.setTask(t.id, { pr: pr ? JSON.stringify(pr) : null }); return pr;
  }
  tool_open_pr(s, a, t) {
    return this.exclusive(t.id, async () => {
      const p = this.project(t.project_id), sha = await this.head(t);
      const n = await this.git(t.worktree, ['rev-list', '--count', `origin/${p.main_branch}..HEAD`]);
      if (n.stdout.trim() === '0') throw new Error('The branch has no commits yet');
      await this.push(t);
      let pr = await this.refreshPr(t);
      if (!pr || pr.state !== 'OPEN') {
        const r = await this.gh(t, ['pr', 'create', '--base', p.main_branch, '--head', t.branch, '--title', `${t.key}: ${a.title}`, '--body', String(a.body)]);
        if (r.code) throw new Error(`Could not create the PR: ${r.out.trim().slice(0, 1000)}`);
        pr = await this.refreshPr(t); this.log(t.id, 'Claude', `Opened PR ${pr ? pr.url : ''}`);
      }
      this.setTask(t.id, { head_sha: sha });
      return `PR: ${pr ? pr.url : 'created'}. Next, call run_test_cases.`;
    });
  }
  async saveRun(t, tc, sha, { passed: ok, actual, exit, log, source, images }) {
    const dir = path.join(this.dataDir, 'evidence', t.key, sha.slice(0, 10)); fs.mkdirSync(dir, { recursive: true });
    const id = this.db.insert('test_runs', { task_id: t.id, tc_id: tc, spec_version: t.spec_version, commit_sha: sha, passed: ok ? 1 : 0, actual, exit_code: exit ?? null, source, created_at: now() });
    if (log != null) { const f = path.join(dir, `${tc}-${id}.log`); fs.writeFileSync(f, log); this.db.update('test_runs', id, { log_path: f }); }
    images.forEach((b, i) => {
      const f = path.join(dir, `${tc}-${id}-${i + 1}.${b[0] === 0x89 ? 'png' : 'jpg'}`); fs.writeFileSync(f, b);
      this.db.insert('evidence', { run_id: id, path: f, sha256: crypto.createHash('sha256').update(b).digest('hex') });
    });
  }
  async execTest(t, sha, id, command, type) {
    const drop = fs.mkdtempSync(path.join(this.dataDir, 'shot-'));
    const { args } = parseCommand(command);
    const r = await run(args[0], args.slice(1), { cwd: t.worktree, timeout: this.testTimeout, env: { ...this.env, CTT_EVIDENCE_DIR: drop, CTT_TEST_CASE: id, CI: '1' } });
    const text = stripAnsi(r.out).trimEnd();
    let images = [];
    if (type === 'ui') images = fs.readdirSync(drop, { withFileTypes: true }).filter((f) => f.isFile()).map((f) => f.name).sort().slice(0, 10).map((f) => fs.readFileSync(path.join(drop, f))).filter((b) => isImage(b) && b.length < 2e7);
    else images = [await this.renderTerminal({ title: `${t.key} ${id === REGRESSION ? 'Project tests' : id}`, command, output: text, code: r.code, sha, at: now() })];
    fs.rmSync(drop, { recursive: true, force: true });
    await this.saveRun(t, id, sha, { passed: r.code === 0, exit: r.code, log: `$ ${command}\n${r.out}\n[exit ${r.code}]\n`, source: 'app', images,
      actual: r.code === 0 ? 'Passed, exit code 0' : `Failed, exit code ${r.code}\n${text.split('\n').slice(-8).join('\n')}` });
    return { ok: r.code === 0, text, noImage: !images.length };
  }
  tool_run_test_cases(s, a, t) {
    return this.exclusive(t.id, async () => {
      const spec = this.spec(t), sha = await this.head(t), allowed = this.project(t.project_id).allowed;
      const list = spec.testCases.filter((x) => !x.manualReason && (!(a.ids || []).length || a.ids.includes(x.id)));
      const unknown = (a.ids || []).filter((i) => !spec.testCases.some((x) => x.id === i));
      if (unknown.length) throw new Error(`No such test case: ${unknown.join(', ')}`);
      if (this.task(t.id).fail_count >= 3 && !this.db.get("SELECT 1 FROM questions WHERE session_id=? AND status='answered' AND id>?", s.id, this.failMark(t))) throw new Error('Tests failed 3 times. Call ask_user to explain the problem and ask how to proceed, then end your turn.');
      this.setTask(t.id, { head_sha: sha });
      const out = []; let bad = false;
      for (const c of list) {
        if (!isAllowed(c.command, allowed)) throw new Error(`Command "${c.command}" is no longer allowed. Call ask_user.`);
        const r = await this.execTest(t, sha, c.id, c.command, c.evidenceType); if (!r.ok) bad = true;
        out.push(`${c.id}: ${r.ok ? 'PASS' : 'FAIL'}${r.noImage ? ' (NO SCREENSHOT: the test must save an image to CTT_EVIDENCE_DIR)' : ''}${r.ok ? '' : '\n' + r.text.slice(-3000)}`); this.changed();
      }
      if (bad) { const n = this.task(t.id).fail_count + 1; this.setTask(t.id, { fail_count: n }); if (n === 3) this.markFail(t); } else if (list.length) this.setTask(t.id, { fail_count: 0 });
      this.log(t.id, 'App', `Ran tests on ${sha.slice(0, 7)}: ${out.map((x) => x.split('\n')[0]).join(', ')}`);
      const manual = spec.testCases.filter((x) => x.manualReason).map((x) => x.id);
      return out.join('\n') + (manual.length ? `\nSubmit screenshots with attach_evidence for: ${manual.join(', ')}` : '');
    });
  }
  // Remember the latest question when tests fail a third time; only an answer after it reopens testing.
  failMarks = new Map();
  markFail(t) { this.failMarks.set(t.id, this.db.get('SELECT COALESCE(MAX(id),0) m FROM questions').m); }
  failMark(t) { return this.failMarks.get(t.id) ?? 0; }
  tool_attach_evidence(s, a, t) {
    return this.exclusive(t.id, async () => {
      const c = this.spec(t).testCases.find((x) => x.id === a.testCaseId);
      if (!c || !c.manualReason) throw new Error('Only submit screenshots for test cases with manualReason. The app runs the others.');
      const f = fs.realpathSync(path.resolve(t.worktree, a.imagePath));
      if (![t.worktree, this.inbox(t)].some((d) => f.startsWith(fs.realpathSync(d) + path.sep))) throw new Error('The image must be inside the working folder or the evidence folder of the task');
      if (fs.statSync(f).size > 2e7) throw new Error('The image is larger than 20 MB');
      const b = fs.readFileSync(f); if (!isImage(b)) throw new Error('Only PNG or JPG images are accepted');
      const sha = await this.head(t); this.setTask(t.id, { head_sha: sha });
      await this.saveRun(t, c.id, sha, { passed: true, actual: String(a.actual), source: 'claude', images: [b] });
      this.log(t.id, 'Claude', `Submitted a screenshot for ${c.id}, waiting for your confirmation`); return 'Saved.';
    });
  }
  tool_request_finish(s, a, t) {
    return this.exclusive(t.id, async () => {
      const p = this.project(t.project_id), sha = await this.head(t);
      this.setTask(t.id, { summary: String(a.summary), head_sha: sha });
      let pr = await this.refreshPr(t);
      if (pr && pr.state === 'OPEN' && pr.headRefOid !== sha) { await this.push(t); pr = await this.refreshPr(t); }
      if (p.regression_command && !this.runs(this.task(t.id)).some((r) => r.tc_id === REGRESSION && r.passed)) await this.execTest(t, sha, REGRESSION, p.regression_command, 'terminal');
      const cur = this.task(t.id), g = this.gates(cur)[2];
      if (cur.col !== 'doing' || cur.error) throw new Error('The task was stopped. End your turn.');
      if (!passed(g)) return `NOT moved to Finished. Still missing:\n${missing(g).join('\n')}`;
      this.setTask(t.id, { col: 'finished' }); this.log(t.id, 'App', 'Gate 2 passed, ready for your approval');
      this.emit('notify', { title: `${t.key} is ready for your approval`, body: t.title });
      return 'The task moved to Finished. End your turn.';
    });
  }
  tool_return_to_todo(s, a, t) { this.toTodo(t, String(a.reason), 'Claude'); return 'The task is back in Todo. End your turn.'; }
  tool_approve(s, a, t, signal) {
    const cmd = a.tool_name === 'Bash' ? String(a.input.command || '') : '';
    const always = cmd && !parseCommand(cmd).error && !/[()*,]/.test(cmd) ? cmd.trim() : null;
    const id = this.ask({ project_id: s.project_id, requirement_id: s.requirement_id, task_id: t ? t.id : null, session_id: s.id, kind: 'permission',
      content: `${t ? t.key : 'Chat'}: ${a.input && a.input.description ? a.input.description : (cmd ? "Claude wants to run a command" : `Claude wants to use ${a.tool_name}`)}`, options: always ? ['Allow', 'Always allow', 'Deny'] : ['Allow', 'Deny'],
      payload: { command: cmd || JSON.stringify(a.input, null, 2).slice(0, 4000), always } });
    return new Promise((resolve) => {
      const end = (ok) => resolve(JSON.stringify(ok ? { behavior: 'allow', updatedInput: a.input } : { behavior: 'deny', message: 'The user did not allow this. Find another way or call ask_user.' }));
      this.waits.set(id, end);
      signal.addEventListener('abort', () => { if (this.waits.delete(id) && !this.closed) { this.db.update('questions', id, { status: 'cancelled' }); this.changed(); end(false); } });
    });
  }

  // ---------- Git ----------
  git(cwd, args, timeout = 60000) { return run('git', args, { cwd, timeout, env: { ...this.env, GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' } }); }
  gh(t, args) { return run(this.ghBin, args, { cwd: fs.existsSync(t.worktree) ? t.worktree : this.project(t.project_id).folder, timeout: 90000, env: { ...this.env, GH_PROMPT_DISABLED: '1', NO_COLOR: '1' } }); }
  // Reads are safe to repeat when the network or GitHub hiccups.
  async ghRead(t, args) { let r; for (let i = 0; i < 3; i++) { r = await this.gh(t, args); if (r.code === 0 || !/connect|timeout|timed out|TLS|EOF|HTTP 5\d\d|HTTP 401|reset|no such host/i.test(r.out)) break; await new Promise((z) => setTimeout(z, this.retryDelay ?? 1500)); } return r; }

  // ---------- Reading data ----------
  runs(t) {
    if (!t.head_sha) return [];
    const last = new Map();
    for (const r of this.db.all('SELECT * FROM test_runs WHERE task_id=? AND spec_version=? AND commit_sha=? ORDER BY id', t.id, t.spec_version, t.head_sha)) last.set(r.tc_id, r);
    return [...last.values()].map((r) => ({ ...r, images: this.db.all('SELECT id FROM evidence WHERE run_id=?', r.id).map((e) => e.id) }));
  }
  gates(t) {
    const p = this.project(t.project_id), spec = this.spec(t), runs = this.runs(t), pr = JSON.parse(t.pr || 'null');
    return {
      1: gate1({ spec, openQuestions: this.openQ(t), deps: this.deps(t), reviewed: t.review_version === t.spec_version, onHold: !!t.on_hold, allowed: p.allowed }),
      2: gate2({ spec, runs, pr, headSha: t.head_sha, regressionCommand: p.regression_command, summary: t.summary }),
      3: gate3({ spec, runs, pr, headSha: t.head_sha }),
    };
  }
  label(t) {
    const L = (text, tone) => ({ text, tone });
    if (t.col === 'done') return L('Merged', 'ok');
    if (t.error) return /^(This project is not connected|Could not fetch branch)/.test(t.error) ? L('Waiting for GitHub', 'ask') : L('Error', 'bad');
    const q = this.db.all("SELECT kind FROM questions WHERE task_id=? AND status='open'", t.id);
    if (q.some((x) => x.kind === 'permission' || x.kind === 'command')) return L('Needs permission', 'ask');
    if (q.length) return L('Needs answer', 'ask');
    if (t.col === 'finished') return t.merge_error ? L('Merge failed', 'bad') : L('Ready to approve', 'ask');
    if (t.on_hold) return L('Hold', 'mute');
    const s = this.db.get(`SELECT kind,status FROM sessions WHERE task_id=? AND status IN ${ACTIVE} ORDER BY id DESC LIMIT 1`, t.id);
    if (t.col === 'doing') return s && s.status === 'running' ? L('Running', 'run') : L('Queued', 'mute');
    if (s) return s.kind === 'review' ? L('In review', 'run') : L('Clarifying', 'run');
    const bad = this.gates(t)[1].filter((x) => !x.ok);
    return !bad.length ? L('Ready', 'ok') : bad.every((x) => x.id === 'G1-7') ? L('Waiting for task', 'mute') : L('Clarifying', 'run');
  }
  snapshot(projectId) {
    const questions = this.db.all("SELECT q.*,p.name project,t.key task_key,t.title task_title FROM questions q JOIN projects p ON p.id=q.project_id LEFT JOIN tasks t ON t.id=q.task_id WHERE q.status='open' ORDER BY q.id")
      .map((q) => ({ ...q, options: JSON.parse(q.options), payload: JSON.parse(q.payload || 'null') }));
    return {
      login: this.login || null,
      projects: this.db.all('SELECT * FROM projects ORDER BY name').map((p) => ({ ...p, allowed: JSON.parse(p.allowed_commands), questions: questions.filter((q) => q.project_id === p.id).length + this.db.get("SELECT COUNT(*) n FROM tasks WHERE project_id=? AND col='finished'", p.id).n })),
      questions,
      approvals: this.db.all("SELECT t.*,p.name project FROM tasks t JOIN projects p ON p.id=t.project_id WHERE t.col='finished' ORDER BY t.id").map((t) => { const spec = this.spec(t), g = this.gates(t)[3]; return { id: t.id, project_id: t.project_id, project: t.project, key: t.key, title: t.title, summary: t.summary, tcs: spec.testCases.length, passed: this.runs(t).filter((r) => r.passed && r.tc_id !== REGRESSION).length, ready: passed(g), missing: missing(g), busy: this.busy.has(t.id), error: t.merge_error, pr: JSON.parse(t.pr || 'null') }; }),
      requirements: this.db.all("SELECT * FROM requirements WHERE project_id=? AND status NOT IN('planned','closed') ORDER BY id", projectId ?? 0).map((q) => ({ ...q, images: JSON.parse(q.images) })),
      closed: [
        ...this.db.all('SELECT id,key,title,closed_at FROM tasks WHERE project_id=? AND closed_at IS NOT NULL', projectId ?? 0).map((t) => ({ type: 'task', ...t })),
        ...this.db.all("SELECT id,content,closed_at FROM requirements WHERE project_id=? AND status='closed'", projectId ?? 0).map((r) => ({ type: 'request', id: r.id, key: null, title: r.content.split('\n')[0].trim(), closed_at: r.closed_at })),
      ].sort((a, b) => (a.closed_at < b.closed_at ? 1 : a.closed_at > b.closed_at ? -1 : 0)),
      tasks: this.db.all('SELECT * FROM tasks WHERE project_id=? AND closed_at IS NULL ORDER BY id', projectId ?? 0).map((t) => {
        const spec = this.spec(t), runs = this.runs(t).filter((r) => r.tc_id !== REGRESSION), pr = JSON.parse(t.pr || 'null');
        const g = this.gates(t)[{ todo: 1, doing: 2, finished: 3 }[t.col]] || [];
        return { id: t.id, key: t.key, title: t.title, col: t.col, description: spec.description, label: this.label(t), acs: spec.criteria.length, tcs: spec.testCases.length, passed: runs.filter((r) => r.passed).length,
          workflow: !!spec.workflow.needed, pr: pr && { number: pr.number, url: pr.url }, missing: missing(g), deps: this.deps(t).filter((d) => d.col !== 'done').map((d) => d.key) };
      }),
    };
  }
  detail(id) {
    const t = this.task(id);
    const s = this.db.all('SELECT id FROM sessions WHERE task_id=? ORDER BY id', id);
    return { ...t, authError: /^Claude Code is not signed in/.test(t.error || ''), pr: JSON.parse(t.pr || 'null'), label: this.label(t), spec: this.spec(t), gates: this.gates(t), runs: this.runs(t), deps: this.deps(t),
      requirement: this.db.get('SELECT content FROM requirements WHERE id=?', t.requirement_id).content, requirementImages: JSON.parse(this.db.get('SELECT images FROM requirements WHERE id=?', t.requirement_id).images), regression: REGRESSION,
      events: this.db.all('SELECT * FROM events WHERE task_id=? ORDER BY id DESC LIMIT 200', id), activity: s.flatMap((x) => this.logs.get(x.id) || []).slice(-120),
      busy: this.busy.has(id), active: !!this.db.get(`SELECT 1 FROM sessions WHERE task_id=? AND status IN ${ACTIVE}`, id) };
  }
  image(id) {
    const e = this.db.get('SELECT * FROM evidence WHERE id=?', id); if (!e) throw new Error('Image not found');
    const b = fs.readFileSync(e.path);
    if (crypto.createHash('sha256').update(b).digest('hex') !== e.sha256) throw new Error('The image was changed after it was saved');
    return `data:image/${b[0] === 0x89 ? 'png' : 'jpeg'};base64,${b.toString('base64')}`;
  }
}
Object.assign(Tracker.prototype, require('./setup'));
module.exports = { Tracker };
