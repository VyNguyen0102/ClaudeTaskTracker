'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), { execFileSync } = require('child_process');
const { Tracker } = require('../src/core/service');
const root = path.join(__dirname, '..'), PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(200, 1)]);
const sh = (cwd, s) => execFileSync('sh', ['-c', s], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
for (const f of ['fake-claude.js', 'fake-gh.js']) fs.chmodSync(path.join(__dirname, 'fixtures', f), 0o755);
function world(scenario = '') {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ctt-'))), repo = path.join(dir, 'demo'), bare = path.join(dir, 'origin.git');
  fs.mkdirSync(repo);
  sh(dir, 'git init -q --bare -b main origin.git');
  sh(repo, `git init -q -b main && git config user.name t && git config user.email t@t && echo '{"name":"demo","scripts":{"test":"node --test"}}' > package.json && git add . && git commit -qm init && git remote add origin "${bare}" && git push -q -u origin main && git remote set-head origin main`);
  if (scenario.includes('norepo')) { fs.rmSync(path.join(repo, '.git'), { recursive: true }); fs.rmSync(bare, { recursive: true }); sh(dir, 'git init -q --bare -b main origin.git'); }
  const env = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_COMMITTER_NAME: 't', GIT_CONFIG_COUNT: '2', GIT_CONFIG_KEY_0: 'user.email', GIT_CONFIG_VALUE_0: 't@t', GIT_CONFIG_KEY_1: 'user.name', GIT_CONFIG_VALUE_1: 't', FAKE_GH_STATE: path.join(dir, 'gh.json'), FAKE_ORIGIN: bare, FAKE_LOG: path.join(dir, 'claude.log'), FAKE_SDK_ROOT: root, FAKE_SCENARIO: scenario };
  delete env.NODE_TEST_CONTEXT;
  const make = () => new Tracker({ dataDir: path.join(dir, 'data'), env, renderTerminal: async () => PNG, claudeBin: path.join(__dirname, 'fixtures/fake-claude.js'), ghBin: path.join(__dirname, 'fixtures/fake-gh.js') });
  const w = { dir, repo, bare, env, make, tr: make(), sh, calls: () => fs.readFileSync(env.FAKE_LOG, 'utf8').trim().split('\n').map((l) => JSON.parse(l)), tools: () => fs.readFileSync(env.FAKE_LOG + '.tools', 'utf8') };
  w.until = async (f, what = f, ms = 40000) => { const end = Date.now() + ms; for (;;) { const r = f(); if (r) return r; if (Date.now() > end) { let l = ''; try { l = w.tools().slice(-3000); } catch {} throw new Error(`Timed out waiting for: ${what}\n${JSON.stringify(w.tr.db.all('SELECT key,col,error,need_refine FROM tasks'))}\n${JSON.stringify(w.tr.db.all('SELECT kind,status,error FROM sessions'))}\n${l}`); } await new Promise((r2) => setTimeout(r2, 40)); } };
  w.q = (kind) => w.tr.snapshot(w.pid).questions.find((x) => !kind || x.kind === kind);
  w.t = (key) => w.tr.snapshot(w.pid).tasks.find((x) => x.key === key);
  w.begin = async () => { await w.tr.start(); w.pid = await w.tr.addProject(repo); w.tr.addRequirement(w.pid, 'Add add and subtract functions'); const q = await w.until(() => w.q('question'), 'question(s)'); w.tr.answer(q.id, 'Yes'); };
  w.end = () => { w.tr.stop(); };
  return w;
}
module.exports = { world };
