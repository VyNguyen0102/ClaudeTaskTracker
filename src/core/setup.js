'use strict';
// Setup steps the user can finish inside the app: Claude sign-in, GitHub sign-in, installing gh, creating a repo.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const crypto = require('node:crypto');
const path = require('node:path');
const { run, killTree } = require('./exec');
const clean = (s) => s.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(\x07|\x1b\\)|\r/g, '');
const HOSTS = { claude: /^https:\/\/(claude\.ai|claude\.com|platform\.claude\.com|console\.anthropic\.com)\/[^\s]+$/, github: /^https:\/\/github\.com\/login\/device\/?$/ };
const SECRET = /(^|\/)(\.env(\.(?!example$|sample$|template$)[^/]*)?|.*\.(pem|p12|pfx|p8|keystore|jks)|id_(rsa|dsa|ecdsa|ed25519)|credentials\.json|\.npmrc|\.netrc)$/i;

module.exports = {
  // ---------- Sign-in and install ----------
  startLogin(kind) {
    if (this.login && this.login.status === 'running') { if (this.login.kind === kind) return; throw new Error('Another step is running, finish or cancel it first'); }
    const plan = {
      claude: [this.claudeBin, ['auth', 'login']],
      github: [this.ghBin, ['auth', 'login', '--web', '--hostname', 'github.com', '--git-protocol', 'https', '--skip-ssh-key']],
    }[kind];
    if (kind === 'install-gh') { this.installGh(); return; }
    if (!plan) throw new Error('Not supported');
    const L = this.login = { kind, status: 'running', url: null, code: null, message: '' };
    const child = this.loginChild = spawn(plan[0], plan[1], { cwd: os.homedir(), detached: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...this.env, NO_COLOR: '1' } });
    child.stdin.on('error', () => {});
    let out = '';
    const read = (d) => {
      out = (out + clean(d)).slice(-20000);
      if (kind === 'github') {
        const c = /\b([A-Z0-9]{4}-[A-Z0-9]{4})\b/.exec(out), u = /https:\/\/github\.com\/login\/device\b/.exec(out);
        if (c && !L.code) { L.code = c[1]; child.stdin.write('\n'); }
        if ((u || L.code) && !L.url) { L.url = 'https://github.com/login/device'; this.emit('open-url', L.url); }
      } else if (kind === 'claude') {
        const u = /https:\/\/\S+(?=\s)/.exec(out); if (u && HOSTS.claude.test(u[0])) L.url = u[0]; // claude opens the browser itself
      }
      this.changed();
    };
    child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
    child.stdout.on('data', read); child.stderr.on('data', read);
    const timer = setTimeout(() => { L.message = 'Timed out, try again'; killTree(child); }, 900000);
    let ended = false;
    const end = async (code, err) => {
      if (ended) return; ended = true; clearTimeout(timer);
      if (this.closed || this.login !== L) return;
      this.loginChild = null;
      if (code === 0 && kind === 'github') await run(this.ghBin, ['auth', 'setup-git', '--hostname', 'github.com'], { env: this.env, timeout: 20000 });
      const ok = code === 0 && await this.signedIn(kind);
      if (this.closed || this.login !== L) return;
      L.status = ok ? 'ok' : 'error'; L.url = null; L.code = null;
      const last = out.trim().split('\n').filter(Boolean).pop() || '';
      L.message = ok ? '' : err ? (err.code === 'ENOENT' ? `Command not found: ${plan[0]}` : err.message) : L.message ? L.message : last.replace(/^Paste code here.*?>\s*/, '').replace(/https:\/\/\S+/g, '').slice(0, 400) || 'Sign-in did not finish';
      if (ok && kind === 'claude') this.retryAuthErrors();
      if (ok && kind === 'github') for (const p of this.db.all('SELECT id FROM projects')) this.retryRepoErrors(p.id);
      this.changed();
    };
    child.on('error', (e) => end(null, e)); child.on('close', (c) => end(c));
    this.changed();
  },
  // Downloads the official gh from GitHub and checks it against the SHA-256 published by GitHub CLI before use.
  async installGh() {
    const L = this.login = { kind: 'install-gh', status: 'running', url: null, code: null, message: 'Looking for the latest version' };
    this.changed();
    const alive = () => !this.closed && this.login === L, tmp = fs.mkdtempSync(path.join(this.dataDir, 'gh-'));
    let timer;
    const sh = async (cmd, args, timeout, fail) => { const r = await run(cmd, args, { env: this.env, timeout, onChild: (c) => { this.loginChild = c; } }); if (!alive()) throw new Error('Cancelled'); if (r.code) throw new Error(`${fail}: ${r.out.trim().split('\n').pop().slice(0, 300)}`); return r.stdout; };
    const get = (url, file, t = 60000) => sh('curl', ['-fsSL', '--connect-timeout', '20', '--speed-limit', '1000', '--speed-time', '30', '-o', file, url], t, 'Download failed, check your connection');
    try {
      const meta = path.join(tmp, 'latest.json'); await get(this.ghRelease, meta);
      const rel = JSON.parse(fs.readFileSync(meta, 'utf8')), official = this.ghRelease.startsWith('https://');
      const pick = (re) => { const a = (rel.assets || []).find((x) => re.test(x.name)); if (!a || (official && !a.browser_download_url.startsWith('https://github.com/cli/cli/releases/download/'))) throw new Error('No build found for this machine'); return a; };
      const zipA = pick(process.arch === 'arm64' ? /^gh_[\d.]+_macOS_arm64\.zip$/ : /^gh_[\d.]+_macOS_amd64\.zip$/), sums = pick(/^gh_[\d.]+_checksums\.txt$/);
      const zip = path.join(tmp, zipA.name), list = path.join(tmp, 'sums.txt'); await get(sums.browser_download_url, list);
      const show = () => { let n = 0; try { n = fs.statSync(zip).size; } catch {} L.message = `Downloading ${Math.min(100, Math.round((n / zipA.size) * 100))}% of ${(zipA.size / 1e6).toFixed(0)} MB`; this.changed(); };
      show(); timer = setInterval(show, 500); await get(zipA.browser_download_url, zip, 900000); clearInterval(timer);
      L.message = 'Verifying and installing'; this.changed();
      const want = (fs.readFileSync(list, 'utf8').split('\n').map((l) => l.trim().split(/\s+/)).find((x) => x[1] === zipA.name) || [])[0];
      if (!want || crypto.createHash('sha256').update(fs.readFileSync(zip)).digest('hex') !== want) throw new Error('The download does not match its checksum and was discarded. Try again.');
      await sh('unzip', ['-q', zip, '-d', tmp], 60000, 'Could not unpack');
      const src = path.join(tmp, zipA.name.replace(/\.zip$/, ''), 'bin', 'gh'), dir = path.join(this.dataDir, 'bin'), part = path.join(dir, 'gh.part');
      fs.mkdirSync(dir, { recursive: true }); fs.copyFileSync(src, part); fs.chmodSync(part, 0o755);
      await sh(part, ['--version'], 30000, 'GitHub CLI does not run on this machine'); fs.renameSync(part, path.join(dir, 'gh'));
      L.status = 'ok'; L.message = '';
    } catch (e) { if (alive()) { L.status = 'error'; L.message = e.message; } } finally {
      clearInterval(timer); this.loginChild = null; fs.rmSync(tmp, { recursive: true, force: true }); if (!this.closed) this.changed();
    }
  },
  sendLoginCode(text) {
    text = String(text || '').trim();
    if (!text || /[\r\n]/.test(text)) throw new Error('Paste the code from the sign-in page');
    if (!this.loginChild || this.login.kind !== 'claude') throw new Error('The sign-in session ended, try again');
    this.loginChild.stdin.write(text + '\n');
  },
  cancelLogin() { const c = this.loginChild; this.login = null; this.loginChild = null; if (c) killTree(c); this.changed(); },
  loginUrl() { const L = this.login; return L && L.url && HOSTS[L.kind] && HOSTS[L.kind].test(L.url) ? L.url : null; },
  async signedIn(kind) {
    const r = kind === 'claude' ? await run(this.claudeBin, ['auth', 'status'], { env: this.env, timeout: 20000 }) : await run(this.ghBin, ['auth', 'status', '--hostname', 'github.com'], { env: this.env, timeout: 20000 });
    return r.code === 0;
  },
  retryRepoErrors(id) { for (const t of this.db.all("SELECT id FROM tasks WHERE project_id=? AND (error LIKE 'Could not fetch branch%' OR error LIKE 'This project is not connected%')", id)) try { this.retry({ taskId: t.id }); } catch {} },
  retryAuthErrors() {
    const like = 'Claude Code is not signed in%';
    for (const t of this.db.all('SELECT id FROM tasks WHERE error LIKE ?', like)) try { this.retry({ taskId: t.id }); } catch {}
    for (const r of this.db.all('SELECT id FROM requirements WHERE error LIKE ?', like)) try { this.retry({ requirementId: r.id }); } catch {}
  },

  // ---------- Environment checks ----------
  async checkProject(id) {
    const p = this.project(id), out = [], o = { env: this.env, timeout: 20000 };
    const add = (name, ok, fix, act, label) => { out.push({ name, ok, fix: ok ? '' : fix, act: ok ? null : act, label }); return ok; };
    const [c, g] = await Promise.all([run(this.claudeBin, ['--version'], o), run(this.ghBin, ['--version'], o)]);
    if (add('Claude Code', c.code === 0, 'Claude Code is not installed.', 'get-claude', 'How to install'))
      add('Claude sign-in', await this.signedIn('claude'), 'Uses your Claude account.', 'login-claude', 'Sign in');
    let gh = false;
    if (g.code === 0) gh = add('GitHub sign-in', await this.signedIn('github'), 'Lets the app create and merge PRs.', 'login-github', 'Sign in');
    else add('GitHub CLI', false, 'The app downloads the official build from GitHub, about 16 MB.', 'install-gh', 'Install');
    const origin = (await this.isRepo(p.folder)) && (await this.git(p.folder, ['remote', 'get-url', 'origin'])).code === 0;
    if (!origin) add('GitHub repo', false, gh ? 'This folder is not connected to a GitHub repo.' : 'Available after you sign in to GitHub.', gh ? 'new-repo' : null, 'Create repo');
    else {
      add('GitHub repo', true);
      const b = await this.git(p.folder, ['ls-remote', '--heads', 'origin', p.main_branch], 30000);
      if (b.code) add(`Branch ${p.main_branch} on GitHub`, false, `Could not reach the repo: ${b.out.trim().split('\n').pop().slice(0, 200)}`, gh ? null : 'login-github', 'Sign in');
      else add(`Branch ${p.main_branch} on GitHub`, !!b.stdout.trim(), `GitHub does not have branch ${p.main_branch}.`, 'push-main', 'Push');
      const ahead = b.stdout.trim() ? (await this.git(p.folder, ['rev-list', '--count', `origin/${p.main_branch}..${p.main_branch}`])).stdout.trim() : '0';
      if (Number(ahead) > 0) add('Unpushed commits', false, `Your ${p.main_branch} has ${ahead} commit${ahead === '1' ? '' : 's'} that GitHub does not. New tasks start from GitHub.`, 'push-main', 'Push');
    }
    return out;
  },
  async isRepo(folder) { const r = await this.git(folder, ['rev-parse', '--show-toplevel']); return r.code === 0 && fs.realpathSync(r.stdout.trim()) === folder; },
  // Lists the files that would be uploaded without touching the user's folder.
  async previewRepo(id) {
    const p = this.project(id);
    const inner = await this.git(p.folder, ['rev-parse', '--show-toplevel']), repo = await this.isRepo(p.folder);
    if (inner.code === 0 && !repo) throw new Error(`This folder is inside another repo: ${inner.stdout.trim()}. Add that repo's root folder as the project instead.`);
    const commits = repo && (await this.git(p.folder, ['rev-parse', '--verify', '--quiet', 'HEAD'])).code === 0;
    let files;
    if (commits) files = (await this.git(p.folder, ['ls-tree', '-r', '--name-only', '-z', 'HEAD'])).stdout.split('\0').filter(Boolean);
    else {
      const tmp = fs.mkdtempSync(path.join(this.dataDir, 'git-'));
      try {
        const at = ['--git-dir', tmp, '--work-tree', p.folder];
        await this.git(p.folder, [...at, 'init', '-q']);
        files = (await this.git(p.folder, [...at, 'ls-files', '-z', '-o', '-c', '--exclude-standard'])).stdout.split('\0').filter((f) => f && !f.startsWith('.git/'));
      } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
    }
    return { name: p.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w.-]+/g, '-'), commits, count: files.length, files: files.slice(0, 200), secrets: files.filter((f) => SECRET.test(f)).slice(0, 20) };
  },
  createRepo(id, { name, isPrivate }) {
    return this.exclusive('repo' + id, async () => {
      if (!/^[\w.-]{1,100}$/.test(name || '')) throw new Error('Repo names can use letters, digits, dots, hyphens and underscores');
      const p = this.project(id), v = await this.previewRepo(id);
      if (v.secrets.length) throw new Error(`Some files may contain passwords or keys:\n${v.secrets.join('\n')}\nAdd them to .gitignore and try again.`);
      if (!v.count) throw new Error('The folder is empty, there is nothing to upload');
      const git = async (...a) => { const r = await this.git(p.folder, a, 180000); if (r.code) throw new Error(`git ${a[0]}: ${r.out.trim().slice(0, 600)}`); return r.stdout.trim(); };
      if (!(await this.isRepo(p.folder))) await git('init', '-b', p.main_branch);
      if (!v.commits) {
        if ((await this.git(p.folder, ['config', 'user.email'])).code) {
          const u = await run(this.ghBin, ['api', 'user', '--jq', '.login + " " + (.id|tostring)'], { env: this.env, timeout: 30000 });
          const [login, uid] = u.stdout.trim().split(' '); if (u.code || !uid) throw new Error('Could not read your GitHub account name for the commit');
          await git('config', 'user.name', login); await git('config', 'user.email', `${uid}+${login}@users.noreply.github.com`);
        }
        await git('add', '-A'); await git('commit', '-m', 'Initial commit');
      }
      const branch = await git('rev-parse', '--abbrev-ref', 'HEAD');
      if (branch === 'HEAD') throw new Error('The repo is not on a branch. Switch to the main branch and try again.');
      const r = await run(this.ghBin, ['repo', 'create', name, isPrivate === false ? '--public' : '--private', '--source', p.folder, '--remote', 'origin'], { cwd: p.folder, timeout: 300000, env: { ...this.env, GH_PROMPT_DISABLED: '1', NO_COLOR: '1' } });
      if (r.code) throw new Error(`Could not create the repo: ${r.out.trim().slice(0, 800)}`);
      this.db.update('projects', id, { main_branch: branch });
      const pushed = await this.pushRetry(p.folder, ['-u', 'origin', branch]);
      if (pushed.code) throw new Error(`The repo was created but the code was not pushed. Click "Push" in the banner to try again.\n${pushed.out.trim().slice(0, 400)}`); this.retryRepoErrors(id); this.changed();
    });
  },
  // GitHub often drops pushes to a brand-new repo or with a large pack: send it whole, retry, then fall back to HTTP/1.1.
  async pushRetry(cwd, args) {
    let r;
    for (const extra of [[], [], ['-c', 'http.version=HTTP/1.1'], ['-c', 'http.version=HTTP/1.1']]) {
      if (r) await new Promise((z) => setTimeout(z, this.retryDelay ?? 3000));
      r = await this.git(cwd, ['-c', 'http.postBuffer=524288000', ...extra, 'push', ...args], 300000);
      if (r.code === 0 || !/RPC failed|HTTP 401|hung up|unexpected disconnect|HTTP 5\d\d|error: 5\d\d|Could not resolve|timed out|Connection reset|Repository not found|repository '.*' not found/i.test(r.out)) break;
    }
    return r;
  },
  async pushMain(id) {
    const p = this.project(id), r = await this.pushRetry(p.folder, ['-u', 'origin', p.main_branch]);
    if (r.code) throw new Error(`Could not push branch ${p.main_branch}: ${r.out.trim().slice(0, 600)}`); this.retryRepoErrors(id); this.changed();
  },
};
