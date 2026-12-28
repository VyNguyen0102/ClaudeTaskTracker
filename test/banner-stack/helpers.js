'use strict';
// Shared setup for the banner stack tests: a real git repo with a bare origin, fake Claude and gh, and the real Electron window.
const { _electron } = require('playwright'), path = require('path'), fs = require('fs'), os = require('os');
const { openDb } = require('../../src/core/db');
const { world } = require('../helpers');

const ROOT = path.join(__dirname, '..', '..'), fx = (f) => path.join(ROOT, 'test', 'fixtures', f);
const SPEC = JSON.stringify({ description: 'Sample', workflow: { needed: false, reason: 'x' }, criteria: [], testCases: [] });

function shotsDir() {
  const dir = process.env.CTT_EVIDENCE_DIR || path.join(os.tmpdir(), 'ctt-banner-stack-shots');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

// tasks: [[title, col], ...]. A paused project never starts sessions on its own; chat still works.
function seed({ scenario = '', paused = 1, tasks = [], unpushed = false }) {
  const w = world(scenario), data = path.join(w.dir, 'ui');
  fs.mkdirSync(data, { recursive: true });
  if (unpushed) w.sh(w.repo, 'git commit -q --allow-empty -m local');
  const db = openDb(path.join(data, 'tracker.db')), at = new Date().toISOString();
  const pid = db.insert('projects', { name: 'Demo', prefix: 'DEM', folder: w.repo, paused, next_no: tasks.length + 1 });
  if (tasks.length) {
    const req = db.insert('requirements', { project_id: pid, content: 'Seeded request', status: 'planned', created_at: at });
    tasks.forEach(([title, col], i) => {
      const id = db.insert('tasks', { key: `DEM-${i + 1}`, project_id: pid, requirement_id: req, title, col, spec_version: 1, updated_at: at });
      db.insert('task_specs', { task_id: id, version: 1, spec: SPEC });
    });
  }
  db.close();
  return { w, data, pid };
}

async function launch(w, data) {
  const app = await _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', ROOT],
    env: { ...w.env, CTT_DATA_DIR: data, CTT_CLAUDE_BIN: fx('fake-claude.js'), CTT_GH_BIN: fx('fake-gh.js'), CTT_NO_BROWSER: '1' } });
  let page;
  for (let i = 0; i < 100 && !page; i++) { for (const x of app.windows()) if (x.url().endsWith('index.html')) page = x; if (!page) await new Promise((r) => setTimeout(r, 200)); }
  if (!page) throw new Error('The app window did not open');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().endsWith('index.html')).setContentSize(1280, 800));
  await page.waitForFunction(() => innerWidth === 1280 && innerHeight === 800);
  await page.locator('#main .board').waitFor();
  // The environment checks run once per project; wait until they are back.
  await page.waitForFunction(() => S.project && S.checks[S.project]);
  return { app, page };
}

// Runs fn with a launched app and closes it afterwards.
async function withApp(opts, fn) {
  const s = seed(opts), { app, page } = await launch(s.w, s.data);
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  const out = shotsDir(), shot = (name) => page.screenshot({ path: path.join(out, name + '.png') });
  try { await fn({ ...s, app, page, shot }); if (errs.length) throw new Error('Page errors: ' + errs.join('\n')); } finally { await app.close(); s.w.end(); }
}

const stack = (page) => page.locator('#banners .banner');
const order = (page) => stack(page).evaluateAll((l) => l.map((x) => x.dataset.key));
const box = (page, sel) => page.locator(sel).first().evaluate((e) => { const r = e.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height }; });
// Fake Claude asks to run "git tag v1" when a chat message mentions a permission.
async function askPermission(page, pid) {
  await page.evaluate((id) => api.call('sendChat', id, 'Ask for permission'), pid);
  await page.locator('#banners .banner[data-key^="perm:"]').waitFor({ timeout: 40000 });
}
// Fake Claude asks one question with a suggestion during the interview of a new request.
async function askQuestion(page, pid, text = 'Add a greeting') {
  await page.evaluate(([id, t]) => api.call('addRequirement', id, t), [pid, text]);
}
// Makes the "Unpushed commits" check fail and runs the checks again.
async function makeUnpushed(page, w) {
  w.sh(w.repo, 'git commit -q --allow-empty -m local');
  await page.evaluate(() => check());
  await page.locator('#banners .banner[data-key=setup]').waitFor({ timeout: 20000 });
}

module.exports = { withApp, stack, order, box, askPermission, askQuestion, makeUnpushed };
