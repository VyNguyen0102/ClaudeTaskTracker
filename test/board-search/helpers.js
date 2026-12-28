'use strict';
// Shared setup for the board search tests: seeds a data dir and opens the real Electron app.
const { _electron } = require('playwright'), path = require('path'), fs = require('fs'), os = require('os');
const { openDb } = require('../../src/core/db');

const ROOT = path.join(__dirname, '..', '..'), fx = (f) => path.join(ROOT, 'test', 'fixtures', f);
const SPEC = JSON.stringify({ description: 'Sample', workflow: { needed: false, reason: 'x' }, criteria: [], testCases: [] });

function shotsDir() {
  const dir = process.env.CTT_EVIDENCE_DIR || path.join(os.tmpdir(), 'ctt-board-search-shots');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function addProject(db, root, name, prefix, tasks) {
  const at = new Date().toISOString(), folder = path.join(root, prefix.toLowerCase());
  fs.mkdirSync(folder, { recursive: true });
  const project = db.insert('projects', { name, prefix, folder, paused: 1, next_no: tasks.length + 1 });
  const req = db.insert('requirements', { project_id: project, content: 'Seeded request', status: 'planned', created_at: at });
  const ids = {};
  for (const [key, title, col] of tasks) {
    const id = db.insert('tasks', { key, project_id: project, requirement_id: req, title, col, spec_version: 1, updated_at: at });
    db.insert('task_specs', { task_id: id, version: 1, spec: SPEC });
    ids[key] = id;
  }
  return { project, ids };
}

// Seeds project A (and B, chat when asked) and returns the ids.
function seed({ withB = false, withChat = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ctt-board-search-'));
  const db = openDb(path.join(dir, 'tracker.db'));
  const a = addProject(db, dir, 'Demo A', 'CTT', [['CTT-1', 'Đăng nhập GitHub', 'todo'], ['CTT-2', 'Thêm hàm cộng', 'todo'], ['CTT-3', 'Sửa lỗi đăng xuất', 'doing']]);
  const b = withB ? addProject(db, dir, 'Demo B', 'BBB', [['BBB-1', 'Task of B', 'finished']]) : null;
  if (withChat) db.insert('chat_messages', { project_id: a.project, role: 'assistant', text: 'Seeded reply', delivered: 1, created_at: new Date().toISOString() });
  db.close();
  return { dir, a, b };
}

async function launch(dir) {
  const app = await _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', ROOT],
    env: { ...process.env, CTT_DATA_DIR: dir, CTT_CLAUDE_BIN: fx('fake-claude.js'), CTT_GH_BIN: fx('fake-gh.js'), CTT_NO_BROWSER: '1' } });
  let page;
  for (let i = 0; i < 100 && !page; i++) { for (const w of app.windows()) if (w.url().endsWith('index.html')) page = w; if (!page) await new Promise((r) => setTimeout(r, 200)); }
  if (!page) throw new Error('The app window did not open');
  await page.locator('.col.c-todo .card[data-act=open]').first().waitFor();
  return { app, page };
}

// Runs fn with a launched app and closes it afterwards.
async function withApp(opts, fn) {
  const s = seed(opts), { app, page } = await launch(s.dir);
  const out = shotsDir(), shot = (name) => page.screenshot({ path: path.join(out, name + '.png') });
  try { await fn({ ...s, app, page, shot }); } finally { await app.close(); }
}

const keys = (page) => page.locator('.card[data-act=open] .k').allTextContents();
const count = (page, col) => page.locator(`.col.c-${col} h2 b`).textContent();
const search = (page) => page.getByRole('searchbox', { name: 'Search tasks' });
const card = (page, key) => page.locator('.card[data-act=open]', { has: page.locator('.k', { hasText: new RegExp(`^${key}$`) }) });
// Waits until the board shows exactly these task keys.
async function waitKeys(page, want) {
  await page.waitForFunction((w) => JSON.stringify([...document.querySelectorAll('#main .card[data-act=open] .k')].map((x) => x.textContent)) === JSON.stringify(w), want);
}

// Simulates an IME (Telex, VNI): keyboard.type skips composition events, so dispatch them by hand.
// Starts a composition in the element matched by sel, keeps it in window[name] and sets the value.
function imeStart(page, sel, name, value) {
  return page.evaluate(([sel, name, value]) => {
    const el = document.querySelector(sel); el.focus(); window[name] = el;
    el.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true, data: '' }));
    el.value = value;
    el.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true, data: value }));
  }, [sel, name, value]);
}
function imeEnd(page, name, value) {
  return page.evaluate(([name, value]) => {
    const el = window[name];
    el.value = value;
    el.dispatchEvent(new InputEvent('input', { bubbles: true, isComposing: true, data: value }));
    el.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: value }));
  }, [name, value]);
}
// Puts a task on hold in the background and waits until the app has the new data.
async function holdInBackground(page, id) {
  await page.evaluate((id) => api.call('hold', id, true), id);
  await page.waitForFunction((id) => S.data.tasks.some((t) => t.id === id && t.label.text === 'Hold'), id);
}
const hasHold = (page, key) => card(page, key).locator('.chip', { hasText: /^Hold$/ }).count().then((n) => n > 0);

module.exports = { withApp, keys, count, search, card, waitKeys, imeStart, imeEnd, holdInBackground, hasHold };
