'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), http = require('http');
const { world } = require('./helpers');
const { TOOLS } = require('../src/core/mcp');
const flow = (name, scenario, fn) => test(name, { timeout: 120000 }, async () => { const w = world(scenario); try { await fn(w); } finally { w.end(); } });
const col = (w, k, c) => w.until(() => w.t(k)?.col === c, `${k} sang ${c}`);

flow('Toàn bộ luồng: phỏng vấn, hai task phụ thuộc, nghiệm thu, merge', '', async (w) => {
  await w.begin(); await col(w, 'DEM-1', 'finished');
  assert.equal(w.t('DEM-2').label.text, 'Chờ task khác');
  const id = w.t('DEM-1').id, d = w.tr.detail(id);
  assert.equal(d.runs.length, 2); assert(d.runs.every((r) => r.images.length === 1 && r.source === 'app')); assert.match(w.tr.image(d.runs[0].images[0]), /^data:image\/png/);
  await w.tr.accept(id); assert.equal(w.t('DEM-1').col, 'done');
  assert.match(w.sh(w.dir, 'git --git-dir origin.git show main:src/add.js'), /a\+b/);
  await col(w, 'DEM-2', 'finished'); await w.tr.accept(w.t('DEM-2').id);
  assert.equal(w.sh(w.repo, 'git status --porcelain').trim(), ''); assert.equal(w.sh(w.repo, 'git worktree list').trim().split('\n').length, 1);
  const calls = w.calls(), iv = calls.filter((c) => c.args.join(' ').includes('create_tasks'));
  assert.equal(iv.length, 2); assert.equal(iv[0].sid, iv[1].sid); assert(iv[1].resume); assert.match(iv[1].prompt, /Trả lời: Có/);
  const rv = calls.find((c) => c.args.join(' ').includes('submit_review')); assert.notEqual(rv.sid, iv[0].sid); assert.equal(rv.args[rv.args.indexOf('--permission-mode') + 1], 'dontAsk');
});
flow('Merge lỗi thì ở lại Finished; commit lạ trên PR bị chặn', '', async (w) => {
  await w.begin(); await col(w, 'DEM-1', 'finished'); const id = w.t('DEM-1').id;
  fs.writeFileSync(w.env.FAKE_GH_STATE + '.failmerge', ''); await assert.rejects(w.tr.accept(id), /required checks/);
  assert.equal(w.t('DEM-1').col, 'finished'); assert.equal(w.t('DEM-1').label.text, 'Merge lỗi'); fs.rmSync(w.env.FAKE_GH_STATE + '.failmerge');
  const t = w.tr.task(id); w.sh(w.dir, `git clone -q -b ${t.branch} origin.git x && cd x && git -c user.name=a -c user.email=a@a commit -q --allow-empty -m la && git push -q`);
  await assert.rejects(w.tr.accept(id), /G3-3/); assert.equal(w.t('DEM-1').col, 'finished');
});
flow('Nghiệm thu không đạt: sửa lại hoặc đổi yêu cầu', '', async (w) => {
  await w.begin(); await col(w, 'DEM-1', 'finished'); const id = w.t('DEM-1').id, sha = w.tr.task(id).head_sha;
  assert.throws(() => w.tr.reject(id, 'wrong', ' '), /lý do/);
  w.tr.reject(id, 'wrong', 'Thiếu ghi chú'); assert.equal(w.t('DEM-1').col, 'doing'); await col(w, 'DEM-1', 'finished'); assert.notEqual(w.tr.task(id).head_sha, sha);
  await w.until(() => !w.tr.detail(id).active, 'phiên kết thúc');
  w.tr.reject(id, 'change', 'Đổi mô tả'); await w.until(() => w.tr.task(id).spec_version === 2 && w.t('DEM-1').col === 'finished', 'đặc tả v2 xong');
  assert(w.tr.db.get('SELECT locked_at FROM task_specs WHERE task_id=? AND version=2', id).locked_at);
});
flow('Rà soát hỏi người dùng rồi sửa đặc tả', 'reviewask', async (w) => {
  await w.begin(); const q = await w.until(() => w.q('question'), 'câu hỏi rà soát'); assert.match(q.content, /làm tròn/); assert.equal(w.t(q.task_key).col, 'todo');
  w.tr.answer(q.id, 'Không'); await w.until(() => { const n = w.q('question'); if (n) w.tr.answer(n.id, 'Không'); return w.t('DEM-1').col === 'finished'; }, 'xong');
  assert(w.calls().some((c) => /cần sửa/.test(c.prompt) && /Trả lời: Không/.test(c.prompt)));
});
flow('Rà soát không đạt 3 lần thì hỏi, người dùng cho làm tiếp', 'strict', async (w) => {
  await w.begin(); const q = await w.until(() => w.tr.snapshot(w.pid).questions.find((x) => x.kind === 'override' && x.task_key === 'DEM-1'), 'override');
  assert.equal(w.t('DEM-1').col, 'todo'); w.tr.answer(q.id, 'Chấp nhận và làm tiếp'); await col(w, 'DEM-1', 'finished');
});
flow('Cấp quyền trên app được chuyển về Claude', 'perm', async (w) => {
  await w.begin(); const q = await w.until(() => w.q('permission'), 'quyền'); assert.equal(q.payload.command, 'npm audit'); assert.equal(w.t('DEM-1').label.text, 'Chờ cấp quyền');
  w.tr.answer(q.id, 'Luôn cho phép'); await col(w, 'DEM-1', 'finished');
  assert.match(fs.readFileSync(w.env.FAKE_LOG + '.perm', 'utf8'), /"behavior":"allow"/); assert(w.tr.project(w.pid).allowed.includes('npm audit'));
});
flow('Test thất bại 3 lần thì chặn và hỏi', 'failtest', async (w) => {
  await w.begin(); const q = await w.until(() => w.q('question'), 'hỏi vì test'); assert.match(q.content, /không đạt/); assert.equal(w.t('DEM-1').col, 'doing'); assert.match(w.tools(), /thất bại 3 lần/);
});
flow('Test Claude tự báo phải được người dùng xác nhận', 'manual', async (w) => {
  await w.begin(); await col(w, 'DEM-1', 'finished'); const id = w.t('DEM-1').id; await assert.rejects(w.tr.accept(id), /G3-4/);
  w.tr.confirmRun(w.tr.detail(id).runs.find((r) => r.source === 'claude').id, true); await w.tr.accept(id); assert.equal(w.t('DEM-1').col, 'done');
});
flow('Claude lỗi thì báo rõ và chạy lại được', 'crash', async (w) => {
  await w.tr.start(); w.pid = await w.tr.addProject(w.repo); const r = w.tr.addRequirement(w.pid, 'x');
  await w.until(() => w.tr.snapshot(w.pid).requirements[0].status === 'error', 'lỗi'); assert.match(w.tr.snapshot(w.pid).requirements[0].error, /Credit balance/);
  fs.writeFileSync(w.env.FAKE_LOG + '.ok', ''); w.tr.retry({ requirementId: r }); await w.until(() => w.q('question'), 'phỏng vấn lại');
});
flow('Đóng app giữa chừng rồi mở lại thì nối đúng phiên', 'hang', async (w) => {
  await w.begin(); await w.until(() => { const s = w.tr.db.get("SELECT * FROM sessions WHERE kind='execute'"); return s && s.started; }, 'đang chạy');
  w.tr.stop(); await new Promise((r) => setTimeout(r, 500)); w.tr = w.make(); await w.tr.start(); await col(w, 'DEM-1', 'finished');
  const ex = w.calls().filter((c) => c.args.includes('--permission-prompt-tool')); assert.equal(ex[0].sid, ex[1].sid); assert(ex[1].resume);
});
flow('Dừng rồi chạy lại', 'hang', async (w) => {
  await w.begin(); await w.until(() => w.tr.db.get("SELECT 1 FROM sessions WHERE kind='execute' AND started=1"), 'đang chạy'); const id = w.t('DEM-1').id;
  w.tr.stopTask(id); assert.equal(w.t('DEM-1').label.text, 'Lỗi'); await w.until(() => !w.tr.procs.size, 'tiến trình dừng'); w.tr.retry({ taskId: id }); await col(w, 'DEM-1', 'finished');
});
flow('MCP: từ chối request lạ; phiên không có tool Done hay merge', '', async (w) => {
  await w.tr.start(); const req = (headers) => new Promise((ok) => { const r = http.request({ host: '127.0.0.1', port: w.tr.mcp.port, path: '/mcp', method: 'POST', headers }, (x) => { x.resume(); ok(x.statusCode); }); r.end('{}'); });
  assert.equal(await req({}), 401); assert.equal(await req({ authorization: 'Bearer x' }), 401); assert.equal(await req({ origin: 'https://evil.com' }), 403); assert.equal(await req({ host: 'evil.com' }), 403);
  assert(!TOOLS.some((t) => /done|merge|accept/.test(t.name)));
  w.pid = await w.tr.addProject(w.repo); w.tr.updateProject(w.pid, { paused: true }); w.tr.addRequirement(w.pid, 'x');
  const s = w.tr.db.get('SELECT * FROM sessions'); await assert.rejects(async () => w.tr.callTool({ ...s, id: 999 }, 'get_context', {}));
});
flow('Không sửa được đặc tả đã khóa', 'hang', async (w) => {
  await w.begin(); await w.until(() => w.t('DEM-1')?.col === 'doing', 'doing'); const t = w.tr.task(w.t('DEM-1').id), before = JSON.stringify(w.tr.spec(t));
  await assert.rejects(w.tr.tool_update_task_spec({ project_id: w.pid }, {}, t), /khóa/); assert.equal(JSON.stringify(w.tr.spec(w.tr.task(t.id))), before);
});
flow('Người dùng làm hết trong app: đăng nhập Claude, GitHub, tạo repo, rồi chạy tới merge', 'login norepo', async (w) => {
  await w.tr.start(); w.pid = await w.tr.addProject(w.repo); const bad = async () => (await w.tr.checkProject(w.pid)).filter((c) => !c.ok).map((c) => c.act);
  assert.deepEqual(await bad(), ['login-claude', 'login-github', null]);
  w.tr.addRequirement(w.pid, 'Thêm hàm cộng và trừ'); await w.until(() => /^Claude Code chưa đăng nhập/.test(w.tr.snapshot(w.pid).requirements[0].error || ''), 'báo chưa đăng nhập');
  w.tr.startLogin('claude'); await w.until(() => w.tr.loginUrl(), 'link'); w.tr.sendLoginCode('sai'); await w.until(() => w.tr.login.status === 'error', 'mã sai'); assert.match(w.tr.login.message, /Invalid code/);
  w.tr.startLogin('claude'); await w.until(() => w.tr.loginUrl(), 'link'); w.tr.sendLoginCode('good#code'); await w.until(() => w.tr.login.status === 'ok', 'đăng nhập'); await w.until(() => w.q('question'), 'tự chạy lại phỏng vấn');
  w.tr.startLogin('github'); await w.until(() => w.tr.login.code === 'AB12-CD34', 'mã GitHub'); await w.until(() => w.tr.login.status === 'ok', 'GitHub'); assert.deepEqual(await bad(), ['new-repo']);
  fs.writeFileSync(w.repo + '/.env', 'KEY=1'); assert.deepEqual((await w.tr.previewRepo(w.pid)).secrets, ['.env']); assert(!fs.existsSync(w.repo + '/.git')); await assert.rejects(w.tr.createRepo(w.pid, { name: 'demo' }), /mật khẩu/); assert(!fs.existsSync(w.repo + '/.git'));
  fs.writeFileSync(w.repo + '/.gitignore', '.env'); await w.tr.createRepo(w.pid, { name: 'demo', isPrivate: true }); assert.match(fs.readFileSync(w.env.FAKE_GH_STATE + '.repo', 'utf8'), /--private/); assert.deepEqual(await bad(), []);
  assert(!w.sh(w.dir, 'git --git-dir origin.git ls-tree -r --name-only main').split('\n').includes('.env'));
  w.tr.answer(w.q('question').id, 'Có'); await col(w, 'DEM-1', 'finished'); await w.tr.accept(w.t('DEM-1').id);
});
flow('Hủy đăng nhập thì dừng hẳn, làm lại được', 'login', async (w) => {
  await w.tr.start(); w.tr.startLogin('claude'); const c = w.tr.loginChild; assert.throws(() => w.tr.startLogin('github'), /bước khác/); w.tr.cancelLogin(); await new Promise((r) => c.on('close', r)); assert.equal(w.tr.snapshot(0).login, null); w.tr.startLogin('github'); await w.until(() => w.tr.login.status === 'ok', 'github');
});
flow('Tự tải GitHub CLI: đúng mã thì cài, sai mã thì bỏ', '', async (w) => {
  const path = require('path'), arch = process.arch === 'arm64' ? 'arm64' : 'amd64', n = `gh_9.9.9_macOS_${arch}`, d = path.join(w.dir, 'rel');
  fs.mkdirSync(path.join(d, n, 'bin'), { recursive: true }); fs.writeFileSync(path.join(d, n, 'bin/gh'), '#!/bin/sh\necho gh 9.9.9\n', { mode: 0o755 }); w.sh(d, `zip -qr ${n}.zip ${n}`);
  const url = (f) => 'file://' + path.join(d, f), sum = w.sh(d, `sha256sum ${n}.zip`); fs.writeFileSync(path.join(d, 'sums'), '0'.repeat(64) + `  ${n}.zip\n`);
  fs.writeFileSync(path.join(d, 'latest.json'), JSON.stringify({ assets: [{ name: n + '.zip', size: 400, browser_download_url: url(n + '.zip') }, { name: 'gh_9.9.9_checksums.txt', browser_download_url: url('sums') }] }));
  w.tr.ghRelease = url('latest.json'); await w.tr.start(); const bin = path.join(w.dir, 'data/bin/gh');
  w.tr.startLogin('install-gh'); await w.until(() => w.tr.login.status !== 'running', 'xong'); assert.match(w.tr.login.message, /mã kiểm tra/); assert(!fs.existsSync(bin));
  fs.writeFileSync(path.join(d, 'sums'), sum); w.tr.startLogin('install-gh'); await w.until(() => w.tr.login.status !== 'running', 'xong'); assert.equal(w.tr.login.status, 'ok', w.tr.login.message); assert(fs.existsSync(bin)); assert(w.tr.env.PATH.endsWith(path.dirname(bin)));
  assert(!fs.readdirSync(path.join(w.dir, 'data')).some((f) => f.startsWith('gh-')));
});
flow('Đẩy code bị ngắt giữa chừng thì tự thử lại; lỗi thật thì báo ngay', '', async (w) => {
  w.tr.retryDelay = 1; const git = w.tr.git.bind(w.tr); let n = 0;
  w.tr.git = async (c, a, t) => (a.includes('push') && ++n < 3 ? { code: 1, out: 'error: RPC failed; HTTP 401 curl 56\nfatal: the remote end hung up unexpectedly', stdout: '' } : git(c, a, t));
  assert.equal((await w.tr.pushRetry(w.repo, ['origin', 'main'])).code, 0); assert.equal(n, 3);
  n = 0; w.tr.git = async () => { n++; return { code: 1, out: 'remote: Permission denied', stdout: '' }; }; assert.equal((await w.tr.pushRetry(w.repo, ['origin', 'main'])).code, 1); assert.equal(n, 1);
});
