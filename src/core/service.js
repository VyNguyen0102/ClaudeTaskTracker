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
const slug = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32).replace(/-$/, '') || 'task';
const isImage = (b) => b.length > 100 && ((b[0] === 0x89 && b[1] === 0x50) || (b[0] === 0xff && b[1] === 0xd8));

class Tracker extends EventEmitter {
  constructor({ dataDir, env = process.env, renderTerminal, validateMermaid = async () => null, claudeBin = 'claude', ghBin = 'gh', testTimeout = 600000, ghRelease = 'https://api.github.com/repos/cli/cli/releases/latest' }) {
    super();
    fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
    env = { ...env, PATH: `${env.PATH || '/usr/bin:/bin'}:${path.join(dataDir, 'bin')}` }; // nơi app đặt gh tự tải
    Object.assign(this, { ghRelease, dataDir, env, renderTerminal, validateMermaid, claudeBin, ghBin, testTimeout });
    this.db = openDb(path.join(dataDir, 'tracker.db'));
    this.procs = new Map(); this.logs = new Map(); this.waits = new Map(); this.busy = new Set(); this.closed = false;
  }
  async start() {
    this.mcp = await startMcp({
      findSession: (t) => this.db.get("SELECT * FROM sessions WHERE token=? AND status='running'", t),
      call: (s, n, a, sig) => this.callTool(s, n, a, sig),
    });
    // App vừa mở lại: yêu cầu cấp quyền cũ đã mất người chờ, phiên đang chạy thì nối lại.
    this.db.run("UPDATE questions SET status='cancelled' WHERE status='open' AND kind='permission'");
    for (const s of this.db.all("SELECT * FROM sessions WHERE status='running'"))
      this.db.update('sessions', s.id, { status: 'queued', prompt: s.started ? 'App vừa được mở lại. Kiểm tra trạng thái bằng get_context rồi làm tiếp.' : s.prompt });
    this.pump();
  }
  stop() { this.closed = true; for (const p of this.procs.values()) p.kill(); if (this.loginChild) killTree(this.loginChild); killAll(); if (this.mcp) this.mcp.close(); }
  changed() { this.emit('changed'); }
  log(taskId, actor, text) { this.db.insert('events', { task_id: taskId, actor, text, created_at: now() }); }
  task(id) { const t = this.db.get('SELECT * FROM tasks WHERE id=?', id); if (!t) throw new Error('Không tìm thấy task'); return t; }
  project(id) { const p = this.db.get('SELECT * FROM projects WHERE id=?', id); if (!p) throw new Error('Không tìm thấy project'); return { ...p, allowed: JSON.parse(p.allowed_commands) }; }
  spec(t) { return JSON.parse(this.db.get('SELECT spec FROM task_specs WHERE task_id=? AND version=?', t.id, t.spec_version).spec); }
  setTask(id, row) { this.db.update('tasks', id, { ...row, updated_at: now() }); }
  deps(t) { return this.db.all('SELECT t.key,t.col FROM task_dependencies d JOIN tasks t ON t.id=d.depends_on_id WHERE d.task_id=?', t.id); }
  openQ(t) { return this.db.get("SELECT COUNT(*) n FROM questions WHERE task_id=? AND status='open'", t.id).n; }

  // ---------- Project ----------
  async addProject(folder) {
    folder = fs.realpathSync(folder);
    if (!fs.statSync(folder).isDirectory()) throw new Error('Hãy chọn một folder');
    if (this.db.get('SELECT 1 FROM projects WHERE folder=?', folder)) throw new Error('Folder này đã có trong app');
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
    if (main_branch !== undefined) { if (!/^[\w][\w./-]*$/.test(main_branch)) throw new Error('Tên nhánh không hợp lệ'); row.main_branch = main_branch; }
    if (allowed !== undefined) {
      for (const a of allowed) { const c = parseCommand(a); if (c.error) throw new Error(`"${a}": ${c.error}`); }
      row.allowed_commands = JSON.stringify([...new Set(allowed)]);
    }
    if (regression_command !== undefined) { if (regression_command.trim()) { const c = parseCommand(regression_command); if (c.error) throw new Error(c.error); } row.regression_command = regression_command.trim(); }
    if (model !== undefined) { if (model && !/^[\w][\w.[\]-]*$/.test(model)) throw new Error('Tên model không hợp lệ'); row.model = model; }
    if (paused !== undefined) row.paused = paused ? 1 : 0;
    if (Object.keys(row).length) this.db.update('projects', id, row);
    this.changed(); this.pump();
  }
  removeProject(id) {
    if (this.db.get(`SELECT 1 FROM sessions WHERE project_id=? AND status='running'`, id)) throw new Error('Hãy tạm dừng và đợi phiên đang chạy kết thúc trước khi gỡ project');
    this.db.run('DELETE FROM projects WHERE id=?', id); this.changed();
  }
  // ---------- Người dùng ----------
  addRequirement(projectId, content) {
    if (!content || !content.trim()) throw new Error('Hãy nhập yêu cầu');
    const p = this.project(projectId);
    const id = this.db.insert('requirements', { project_id: projectId, content: content.trim(), created_at: now() });
    this.newSession('interview', { project_id: projectId, requirement_id: id }, P.interview(content.trim(), p.allowed));
    this.changed(); this.pump(); return id;
  }
  answer(id, text) {
    const q = this.db.get("SELECT * FROM questions WHERE id=? AND status='open'", id);
    if (!q) throw new Error('Câu hỏi này đã được xử lý');
    text = String(text || '').trim();
    if (!text) throw new Error('Hãy nhập câu trả lời');
    const pay = q.payload ? JSON.parse(q.payload) : {};
    this.db.update('questions', id, { status: 'answered', answer: text, delivered: ['permission', 'command', 'override'].includes(q.kind) ? 1 : 0 });
    if (q.task_id) this.log(q.task_id, 'Bạn', `Trả lời: ${text}`);
    if (q.kind === 'permission') {
      const w = this.waits.get(id); this.waits.delete(id);
      if (text === 'Luôn cho phép' && pay.always) this.allow(q.project_id, pay.always);
      if (w) w(text === 'Cho phép' || text === 'Luôn cho phép');
    } else if (q.kind === 'command') {
      if (text === 'Cho phép') {
        this.allow(q.project_id, pay.command);
        for (const o of this.db.all("SELECT * FROM questions WHERE project_id=? AND kind='command' AND status='open'", q.project_id))
          if (isAllowed(JSON.parse(o.payload).command, this.project(q.project_id).allowed)) this.db.update('questions', o.id, { status: 'answered', answer: 'Cho phép', delivered: 1 });
      } else this.setTask(q.task_id, { need_refine: `Người dùng không cho phép lệnh "${pay.command}". ${text === 'Từ chối' ? '' : text}` });
    } else if (q.kind === 'override') {
      const t = this.task(q.task_id);
      if (text === 'Chấp nhận và làm tiếp') this.setTask(t.id, { review_version: t.spec_version, need_refine: null });
      else this.setTask(t.id, { need_refine: `${pay.reason}\nChỉ dẫn của người dùng: ${text}`, review_rounds: 0 });
    }
    this.changed(); this.pump();
  }
  allow(projectId, cmd) {
    const p = this.project(projectId);
    if (!isAllowed(cmd, p.allowed)) this.db.update('projects', projectId, { allowed_commands: JSON.stringify([...p.allowed, cmd]) });
  }
  hold(id, on) { this.setTask(id, { on_hold: on ? 1 : 0 }); this.log(id, 'Bạn', on ? 'Tạm giữ' : 'Bỏ tạm giữ'); this.changed(); this.pump(); }
  stopTask(id) {
    this.setTask(id, { error: 'Bạn đã dừng task này' });
    for (const s of this.db.all(`SELECT * FROM sessions WHERE task_id=? AND status IN ${ACTIVE}`, id)) {
      this.db.update('sessions', s.id, { status: 'error', prompt: s.started ? 'Người dùng đã dừng rồi cho chạy lại. Kiểm tra trạng thái bằng get_context rồi làm tiếp.' : s.prompt });
      const p = this.procs.get(s.id); if (p) p.kill();
    }
    this.cancelPermissions(id); this.log(id, 'Bạn', 'Dừng'); this.changed();
  }
  cancelPermissions(taskId) {
    for (const q of this.db.all("SELECT id FROM questions WHERE task_id=? AND kind='permission' AND status='open'", taskId)) {
      this.db.update('questions', q.id, { status: 'cancelled' });
      const w = this.waits.get(q.id); this.waits.delete(q.id); if (w) w(false);
    }
  }
  retry({ taskId, requirementId }) {
    const s = taskId ? this.db.get('SELECT * FROM sessions WHERE task_id=? ORDER BY id DESC LIMIT 1', taskId)
      : this.db.get("SELECT * FROM sessions WHERE requirement_id=? AND kind='interview' ORDER BY id DESC LIMIT 1", requirementId);
    if (s && this.procs.has(s.id)) throw new Error('Phiên cũ đang dừng, thử lại sau vài giây');
    if (taskId) { this.setTask(taskId, { error: null, fail_count: 0 }); this.log(taskId, 'Bạn', 'Chạy lại'); }
    else this.db.update('requirements', requirementId, { status: 'interviewing', error: null });
    // Phỏng vấn hỏng trước khi hỏi được câu nào: mở phiên mới với nguyên yêu cầu.
    if (s && s.status === 'error' && requirementId && !this.db.get('SELECT 1 FROM questions WHERE session_id=?', s.id)) {
      const q = this.db.get('SELECT * FROM requirements WHERE id=?', requirementId);
      this.db.update('sessions', s.id, { status: 'done' });
      this.newSession('interview', { project_id: q.project_id, requirement_id: q.id }, P.interview(q.content, this.project(q.project_id).allowed));
    } else if (s && s.status === 'error') this.db.update('sessions', s.id, { status: 'queued', nudges: 0, error: null });
    this.changed(); this.pump();
  }
  confirmRun(runId, on) { this.db.run("UPDATE test_runs SET confirmed=? WHERE id=? AND source='claude'", on ? 1 : 0, runId); this.changed(); }
  async accept(id) {
    return this.exclusive(id, async () => {
      let t = this.task(id); const p = this.project(t.project_id);
      if (t.col !== 'finished') throw new Error('Task chưa ở cột Finished');
      await this.refreshPr(t); t = this.task(id);
      const pr = JSON.parse(t.pr || 'null');
      if (!(pr && pr.state === 'MERGED' && pr.headRefOid === t.head_sha)) {
        const g = this.gates(t)[3];
        if (!passed(g)) throw new Error(missing(g).join('\n'));
        const r = await this.gh(t, ['pr', 'merge', String(pr.number), '--squash', '--match-head-commit', t.head_sha]);
        await this.refreshPr(t);
        const after = JSON.parse(this.task(id).pr || 'null');
        if (!after || after.state !== 'MERGED') {
          const why = r.out.trim().slice(0, 600) || 'GitHub chưa báo đã merge';
          this.setTask(id, { merge_error: why }); this.log(id, 'App', `Merge lỗi: ${why}`); this.changed();
          throw new Error(`Merge không thành công: ${why}`);
        }
      }
      this.setTask(id, { col: 'done', merge_error: null }); this.log(id, 'Bạn', 'Nghiệm thu đạt, PR đã merge');
      this.changed(); this.pump();
      // Dọn dẹp: lỗi ở đây không ảnh hưởng kết quả merge.
      await this.git(p.folder, ['worktree', 'remove', '--force', t.worktree]);
      await this.git(p.folder, ['branch', '-D', t.branch]);
      await this.git(p.folder, ['push', 'origin', '--delete', t.branch], 60000);
    });
  }
  reject(id, kind, reason) {
    const t = this.task(id);
    if (t.col !== 'finished') throw new Error('Task chưa ở cột Finished');
    if (this.busy.has(id)) throw new Error('Task đang được xử lý');
    reason = String(reason || '').trim(); if (!reason) throw new Error('Hãy ghi lý do');
    if (kind === 'change') this.toTodo(t, reason, 'Bạn');
    else {
      this.setTask(id, { col: 'doing', fail_count: 0, merge_error: null });
      this.log(id, 'Bạn', `Nghiệm thu không đạt: ${reason}`);
      this.resumeExecute(t, `Người dùng nghiệm thu không đạt, vì làm sai yêu cầu:\n${reason}\n\nSửa code và test liên quan, commit, open_pr, run_test_cases rồi request_finish.`);
    }
    this.changed(); this.pump();
  }
  async exclusive(id, fn) {
    if (this.busy.has(id)) throw new Error('Task đang được xử lý, thử lại sau');
    this.busy.add(id); try { return await fn(); } finally { this.busy.delete(id); }
  }

  // ---------- Phiên Claude ----------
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
  toTodo(t, reason, actor) {
    this.setTask(t.id, { col: 'todo', need_refine: reason, review_rounds: 0, review_version: 0, summary: null, merge_error: null, fail_count: 0 });
    this.log(t.id, actor, `Về Todo: ${reason}`);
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
        if (this.procs.has(s.id) || running(pid, exec) >= (exec ? 1 : 2)) continue;
        if (s.task_id && !exec && this.task(s.task_id).on_hold) continue;
        this.launch(s, p);
      }
      for (const row of this.db.all("SELECT id FROM tasks WHERE project_id=? AND col='todo' AND error IS NULL AND on_hold=0 ORDER BY id", pid)) {
        const t = this.task(row.id), ids = { project_id: pid, requirement_id: t.requirement_id, task_id: t.id };
        if (this.db.get(`SELECT 1 FROM sessions WHERE task_id=? AND status IN ${ACTIVE}`, t.id) || this.openQ(t)) continue;
        if (t.need_refine) {
          const qs = this.takeAnswers('task_id=? AND session_id IS NULL', t.id);
          this.newSession('refine', ids, P.refine(t, this.spec(t), t.need_refine, qs, p.allowed));
          this.setTask(t.id, { need_refine: null }); this.again = true; continue;
        }
        const g = this.gates(t)[1], failed = g.filter((x) => !x.ok).map((x) => x.id);
        if (failed.some((x) => ['G1-2', 'G1-3', 'G1-4', 'G1-5'].includes(x))) {
          if (!this.askCommands(t)) this.setTask(t.id, { need_refine: missing(g).join('\n') });
          this.again = true; continue;
        }
        if (failed.includes('G1-6')) {
          const req = this.db.get('SELECT content FROM requirements WHERE id=?', t.requirement_id).content;
          const others = this.db.all('SELECT * FROM tasks WHERE requirement_id=? AND id<>?', t.requirement_id, t.id).map((o) => `- ${o.key} ${o.title}: ${this.spec(o).description}`).join('\n');
          this.newSession('review', ids, P.review(t, this.spec(t), req, others)); this.again = true; continue;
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
        this.ask({ project_id: p.id, requirement_id: t.requirement_id, task_id: t.id, kind: 'command', content: `Cho phép app chạy lệnh test này trong project ${p.name}?`, options: ['Cho phép', 'Từ chối'], payload: { command: c } });
      }
    return asked;
  }
  ask({ options = [], payload, ...q }) {
    const id = this.db.insert('questions', { ...q, options: JSON.stringify(options.slice(0, 4)), payload: payload ? JSON.stringify(payload) : null, created_at: now() });
    if (q.task_id) this.log(q.task_id, 'Claude', `Hỏi: ${q.content}`);
    this.emit('notify', { title: 'Claude cần bạn trả lời', body: q.content }); this.changed(); return id;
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
      if (!(await this.isRepo(p.folder)) || (await this.git(p.folder, ['remote', 'get-url', 'origin'])).code) throw new Error('Project chưa nối với GitHub. Làm theo thanh nhắc phía trên bảng, app sẽ tự chạy tiếp.');
      const f = await this.git(p.folder, ['fetch', 'origin', p.main_branch], 120000);
      if (f.code) throw new Error(`Không lấy được nhánh ${p.main_branch} từ GitHub: ${f.out.trim()}`);
      if (!fs.existsSync(path.join(worktree, '.git'))) {
        fs.mkdirSync(path.dirname(worktree), { recursive: true });
        await this.git(p.folder, ['worktree', 'prune']);
        const exists = (await this.git(p.folder, ['rev-parse', '--verify', '--quiet', `refs/heads/${branch}`])).code === 0;
        const w = await this.git(p.folder, exists ? ['worktree', 'add', worktree, branch] : ['worktree', 'add', '--no-track', '-b', branch, worktree, `origin/${p.main_branch}`]);
        if (w.code) throw new Error(`Không tạo được thư mục làm việc: ${w.out.trim()}`);
      }
      // Trong lúc chờ git, người dùng có thể đã tạm giữ hoặc dừng task.
      const cur = this.task(t.id);
      if (cur.on_hold || cur.error || cur.col !== 'todo' || cur.spec_version !== t.spec_version) return;
      fs.mkdirSync(this.inbox(t), { recursive: true });
      this.db.run('UPDATE task_specs SET locked_at=? WHERE task_id=? AND version=?', now(), t.id, t.spec_version);
      this.setTask(t.id, { col: 'doing', branch, worktree, fail_count: 0 });
      this.log(t.id, 'App', `Cổng 1 đạt, khóa đặc tả v${t.spec_version} và bắt đầu`);
      const old = this.db.get("SELECT 1 FROM sessions WHERE task_id=? AND kind='execute'", t.id);
      this.resumeExecute(t, old ? P.revised(t, this.spec(t)) : P.execute(t, this.spec(t), branch, p.main_branch, this.inbox(t), p.allowed));
    } catch (e) { this.setTask(t.id, { error: e.message }); this.log(t.id, 'App', e.message); }
  }
  inbox(t) { return path.join(this.dataDir, 'inbox', t.key); }
  launch(s, p) {
    if (!s.started) { s.claude_id = crypto.randomUUID(); this.db.update('sessions', s.id, { claude_id: s.claude_id }); } // ID đã dùng không mở mới lại được
    this.db.update('sessions', s.id, { status: 'running', submitted: 0, start_version: s.task_id ? this.task(s.task_id).spec_version : 0 });
    const t = s.task_id && this.task(s.task_id);
    const line = (x) => { const l = this.logs.get(s.id) || []; l.push(x); if (l.length > 200) l.shift(); this.logs.set(s.id, l); this.emit('activity', { taskId: s.task_id, line: x }); };
    let h;
    try {
      h = launch({ bin: this.claudeBin, session: s, prompt: s.prompt, env: this.env, port: this.mcp.port, dir: path.join(this.dataDir, 'sessions'), model: p.model, allowed: p.allowed,
        cwd: s.kind === 'execute' ? t.worktree : p.folder, addDir: t ? this.inbox(t) : undefined,
        onStarted: (cid) => { if (!this.closed) this.db.update('sessions', s.id, { started: 1, claude_id: cid || s.claude_id }); },
        onLine: line, onExit: (err, moved) => { this.procs.delete(s.id); if (!this.closed) this.onExit(s.id, err, moved); } });
    } catch (e) { return this.fail(this.db.get('SELECT * FROM sessions WHERE id=?', s.id), e.message); }
    this.procs.set(s.id, h); this.changed();
  }
  fail(s, msg, moved) {
    if (/authenticat|OAuth|not logged in|\/login/i.test(msg)) msg = `Claude Code chưa đăng nhập hoặc đã hết hạn.`;
    this.db.update('sessions', s.id, { status: 'error', error: msg, prompt: moved ? 'Phiên trước bị gián đoạn. Kiểm tra trạng thái bằng get_context rồi làm tiếp.' : s.prompt });
    if (s.task_id) { this.setTask(s.task_id, { error: msg }); this.log(s.task_id, 'App', `Lỗi: ${msg}`); }
    else this.db.update('requirements', s.requirement_id, { status: 'error', error: msg });
    this.emit('notify', { title: 'Task gặp lỗi', body: msg }); this.changed(); this.pump();
  }
  onExit(id, err, moved) {
    const s = this.db.get('SELECT * FROM sessions WHERE id=?', id);
    if (!s) return;
    if (s.task_id) this.cancelPermissions(s.task_id);
    if (s.status !== 'running') { this.changed(); return this.pump(); } // đã dừng hoặc đã xếp lại
    const t = s.task_id && this.task(s.task_id);
    const finished = s.kind === 'interview' ? !!this.db.get('SELECT 1 FROM tasks WHERE requirement_id=?', s.requirement_id)
      : s.kind === 'refine' ? t.spec_version > s.start_version : s.kind === 'review' ? !!s.submitted : t.col !== 'doing';
    const set = (row) => { this.db.update('sessions', id, row); this.changed(); this.pump(); };
    if (finished) return set({ status: 'done' });
    if (err) return this.fail(s, err, moved);
    if (this.db.get("SELECT 1 FROM questions WHERE session_id=? AND status='open'", id)) return set({ status: 'waiting' });
    if (this.deliver(s)) return this.pump();
    if (s.nudges >= 2) return this.fail(s, 'Claude dừng nhiều lần mà chưa hoàn thành. Xem nhật ký rồi chạy lại.');
    const todo = { interview: 'Bạn chưa gọi ask_user hoặc create_tasks.', refine: 'Bạn chưa gọi ask_user hoặc update_task_spec.', review: 'Bạn chưa gọi submit_review.',
      execute: t && `Task chưa xong. Còn thiếu:\n${missing(this.gates(t)[2]).join('\n')}\nLàm tiếp, hoặc gọi ask_user nếu bị vướng.` }[s.kind];
    set({ status: 'queued', prompt: todo, nudges: s.nudges + 1 });
  }
  // Chuyển câu trả lời về đúng phiên đã hỏi, khi không còn câu nào đang chờ.
  deliver(s) {
    if (this.db.get("SELECT 1 FROM questions WHERE session_id=? AND status='open'", s.id)) return false;
    const qs = this.takeAnswers("kind='question' AND session_id=?", s.id);
    if (!qs.length) return false;
    this.db.update('sessions', s.id, { status: 'queued', nudges: 0, prompt: `Người dùng đã trả lời:\n\n${P.answers(qs)}\n\nNếu câu trả lời làm đổi yêu cầu đã khóa, gọi return_to_todo. Nếu không, làm tiếp.` });
    this.changed(); return true;
  }

  // ---------- Tool MCP ----------
  async callTool(s, name, a, signal) {
    s = this.db.get('SELECT * FROM sessions WHERE id=?', s.id);
    const t = s.task_id && this.task(s.task_id);
    if (s.kind === 'execute' && t.col !== 'doing') throw new Error('Task không còn ở cột Doing. Hãy kết thúc lượt.');
    const r = await this['tool_' + name](s, a, t, signal);
    this.changed(); return r;
  }
  tool_get_context(s, a, t) {
    const answered = this.db.all("SELECT content,answer FROM questions WHERE requirement_id=? AND kind='question' AND status='answered'", s.requirement_id);
    const out = { requirement: this.db.get('SELECT content FROM requirements WHERE id=?', s.requirement_id).content, answered,
      allowedCommands: this.project(s.project_id).allowed,
      tasks: this.db.all('SELECT key,title,col FROM tasks WHERE requirement_id=?', s.requirement_id) };
    if (t) Object.assign(out, { task: { key: t.key, title: t.title, column: t.col, specVersion: t.spec_version, spec: this.spec(t) }, missing: missing(this.gates(t)[t.col === 'todo' ? 1 : 2]),
      testRuns: this.runs(t).map((r) => ({ testCase: r.tc_id, passed: !!r.passed, actual: r.actual })) });
    return out;
  }
  tool_ask_user(s, a) {
    if (!String(a.question).trim()) throw new Error('Câu hỏi đang trống');
    this.ask({ project_id: s.project_id, requirement_id: s.requirement_id, task_id: s.task_id, session_id: s.id, kind: 'question', content: String(a.question), options: (a.options || []).map(String) });
    return 'Đã gửi câu hỏi. Hỏi xong hết thì kết thúc lượt ngay, app sẽ gọi lại bạn khi có câu trả lời.';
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
    for (const c of spec.testCases) if (!/^[\w.-]{1,40}$/.test(c.id)) throw new Error(`Mã test case không hợp lệ: "${c.id}"`);
    // Lệnh chưa được phép không phải lỗi của đặc tả, người dùng sẽ được hỏi riêng.
    const allowAll = spec.testCases.map((c) => c.command).filter((c) => !parseCommand(c).error);
    const bad = missing(gate1({ spec, openQuestions: 0, deps: [], reviewed: true, onHold: false, allowed: allowAll }));
    if (!spec.description) bad.unshift('Thiếu description');
    return { spec, bad };
  }
  async tool_create_tasks(s, a) {
    if (!Array.isArray(a.tasks) || !a.tasks.length) throw new Error('Danh sách task đang trống');
    if (this.db.get("SELECT 1 FROM questions WHERE session_id=? AND status='open'", s.id)) throw new Error('Còn câu hỏi chưa được trả lời. Hãy kết thúc lượt và chờ.');
    const specs = [], bad = [];
    for (const [i, x] of a.tasks.entries()) {
      const c = await this.cleanSpec(x, s.project_id); specs.push(c.spec);
      if (!x.title || !String(x.title).trim()) c.bad.push('Thiếu title');
      for (const d of x.dependsOn || []) if (!Number.isInteger(d) || d < 0 || d >= i) c.bad.push(`dependsOn ${d} phải trỏ tới task đứng trước trong danh sách`);
      bad.push(...c.bad.map((b) => `Task ${i}: ${b}`));
    }
    if (bad.length) throw new Error(`Chưa tạo task nào. Sửa rồi gọi lại:\n${bad.join('\n')}`);
    const made = this.db.tx(() => {
      if (this.db.get('SELECT 1 FROM tasks WHERE requirement_id=?', s.requirement_id)) throw new Error('Yêu cầu này đã được chia task rồi');
      const p = this.project(s.project_id); let no = p.next_no; const ids = [];
      a.tasks.forEach((x, i) => {
        const key = `${p.prefix}-${no++}`;
        const id = this.db.insert('tasks', { key, project_id: p.id, requirement_id: s.requirement_id, title: String(x.title).trim(), updated_at: now() });
        ids.push({ id, key });
        this.db.insert('task_specs', { task_id: id, version: 1, spec: JSON.stringify(specs[i]) });
        for (const d of new Set(x.dependsOn || [])) this.db.insert('task_dependencies', { task_id: id, depends_on_id: ids[d].id });
        this.log(id, 'Claude', 'Tạo task');
      });
      this.db.update('projects', p.id, { next_no: no });
      this.db.update('requirements', s.requirement_id, { status: 'planned' });
      return ids;
    });
    this.pump();
    return `Đã tạo ${made.map((x) => x.key).join(', ')}. Hãy kết thúc lượt.`;
  }
  async tool_update_task_spec(s, a, t) {
    if (t.col !== 'todo') throw new Error('Đặc tả đã khóa');
    if (this.openQ(t)) throw new Error('Còn câu hỏi chưa được trả lời. Hãy kết thúc lượt và chờ.');
    const { spec, bad } = await this.cleanSpec(a, s.project_id);
    if (bad.length) throw new Error(`Chưa lưu. Sửa rồi gọi lại:\n${bad.join('\n')}`);
    this.db.tx(() => {
      const v = this.task(t.id).spec_version + 1;
      this.db.insert('task_specs', { task_id: t.id, version: v, spec: JSON.stringify(spec) });
      this.setTask(t.id, { spec_version: v, ...(a.title && String(a.title).trim() ? { title: String(a.title).trim() } : {}) });
      this.log(t.id, 'Claude', `Cập nhật đặc tả v${v}`);
    });
    return 'Đã lưu. Hãy kết thúc lượt, app sẽ cho rà soát lại.';
  }
  tool_submit_review(s, a, t) {
    if (s.submitted) throw new Error('Đã nộp kết quả rồi');
    if (t.spec_version !== s.start_version) throw new Error('Đặc tả đã đổi, kết quả này không còn giá trị');
    const issues = (a.issues || []).filter((i) => i && i.text);
    if (a.passed && issues.length) throw new Error('passed=true thì không được kèm issues. Hãy chọn một.');
    if (!a.passed && !issues.length) throw new Error('Chưa đạt thì phải nêu issues');
    this.db.update('sessions', s.id, { submitted: 1 });
    if (a.passed) { this.setTask(t.id, { review_version: t.spec_version }); this.log(t.id, 'Rà soát', 'Đạt'); return 'Đã ghi nhận. Hãy kết thúc lượt.'; }
    const text = issues.map((i) => `- ${i.text}`).join('\n'), rounds = t.review_rounds + 1;
    this.log(t.id, 'Rà soát', `Chưa đạt lần ${rounds}:\n${text}`);
    const ref = { project_id: t.project_id, requirement_id: t.requirement_id, task_id: t.id };
    if (rounds >= 3) {
      this.setTask(t.id, { review_rounds: rounds });
      this.ask({ ...ref, kind: 'override', content: `${t.key} chưa đạt sau ${rounds} lần rà soát:\n${text}`, options: ['Sửa theo góp ý', 'Chấp nhận và làm tiếp'], payload: { reason: text } });
    } else {
      this.setTask(t.id, { review_rounds: rounds, need_refine: text });
      for (const i of issues.filter((x) => x.type === 'question')) this.ask({ ...ref, kind: 'question', content: String(i.text), options: (i.options || []).map(String) });
    }
    return 'Đã ghi nhận. Hãy kết thúc lượt.';
  }
  async head(t) {
    const b = await this.git(t.worktree, ['rev-parse', '--abbrev-ref', 'HEAD']);
    if (b.stdout.trim() !== t.branch) throw new Error(`Thư mục làm việc phải ở nhánh ${t.branch}, hiện là ${b.stdout.trim()}`);
    const st = await this.git(t.worktree, ['status', '--porcelain']);
    if (st.code) throw new Error(st.out);
    if (st.stdout.trim()) throw new Error(`Còn thay đổi chưa commit:\n${st.stdout.trim().slice(0, 1500)}`);
    return (await this.git(t.worktree, ['rev-parse', 'HEAD'])).stdout.trim();
  }
  async push(t) { const r = await this.pushRetry(t.worktree, ['--force-with-lease', '-u', 'origin', `HEAD:refs/heads/${t.branch}`]); if (r.code) throw new Error(`Push không thành công: ${r.out.trim().slice(0, 1000)}`); }
  async refreshPr(t) {
    let pr = null;
    for (let i = 0; i < 6; i++) {
      const r = await this.gh(t, ['pr', 'view', t.branch, '--json', 'number,url,state,headRefOid,mergeable']);
      if (r.code) { if (!/no pull requests? found/i.test(r.out)) throw new Error(`Không đọc được PR: ${r.out.trim().slice(0, 500)}`); break; }
      pr = JSON.parse(r.stdout);
      if (pr.state !== 'OPEN' || pr.mergeable !== 'UNKNOWN') break;
      await new Promise((z) => setTimeout(z, 2000)); // GitHub tính khả năng merge ở chế độ nền
    }
    this.setTask(t.id, { pr: pr ? JSON.stringify(pr) : null }); return pr;
  }
  tool_open_pr(s, a, t) {
    return this.exclusive(t.id, async () => {
      const p = this.project(t.project_id), sha = await this.head(t);
      const n = await this.git(t.worktree, ['rev-list', '--count', `origin/${p.main_branch}..HEAD`]);
      if (n.stdout.trim() === '0') throw new Error('Nhánh chưa có commit nào');
      await this.push(t);
      let pr = await this.refreshPr(t);
      if (!pr || pr.state !== 'OPEN') {
        const r = await this.gh(t, ['pr', 'create', '--base', p.main_branch, '--head', t.branch, '--title', `${t.key}: ${a.title}`, '--body', String(a.body)]);
        if (r.code) throw new Error(`Không tạo được PR: ${r.out.trim().slice(0, 1000)}`);
        pr = await this.refreshPr(t); this.log(t.id, 'Claude', `Mở PR ${pr ? pr.url : ''}`);
      }
      this.setTask(t.id, { head_sha: sha });
      return `PR: ${pr ? pr.url : 'đã tạo'}. Tiếp theo gọi run_test_cases.`;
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
    else images = [await this.renderTerminal({ title: `${t.key} ${id === REGRESSION ? 'Bộ test của project' : id}`, command, output: text, code: r.code, sha, at: now() })];
    fs.rmSync(drop, { recursive: true, force: true });
    await this.saveRun(t, id, sha, { passed: r.code === 0, exit: r.code, log: `$ ${command}\n${r.out}\n[exit ${r.code}]\n`, source: 'app', images,
      actual: r.code === 0 ? 'Đạt, exit code 0' : `Không đạt, exit code ${r.code}\n${text.split('\n').slice(-8).join('\n')}` });
    return { ok: r.code === 0, text, noImage: !images.length };
  }
  tool_run_test_cases(s, a, t) {
    return this.exclusive(t.id, async () => {
      const spec = this.spec(t), sha = await this.head(t), allowed = this.project(t.project_id).allowed;
      const list = spec.testCases.filter((x) => !x.manualReason && (!(a.ids || []).length || a.ids.includes(x.id)));
      const unknown = (a.ids || []).filter((i) => !spec.testCases.some((x) => x.id === i));
      if (unknown.length) throw new Error(`Không có test case: ${unknown.join(', ')}`);
      if (this.task(t.id).fail_count >= 3 && !this.db.get("SELECT 1 FROM questions WHERE session_id=? AND status='answered' AND id>?", s.id, this.failMark(t))) throw new Error('Test đã thất bại 3 lần. Gọi ask_user để giải thích vướng mắc và xin hướng xử lý, rồi kết thúc lượt.');
      this.setTask(t.id, { head_sha: sha });
      const out = []; let bad = false;
      for (const c of list) {
        if (!isAllowed(c.command, allowed)) throw new Error(`Lệnh "${c.command}" không còn được cho phép. Gọi ask_user.`);
        const r = await this.execTest(t, sha, c.id, c.command, c.evidenceType); if (!r.ok) bad = true;
        out.push(`${c.id}: ${r.ok ? 'ĐẠT' : 'KHÔNG ĐẠT'}${r.noImage ? ' (THIẾU HÌNH: test phải lưu hình vào CTT_EVIDENCE_DIR)' : ''}${r.ok ? '' : '\n' + r.text.slice(-3000)}`); this.changed();
      }
      if (bad) { const n = this.task(t.id).fail_count + 1; this.setTask(t.id, { fail_count: n }); if (n === 3) this.markFail(t); } else if (list.length) this.setTask(t.id, { fail_count: 0 });
      this.log(t.id, 'App', `Chạy test ở ${sha.slice(0, 7)}: ${out.map((x) => x.split('\n')[0]).join(', ')}`);
      const manual = spec.testCases.filter((x) => x.manualReason).map((x) => x.id);
      return out.join('\n') + (manual.length ? `\nCần nộp hình bằng attach_evidence: ${manual.join(', ')}` : '');
    });
  }
  // Ghi lại mốc câu hỏi lúc test thất bại lần thứ ba; chỉ câu trả lời sau mốc này mới mở lại việc chạy test.
  failMarks = new Map();
  markFail(t) { this.failMarks.set(t.id, this.db.get('SELECT COALESCE(MAX(id),0) m FROM questions').m); }
  failMark(t) { return this.failMarks.get(t.id) ?? 0; }
  tool_attach_evidence(s, a, t) {
    return this.exclusive(t.id, async () => {
      const c = this.spec(t).testCases.find((x) => x.id === a.testCaseId);
      if (!c || !c.manualReason) throw new Error('Chỉ nộp hình cho test case có manualReason. Test khác do app tự chạy.');
      const f = fs.realpathSync(path.resolve(t.worktree, a.imagePath));
      if (![t.worktree, this.inbox(t)].some((d) => f.startsWith(fs.realpathSync(d) + path.sep))) throw new Error('Hình phải nằm trong thư mục làm việc hoặc thư mục bằng chứng của task');
      if (fs.statSync(f).size > 2e7) throw new Error('Hình lớn hơn 20 MB');
      const b = fs.readFileSync(f); if (!isImage(b)) throw new Error('Chỉ nhận hình PNG hoặc JPG');
      const sha = await this.head(t); this.setTask(t.id, { head_sha: sha });
      await this.saveRun(t, c.id, sha, { passed: true, actual: String(a.actual), source: 'claude', images: [b] });
      this.log(t.id, 'Claude', `Nộp hình cho ${c.id}, chờ bạn xác nhận`); return 'Đã lưu.';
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
      if (cur.col !== 'doing' || cur.error) throw new Error('Task đã bị dừng. Hãy kết thúc lượt.');
      if (!passed(g)) return `CHƯA sang Finished. Còn thiếu:\n${missing(g).join('\n')}`;
      this.setTask(t.id, { col: 'finished' }); this.log(t.id, 'App', 'Cổng 2 đạt, chờ nghiệm thu');
      this.emit('notify', { title: `${t.key} chờ nghiệm thu`, body: t.title });
      return 'Task đã sang Finished. Hãy kết thúc lượt.';
    });
  }
  tool_return_to_todo(s, a, t) { this.toTodo(t, String(a.reason), 'Claude'); return 'Task đã về Todo. Hãy kết thúc lượt.'; }
  tool_approve(s, a, t, signal) {
    const cmd = a.tool_name === 'Bash' ? String(a.input.command || '') : '';
    const always = cmd && !parseCommand(cmd).error && !/[()*,]/.test(cmd) ? cmd.trim() : null;
    const id = this.ask({ project_id: s.project_id, requirement_id: s.requirement_id, task_id: t.id, session_id: s.id, kind: 'permission',
      content: `${t.key}: Claude muốn dùng ${a.tool_name}`, options: always ? ['Cho phép', 'Luôn cho phép', 'Từ chối'] : ['Cho phép', 'Từ chối'],
      payload: { command: cmd || JSON.stringify(a.input, null, 2).slice(0, 4000), always } });
    return new Promise((resolve) => {
      const end = (ok) => resolve(JSON.stringify(ok ? { behavior: 'allow', updatedInput: a.input } : { behavior: 'deny', message: 'Người dùng không cho phép. Tìm cách khác hoặc gọi ask_user.' }));
      this.waits.set(id, end);
      signal.addEventListener('abort', () => { if (this.waits.delete(id) && !this.closed) { this.db.update('questions', id, { status: 'cancelled' }); this.changed(); end(false); } });
    });
  }

  // ---------- Git ----------
  git(cwd, args, timeout = 60000) { return run('git', args, { cwd, timeout, env: { ...this.env, GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' } }); }
  gh(t, args) { return run(this.ghBin, args, { cwd: fs.existsSync(t.worktree) ? t.worktree : this.project(t.project_id).folder, timeout: 90000, env: { ...this.env, GH_PROMPT_DISABLED: '1', NO_COLOR: '1' } }); }

  // ---------- Đọc dữ liệu ----------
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
    if (t.col === 'done') return L('Đã merge', 'ok');
    if (t.error) return /^(Project chưa nối|Không lấy được nhánh)/.test(t.error) ? L('Chờ GitHub', 'ask') : L('Lỗi', 'bad');
    const q = this.db.all("SELECT kind FROM questions WHERE task_id=? AND status='open'", t.id);
    if (q.some((x) => x.kind === 'permission' || x.kind === 'command')) return L('Chờ cấp quyền', 'ask');
    if (q.length) return L('Cần trả lời', 'ask');
    if (t.col === 'finished') return t.merge_error ? L('Merge lỗi', 'bad') : L('Chờ nghiệm thu', 'ask');
    if (t.on_hold) return L('Tạm giữ', 'mute');
    const s = this.db.get(`SELECT kind,status FROM sessions WHERE task_id=? AND status IN ${ACTIVE} ORDER BY id DESC LIMIT 1`, t.id);
    if (t.col === 'doing') return s && s.status === 'running' ? L('Đang chạy', 'run') : L('Chờ đến lượt', 'mute');
    if (s) return s.kind === 'review' ? L('Đang rà soát', 'run') : L('Đang làm rõ', 'run');
    const bad = this.gates(t)[1].filter((x) => !x.ok);
    return !bad.length ? L('Sẵn sàng', 'ok') : bad.every((x) => x.id === 'G1-7') ? L('Chờ task khác', 'mute') : L('Đang làm rõ', 'run');
  }
  snapshot(projectId) {
    const questions = this.db.all("SELECT q.*,p.name project,t.key task_key,t.title task_title FROM questions q JOIN projects p ON p.id=q.project_id LEFT JOIN tasks t ON t.id=q.task_id WHERE q.status='open' ORDER BY q.id")
      .map((q) => ({ ...q, options: JSON.parse(q.options), payload: JSON.parse(q.payload || 'null') }));
    return {
      login: this.login || null,
      projects: this.db.all('SELECT * FROM projects ORDER BY name').map((p) => ({ ...p, allowed: JSON.parse(p.allowed_commands), questions: questions.filter((q) => q.project_id === p.id).length })),
      questions,
      requirements: this.db.all("SELECT * FROM requirements WHERE project_id=? AND status<>'planned' ORDER BY id", projectId ?? 0),
      tasks: this.db.all('SELECT * FROM tasks WHERE project_id=? ORDER BY id', projectId ?? 0).map((t) => {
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
    return { ...t, authError: /^Claude Code chưa đăng nhập/.test(t.error || ''), pr: JSON.parse(t.pr || 'null'), label: this.label(t), spec: this.spec(t), gates: this.gates(t), runs: this.runs(t), deps: this.deps(t),
      requirement: this.db.get('SELECT content FROM requirements WHERE id=?', t.requirement_id).content, regression: REGRESSION,
      events: this.db.all('SELECT * FROM events WHERE task_id=? ORDER BY id DESC LIMIT 200', id), activity: s.flatMap((x) => this.logs.get(x.id) || []).slice(-120),
      busy: this.busy.has(id), active: !!this.db.get(`SELECT 1 FROM sessions WHERE task_id=? AND status IN ${ACTIVE}`, id) };
  }
  image(id) {
    const e = this.db.get('SELECT * FROM evidence WHERE id=?', id); if (!e) throw new Error('Không tìm thấy hình');
    const b = fs.readFileSync(e.path);
    if (crypto.createHash('sha256').update(b).digest('hex') !== e.sha256) throw new Error('Hình đã bị thay đổi sau khi lưu');
    return `data:image/${b[0] === 0x89 ? 'png' : 'jpeg'};base64,${b.toString('base64')}`;
  }
}
Object.assign(Tracker.prototype, require('./setup'));
module.exports = { Tracker };
