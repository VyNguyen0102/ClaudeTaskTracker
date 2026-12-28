'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), http = require('http');
const { world } = require('./helpers');
const { TOOLS } = require('../src/core/mcp');
const flow = (name, scenario, fn) => test(name, { timeout: 120000 }, async () => { const w = world(scenario); try { await fn(w); } finally { w.end(); } });
const col = (w, k, c) => w.until(() => w.t(k)?.col === c, `${k} sang ${c}`);

flow('Full flow: interview, two dependent tasks, approval, merge', '', async (w) => {
  await w.begin(); await col(w, 'DEM-1', 'finished');
  assert.equal(w.t('DEM-2').label.text, 'Waiting for task');
  const id = w.t('DEM-1').id, d = w.tr.detail(id);
  assert.equal(d.runs.length, 2); assert(d.runs.every((r) => r.images.length === 1 && r.source === 'app')); assert.match(w.tr.image(d.runs[0].images[0]), /^data:image\/png/);
  await w.tr.accept(id); assert.equal(w.t('DEM-1').col, 'done');
  assert.match(w.sh(w.dir, 'git --git-dir origin.git show main:src/add.js'), /a\+b/);
  await col(w, 'DEM-2', 'finished'); await w.tr.accept(w.t('DEM-2').id);
  assert.equal(w.sh(w.repo, 'git status --porcelain').trim(), ''); assert.equal(w.sh(w.repo, 'git worktree list').trim().split('\n').length, 1);
  const calls = w.calls(), iv = calls.filter((c) => c.args.join(' ').includes('create_tasks'));
  assert.equal(iv.length, 2); assert.equal(iv[0].sid, iv[1].sid); assert(iv[1].resume); assert.match(iv[1].prompt, /Answer: Yes/);
  const rv = calls.find((c) => c.args.join(' ').includes('submit_review')); assert.notEqual(rv.sid, iv[0].sid); assert.equal(rv.args[rv.args.indexOf('--permission-mode') + 1], 'dontAsk');
});
flow('A failed merge stays in Finished; unknown commits on the PR are blocked', '', async (w) => {
  await w.begin(); await col(w, 'DEM-1', 'finished'); const id = w.t('DEM-1').id;
  fs.writeFileSync(w.env.FAKE_GH_STATE + '.failmerge', ''); await assert.rejects(w.tr.accept(id), /required checks/);
  assert.equal(w.t('DEM-1').col, 'finished'); assert.equal(w.t('DEM-1').label.text, 'Merge failed'); fs.rmSync(w.env.FAKE_GH_STATE + '.failmerge');
  const t = w.tr.task(id); w.sh(w.dir, `git clone -q -b ${t.branch} origin.git x && cd x && git -c user.name=a -c user.email=a@a commit -q --allow-empty -m extra && git push -q`);
  await assert.rejects(w.tr.accept(id), /G3-3/); assert.equal(w.t('DEM-1').col, 'finished');
});
flow('Not accepted: fix it or change the requirement', '', async (w) => {
  await w.begin(); await col(w, 'DEM-1', 'finished'); const id = w.t('DEM-1').id, sha = w.tr.task(id).head_sha;
  assert.throws(() => w.tr.reject(id, 'wrong', ' '), /reason/);
  w.tr.reject(id, 'wrong', 'Missing a note'); assert.equal(w.t('DEM-1').col, 'doing'); await col(w, 'DEM-1', 'finished'); assert.notEqual(w.tr.task(id).head_sha, sha);
  await w.until(() => !w.tr.detail(id).active, 'session ends');
  w.tr.reject(id, 'change', 'Change the description'); await w.until(() => w.tr.task(id).spec_version === 2 && w.t('DEM-1').col === 'finished', 'spec v2 done');
  assert(w.tr.db.get('SELECT locked_at FROM task_specs WHERE task_id=? AND version=2', id).locked_at);
});
flow('Review asks the user, then the spec is revised', 'reviewask', async (w) => {
  await w.begin(); const q = await w.until(() => w.q('question'), 'review question'); assert.match(q.content, /rounded/); assert.equal(w.t(q.task_key).col, 'todo');
  w.tr.answer(q.id, 'No'); await w.until(() => { const n = w.q('question'); if (n) w.tr.answer(n.id, 'No'); return w.t('DEM-1').col === 'finished'; }, 'done');
  assert(w.calls().some((c) => /needs changes/.test(c.prompt) && /Answer: No/.test(c.prompt)));
});
flow('After 5 failed reviews the user is asked and can continue', 'strict', async (w) => {
  await w.begin(); const q = await w.until(() => w.tr.snapshot(w.pid).questions.find((x) => x.kind === 'override' && x.task_key === 'DEM-1'), 'override');
  assert.equal(w.t('DEM-1').col, 'todo'); w.tr.answer(q.id, 'Accept and continue'); await col(w, 'DEM-1', 'finished');
});
flow('Permission given in the app reaches Claude', 'perm', async (w) => {
  await w.begin(); const q = await w.until(() => w.q('permission'), 'permission'); assert.equal(q.payload.command, 'npm audit'); assert.equal(w.t('DEM-1').label.text, 'Needs permission');
  w.tr.answer(q.id, 'Always allow'); await col(w, 'DEM-1', 'finished');
  assert.match(fs.readFileSync(w.env.FAKE_LOG + '.perm', 'utf8'), /"behavior":"allow"/); assert(w.tr.project(w.pid).allowed.includes('npm audit'));
});
flow('Three failed test runs block and ask', 'failtest', async (w) => {
  await w.begin(); const q = await w.until(() => w.q('question'), 'asks because of tests'); assert.match(q.content, /Tests fail/); assert.equal(w.t('DEM-1').col, 'doing'); assert.match(w.tools(), /failed 3 times/);
});
flow('Tests reported by Claude need user confirmation', 'manual', async (w) => {
  await w.begin(); await col(w, 'DEM-1', 'finished'); const id = w.t('DEM-1').id; await assert.rejects(w.tr.accept(id), /G3-4/);
  w.tr.confirmRun(w.tr.detail(id).runs.find((r) => r.source === 'claude').id, true); await w.tr.accept(id); assert.equal(w.t('DEM-1').col, 'done');
});
flow('Claude errors are shown and can be retried', 'crash', async (w) => {
  await w.tr.start(); w.pid = await w.tr.addProject(w.repo); const r = w.tr.addRequirement(w.pid, 'x');
  await w.until(() => w.tr.snapshot(w.pid).requirements[0].status === 'error', 'error'); assert.match(w.tr.snapshot(w.pid).requirements[0].error, /Credit balance/);
  fs.writeFileSync(w.env.FAKE_LOG + '.ok', ''); w.tr.retry({ requirementId: r }); await w.until(() => w.q('question'), 'interviews again');
});
flow('Closing the app midway and reopening resumes the same session', 'hang', async (w) => {
  await w.begin(); await w.until(() => { const s = w.tr.db.get("SELECT * FROM sessions WHERE kind='execute'"); return s && s.started; }, 'running');
  w.tr.stop(); await new Promise((r) => setTimeout(r, 500)); w.tr = w.make(); await w.tr.start(); await col(w, 'DEM-1', 'finished');
  const ex = w.calls().filter((c) => c.args.includes('--permission-prompt-tool')); assert.equal(ex[0].sid, ex[1].sid); assert(ex[1].resume);
});
flow('Stop then retry', 'hang', async (w) => {
  await w.begin(); await w.until(() => w.tr.db.get("SELECT 1 FROM sessions WHERE kind='execute' AND started=1"), 'running'); const id = w.t('DEM-1').id;
  w.tr.stopTask(id); assert.equal(w.t('DEM-1').label.text, 'Error'); await w.until(() => !w.tr.procs.size, 'process stops'); w.tr.retry({ taskId: id }); await col(w, 'DEM-1', 'finished');
});
flow('MCP: rejects unknown requests; no session has a Done or merge tool', '', async (w) => {
  await w.tr.start(); const req = (headers) => new Promise((ok) => { const r = http.request({ host: '127.0.0.1', port: w.tr.mcp.port, path: '/mcp', method: 'POST', headers }, (x) => { x.resume(); ok(x.statusCode); }); r.end('{}'); });
  assert.equal(await req({}), 401); assert.equal(await req({ authorization: 'Bearer x' }), 401); assert.equal(await req({ origin: 'https://evil.com' }), 403); assert.equal(await req({ host: 'evil.com' }), 403);
  assert(!TOOLS.some((t) => /done|merge|accept/.test(t.name)));
  w.pid = await w.tr.addProject(w.repo); w.tr.updateProject(w.pid, { paused: true }); w.tr.addRequirement(w.pid, 'x');
  const s = w.tr.db.get('SELECT * FROM sessions'); await assert.rejects(async () => w.tr.callTool({ ...s, id: 999 }, 'get_context', {}));
});
flow('A locked spec cannot be edited', 'hang', async (w) => {
  await w.begin(); await w.until(() => w.t('DEM-1')?.col === 'doing', 'doing'); const t = w.tr.task(w.t('DEM-1').id), before = JSON.stringify(w.tr.spec(t));
  await assert.rejects(w.tr.tool_update_task_spec({ project_id: w.pid }, {}, t), /locked/); assert.equal(JSON.stringify(w.tr.spec(w.tr.task(t.id))), before);
});
flow('Everything inside the app: Claude sign-in, GitHub sign-in, create repo, run to merge', 'login norepo', async (w) => {
  await w.tr.start(); w.pid = await w.tr.addProject(w.repo); const bad = async () => (await w.tr.checkProject(w.pid)).filter((c) => !c.ok).map((c) => c.act);
  assert.deepEqual(await bad(), ['login-claude', 'login-github', null]);
  w.tr.addRequirement(w.pid, 'Add add and subtract functions'); await w.until(() => /^Claude Code is not signed in/.test(w.tr.snapshot(w.pid).requirements[0].error || ''), 'reports not signed in');
  w.tr.startLogin('claude'); await w.until(() => w.tr.loginUrl(), 'link'); w.tr.sendLoginCode('sai'); await w.until(() => w.tr.login.status === 'error', 'wrong code'); assert.match(w.tr.login.message, /Invalid code/);
  w.tr.startLogin('claude'); await w.until(() => w.tr.loginUrl(), 'link'); w.tr.sendLoginCode('good#code'); await w.until(() => w.tr.login.status === 'ok', 'signed in'); await w.until(() => w.q('question'), 'interview retried on its own');
  w.tr.startLogin('github'); await w.until(() => w.tr.login.code === 'AB12-CD34', 'GitHub code'); await w.until(() => w.tr.login.status === 'ok', 'GitHub'); assert.deepEqual(await bad(), ['new-repo']);
  fs.writeFileSync(w.repo + '/.env', 'KEY=1'); assert.deepEqual((await w.tr.previewRepo(w.pid)).secrets, ['.env']); assert(!fs.existsSync(w.repo + '/.git')); await assert.rejects(w.tr.createRepo(w.pid, { name: 'demo' }), /passwords/); assert(!fs.existsSync(w.repo + '/.git'));
  fs.writeFileSync(w.repo + '/.gitignore', '.env'); await w.tr.createRepo(w.pid, { name: 'demo', isPrivate: true }); assert.match(fs.readFileSync(w.env.FAKE_GH_STATE + '.repo', 'utf8'), /--private/); assert.deepEqual(await bad(), []);
  assert(!w.sh(w.dir, 'git --git-dir origin.git ls-tree -r --name-only main').split('\n').includes('.env'));
  w.tr.answer(w.q('question').id, 'Yes'); await col(w, 'DEM-1', 'finished'); await w.tr.accept(w.t('DEM-1').id);
});
flow('Cancelling sign-in stops it and it can start again', 'login', async (w) => {
  await w.tr.start(); w.tr.startLogin('claude'); const c = w.tr.loginChild; assert.throws(() => w.tr.startLogin('github'), /Another step/); w.tr.cancelLogin(); await new Promise((r) => c.on('close', r)); assert.equal(w.tr.snapshot(0).login, null); w.tr.startLogin('github'); await w.until(() => w.tr.login.status === 'ok', 'github');
});
flow('GitHub CLI download: installs on a matching checksum, discards otherwise', '', async (w) => {
  const path = require('path'), arch = process.arch === 'arm64' ? 'arm64' : 'amd64', n = `gh_9.9.9_macOS_${arch}`, d = path.join(w.dir, 'rel');
  fs.mkdirSync(path.join(d, n, 'bin'), { recursive: true }); fs.writeFileSync(path.join(d, n, 'bin/gh'), '#!/bin/sh\necho gh 9.9.9\n', { mode: 0o755 }); w.sh(d, `zip -qr ${n}.zip ${n}`);
  const url = (f) => 'file://' + path.join(d, f), sum = w.sh(d, `sha256sum ${n}.zip`); fs.writeFileSync(path.join(d, 'sums'), '0'.repeat(64) + `  ${n}.zip\n`);
  fs.writeFileSync(path.join(d, 'latest.json'), JSON.stringify({ assets: [{ name: n + '.zip', size: 400, browser_download_url: url(n + '.zip') }, { name: 'gh_9.9.9_checksums.txt', browser_download_url: url('sums') }] }));
  w.tr.ghRelease = url('latest.json'); await w.tr.start(); const bin = path.join(w.dir, 'data/bin/gh');
  w.tr.startLogin('install-gh'); await w.until(() => w.tr.login.status !== 'running', 'done'); assert.match(w.tr.login.message, /checksum/); assert(!fs.existsSync(bin));
  fs.writeFileSync(path.join(d, 'sums'), sum); w.tr.startLogin('install-gh'); await w.until(() => w.tr.login.status !== 'running', 'done'); assert.equal(w.tr.login.status, 'ok', w.tr.login.message); assert(fs.existsSync(bin)); assert(w.tr.env.PATH.endsWith(path.dirname(bin)));
  assert(!fs.readdirSync(path.join(w.dir, 'data')).some((f) => f.startsWith('gh-')));
});
flow('Interrupted pushes are retried; real errors are reported at once', '', async (w) => {
  w.tr.retryDelay = 1; const git = w.tr.git.bind(w.tr); let n = 0;
  w.tr.git = async (c, a, t) => (a.includes('push') && ++n < 3 ? { code: 1, out: 'error: RPC failed; HTTP 401 curl 56\nfatal: the remote end hung up unexpectedly', stdout: '' } : git(c, a, t));
  assert.equal((await w.tr.pushRetry(w.repo, ['origin', 'main'])).code, 0); assert.equal(n, 3);
  n = 0; w.tr.git = async () => { n++; return { code: 1, out: 'remote: Permission denied', stdout: '' }; }; assert.equal((await w.tr.pushRetry(w.repo, ['origin', 'main'])).code, 1); assert.equal(n, 1);
});
flow('Suggestions: marked, validated, and accepted in one click', '', async (w) => {
  await w.tr.start(); w.pid = await w.tr.addProject(w.repo); w.tr.addRequirement(w.pid, 'x'); const q = await w.until(() => w.q('question'), 'question'); assert.equal(q.recommended, 'Yes'); assert.match(q.reason, /types/);
  const s = w.tr.db.get('SELECT * FROM sessions'); assert.throws(() => w.tr.tool_ask_user(s, { question: 'a', options: ['x', 'y'], recommended: 'z' }), /recommended/); assert.throws(() => w.tr.tool_ask_user(s, { question: 'a', options: ['x'], recommended: 'x' }), /2 to 4/);
  w.tr.answerSuggested(w.pid); await col(w, 'DEM-1', 'finished'); const a = w.tr.snapshot(w.pid).approvals; assert.equal(a.length, 1); assert(a[0].ready); assert.equal(a[0].passed, 2);
});
flow('Request change: from Todo and from Doing', 'hang', async (w) => {
  await w.begin(); await w.until(() => w.tr.db.get("SELECT 1 FROM sessions WHERE kind='execute' AND started=1"), 'running'); const a = w.t('DEM-1').id, b = w.t('DEM-2').id;
  w.tr.changeTask(b, 'Other words'); await w.until(() => w.tr.task(b).spec_version === 2, 'v2'); assert(w.calls().some((c) => /asked for this change/.test(c.prompt)));
  w.tr.changeTask(a, 'Return strings'); assert.equal(w.t('DEM-1').col, 'todo'); await w.until(() => w.tr.task(a).spec_version === 2 && w.t('DEM-1').col === 'finished', 'rebuilt'); assert.throws(() => w.tr.changeTask(a, ' '), /Describe/);
});
flow('Chat: replies, resumes, permission, board changes, stop, clear', '', async (w) => {
  await w.begin(); await col(w, 'DEM-1', 'finished'); const last = () => w.tr.chat(w.pid).messages.filter((m) => m.role === 'assistant').pop()?.text || '', idle = () => !w.tr.chat(w.pid).running;
  w.tr.sendChat(w.pid, 'hello'); w.tr.sendChat(w.pid, 'second'); await w.until(() => idle() && w.calls().filter((c) => /hello|second/.test(c.prompt)).length === 2, 'both sent'); assert.match(last(), /2 tasks/);
  const c = w.calls().filter((x) => /^(hello|second)$/.test(x.prompt)); assert.equal(c[0].sid, c[1].sid); assert(c[1].resume); assert.equal(c[0].cwd, w.repo); assert.match(c[0].args.join(' '), /Never approve or merge/);
  w.tr.sendChat(w.pid, 'need permission'); const q = await w.until(() => w.q('permission'), 'permission'); assert.equal(q.task_id, null); assert.match(q.content, /Create the tag/); w.tr.answer(q.id, 'Allow'); await w.until(() => idle() && /v1/.test(last()), 'tag');
  w.tr.sendChat(w.pid, 'change DEM-1'); await w.until(() => idle() && /Revising/.test(last()), 'change'); await w.until(() => w.tr.task(w.t('DEM-1').id).spec_version === 2, 'v2');
  w.tr.sendChat(w.pid, 'slow'); await w.until(() => !idle() && w.calls().some((x) => x.prompt === 'slow'), 'slow'); w.tr.stopChat(w.pid); await w.until(idle, 'stopped'); w.tr.clearChat(w.pid); assert.equal(w.tr.chat(w.pid).messages.length, 0);
  w.tr.sendChat(w.pid, 'fresh'); await w.until(() => idle() && last(), 'fresh'); const f = w.calls().find((x) => x.prompt === 'fresh'); assert(!f.resume); assert.notEqual(f.sid, c[0].sid);
});
test('No Vietnamese text is left in the app', () => { const path = require('path'), d = path.join(__dirname, '../src'); for (const f of fs.readdirSync(d, { recursive: true })) if (/\.(js|html|css)$/.test(f) && !/vendor|search\.js/.test(f)) assert(!/[\u00e0-\u01b0\u1ea0-\u1ef9]/i.test(fs.readFileSync(path.join(d, f), 'utf8')), f); });
flow('Unpushed commits are reported and can be pushed', '', async (w) => {
  await w.tr.start(); w.pid = await w.tr.addProject(w.repo); const bad = async () => (await w.tr.checkProject(w.pid)).filter((c) => !c.ok); assert.deepEqual(await bad(), []);
  w.sh(w.repo, 'git commit -q --allow-empty -m local'); const b = await bad(); assert.equal(b[0].act, 'push-main'); assert.match(b[0].fix, /1 commit that/); await w.tr.pushMain(w.pid); assert.deepEqual(await bad(), []);
});
flow('A conflict found on approval goes back to Claude, then can be approved', '', async (w) => {
  await w.begin(); await col(w, 'DEM-1', 'finished'); const id = w.t('DEM-1').id; await w.until(() => !w.tr.detail(id).active, 'session ends');
  const f = w.env.FAKE_GH_STATE + '.conflict'; fs.writeFileSync(f, ''); assert.deepEqual(await w.tr.accept(id), { conflict: true }); fs.rmSync(f); assert.equal(w.t('DEM-1').col, 'doing');
  await col(w, 'DEM-1', 'finished'); assert(w.calls().some((c) => /conflicts with main/.test(c.prompt))); assert.equal(await w.tr.accept(id), undefined); assert.equal(w.t('DEM-1').col, 'done');
});
flow('Images reach Claude in requests, chat and change requests', '', async (w) => {
  await w.tr.start(); w.pid = await w.tr.addProject(w.repo); const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(200, 1)]), add = (n) => w.tr.addImage(w.pid, n, new Uint8Array(png));
  assert.throws(() => w.tr.addImage(w.pid, 'a.pdf', Buffer.from('%PDF-1.4 and more')), /a\.pdf is not/); const gone = add('x.png'), gp = w.tr.db.get('SELECT path FROM attachments WHERE id=?', gone).path; w.tr.removeImage(gone); assert(!fs.existsSync(gp));
  const a = add('mock.png'); assert.match(w.tr.attachment(a), /^data:image\/png/); w.tr.addRequirement(w.pid, '', [a]); const p = w.tr.db.get('SELECT path FROM attachments WHERE id=?', a).path; const q = await w.until(() => w.q('question'), 'question');
  const c = w.calls()[0]; assert(c.prompt.includes(p)); assert.match(c.prompt, /Read tool/); assert.equal(c.args[c.args.indexOf('--add-dir') + 1], w.tr.attachDir(w.pid)); w.tr.removeImage(a); assert(fs.existsSync(p));
  w.tr.answer(q.id, 'Yes'); await col(w, 'DEM-1', 'finished'); assert.deepEqual(w.tr.detail(w.t('DEM-1').id).requirementImages, [a]); assert(w.calls().filter((x) => x.args.join(' ').includes('submit_review')).every((x) => x.prompt.includes(p))); assert(w.calls().some((x) => x.args.includes('--permission-prompt-tool') && x.prompt.includes(p)));
  const b = add('chat.png'); w.tr.sendChat(w.pid, '', [b]); await w.until(() => !w.tr.chat(w.pid).running && w.tr.chat(w.pid).messages.some((m) => m.role === 'assistant'), 'reply'); assert.deepEqual(w.tr.chat(w.pid).messages[0].images, [b]);
  const d = add('fix.png'), id = w.t('DEM-1').id; await w.until(() => !w.tr.detail(id).active, 'session ends'); w.tr.reject(id, 'wrong', 'Look', [d]); const dp = w.tr.db.get('SELECT path FROM attachments WHERE id=?', d).path; await w.until(() => w.calls().some((x) => x.prompt.includes(dp)), 'image in fix'); assert(!w.tr.detail(id).events.some((e) => e.text.includes(dp))); await col(w, 'DEM-1', 'finished');
  assert.throws(() => w.tr.sendChat(w.pid, 'x', [9999]), /missing/); w.tr.stop(); w.tr = w.make(); await w.tr.start(); assert.deepEqual(w.tr.chat(w.pid).messages[0].images, [b]);
});
