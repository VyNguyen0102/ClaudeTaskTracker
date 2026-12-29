'use strict';
// Shared setup for the Close, Show closed and Reopen tests: seeds a paused project and opens the real Electron app.
// The project stays paused (paused: 1) so fake claude never turns an interviewing request into tasks.
const { _electron } = require('playwright'), path = require('path'), fs = require('fs'), os = require('os');
const { openDb } = require('../../src/core/db');

const ROOT = path.join(__dirname, '..', '..'), fx = (f) => path.join(ROOT, 'test', 'fixtures', f);
const SPEC = JSON.stringify({ description: 'Sample', workflow: { needed: false, reason: 'x' }, criteria: [], testCases: [] });

function shotsDir() {
  const dir = process.env.CTT_EVIDENCE_DIR || path.join(os.tmpdir(), 'ctt-close-todo-ui-shots');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

// tasks: [{ key, title, col, closed_at }], requests: [{ content, status, error, closed_at }]
function seed({ tasks = [], requests = [] }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ctt-close-todo-ui-'));
  const db = openDb(path.join(dir, 'tracker.db')), at = new Date().toISOString(), folder = path.join(dir, 'demo');
  fs.mkdirSync(folder, { recursive: true });
  const project = db.insert('projects', { name: 'Demo', prefix: 'CTT', folder, paused: 1, next_no: tasks.length + 1 });
  const parent = db.insert('requirements', { project_id: project, content: 'Seeded request', status: 'planned', created_at: at });
  const ids = {}, reqs = [];
  for (const t of tasks) {
    const id = db.insert('tasks', { key: t.key, project_id: project, requirement_id: parent, title: t.title, col: t.col || 'todo', spec_version: 1, closed_at: t.closed_at || null, updated_at: at });
    db.insert('task_specs', { task_id: id, version: 1, spec: SPEC });
    ids[t.key] = id;
  }
  for (const r of requests) reqs.push(db.insert('requirements', { project_id: project, content: r.content, status: r.status || 'interviewing', error: r.error || null, closed_at: r.closed_at || null, created_at: at }));
  db.close();
  return { dir, project, ids, reqs };
}

async function launch(dir) {
  const app = await _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', ROOT],
    env: { ...process.env, CTT_DATA_DIR: dir, CTT_CLAUDE_BIN: fx('fake-claude.js'), CTT_GH_BIN: fx('fake-gh.js'), CTT_NO_BROWSER: '1' } });
  let page;
  for (let i = 0; i < 100 && !page; i++) { for (const w of app.windows()) if (w.url().endsWith('index.html')) page = w; if (!page) await new Promise((r) => setTimeout(r, 200)); }
  if (!page) throw new Error('The app window did not open');
  await page.locator('.col.c-todo .newreq').waitFor();
  return { app, page };
}

// Runs fn with a launched app and closes it afterwards.
async function withApp(opts, fn) {
  const s = seed(opts), { app, page } = await launch(s.dir);
  const out = shotsDir(), shot = (name) => page.screenshot({ path: path.join(out, name + '.png') });
  try { await fn({ ...s, app, page, shot }); } finally { await app.close(); }
}

const ago = (min) => new Date(Date.now() - min * 60000).toISOString();
const card = (page, key) => page.locator('.card[data-act=open]', { has: page.locator('.k', { hasText: new RegExp(`^${key}$`) }) });
const keys = (page, col) => page.locator(`.col.c-${col} .card[data-act=open] .k`).allTextContents();
const count = (page, col) => page.locator(`.col.c-${col} h2 b`).textContent();
const reqCards = (page) => page.locator('.col.c-todo .card.req');
const toggle = (page) => page.locator('.col.c-todo [data-act=toggle-closed]');
const closedItems = (page) => page.locator('.col.c-todo .closed-list .closed-item');
const toast = (page) => page.locator('#toast.on');
// Opens a task's detail panel and waits for its actions.
// An open panel can cover the card, so it is closed with Escape first.
async function openTask(page, key) {
  if (await page.locator('#drawer:not([hidden])').count()) { await page.keyboard.press('Escape'); await page.locator('#drawer').waitFor({ state: 'hidden' }); }
  await card(page, key).click();
  await page.locator('#drawer:not([hidden]) .dh .lbl', { hasText: new RegExp(`^${key}$`) }).waitFor();
}
// The closed list as "key|title" rows, in screen order.
const closedRows = (page) => closedItems(page).evaluateAll((l) => l.map((x) => `${x.querySelector('.k').textContent}|${x.querySelector('.t').textContent}`));

module.exports = { withApp, ago, card, keys, count, reqCards, toggle, closedItems, closedRows, toast, openTask };
