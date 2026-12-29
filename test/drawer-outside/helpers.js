'use strict';
// Shared setup for the drawer outside-click tests: seeds a data dir and opens the real Electron app.
// Modelled on test/working-crab/helpers.js.
const { _electron } = require('playwright'), path = require('path'), fs = require('fs'), os = require('os');
const assert = require('assert');
const { openDb } = require('../../src/core/db');

const ROOT = path.join(__dirname, '..', '..'), fx = (f) => path.join(ROOT, 'test', 'fixtures', f);
const SPEC = JSON.stringify({ description: 'Sample', workflow: { needed: false, reason: 'x' }, criteria: [], testCases: [] });
const TASKS = [{ key: 'CTT-1', title: 'Fix sign-out' }, { key: 'CTT-2', title: 'Add dark mode' }];
// A tiny valid PNG for the image viewer test.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

function shotsDir() {
  const dir = process.env.CTT_EVIDENCE_DIR || path.join(os.tmpdir(), 'ctt-drawer-outside-shots');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

// Two Todo tasks on hold, so no Claude session starts.
function seed() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ctt-drawer-outside-'));
  const db = openDb(path.join(dir, 'tracker.db'));
  const at = new Date().toISOString(), folder = path.join(dir, 'demo');
  fs.mkdirSync(folder, { recursive: true });
  const project = db.insert('projects', { name: 'Demo', prefix: 'CTT', folder, paused: 0, next_no: TASKS.length + 1 });
  const req = db.insert('requirements', { project_id: project, content: 'Seeded request', status: 'planned', created_at: at });
  const ids = {};
  for (const t of TASKS) {
    const id = db.insert('tasks', { key: t.key, project_id: project, requirement_id: req, title: t.title, col: 'todo', spec_version: 1, on_hold: 1, updated_at: at });
    db.insert('task_specs', { task_id: id, version: 1, spec: SPEC });
    ids[t.key] = id;
  }
  db.close();
  return { dir, project, ids };
}

async function launch(dir, width, height) {
  const app = await _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', ROOT],
    env: { ...process.env, CTT_DATA_DIR: dir, CTT_CLAUDE_BIN: fx('fake-claude.js'), CTT_GH_BIN: fx('fake-gh.js'), CTT_NO_BROWSER: '1', FAKE_LOG: path.join(dir, 'fake.log'), FAKE_SDK_ROOT: ROOT } });
  let page;
  for (let i = 0; i < 100 && !page; i++) { for (const w of app.windows()) if (w.url().endsWith('index.html')) page = w; if (!page) await new Promise((r) => setTimeout(r, 200)); }
  if (!page) throw new Error('The app window did not open');
  await app.evaluate(({ BrowserWindow }, [w, h]) => { const win = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().endsWith('index.html')); win.setMinimumSize(400, 400); win.setContentSize(w, h); }, [width, height]);
  await page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, [width, height]);
  await page.locator('.col.c-todo .card[data-act=open]').first().waitFor();
  await page.waitForFunction(() => S.project && S.checks[S.project]);
  await page.waitForTimeout(300);
  return { app, page };
}

// Runs fn with a launched app, the detail of `open` showing, and closes the app afterwards.
async function withApp({ width = 1800, height = 900, open = 'CTT-1', chat = false } = {}, fn) {
  const s = seed(), { app, page } = await launch(s.dir, width, height);
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  const out = shotsDir(), shot = (name) => page.screenshot({ path: path.join(out, name + '.png') });
  try {
    if (chat) { await page.getByRole('button', { name: 'Chat', exact: true }).click(); await page.locator('#chat textarea').waitFor(); }
    if (open) await openDetail(page, open);
    await fn({ ...s, app, page, shot });
    if (errs.length) throw new Error('Page errors: ' + errs.join('\n'));
  } finally { await app.close(); }
}

const card = (page, key) => page.locator('.card[data-act=open]', { has: page.locator('.k', { hasText: new RegExp(`^${key}$`) }) });
const title = (key) => TASKS.find((t) => t.key === key).title;

// Clicks the card and waits until the panel shows that task.
async function openDetail(page, key) {
  await card(page, key).click();
  await expectOpen(page, key);
}

async function expectOpen(page, key) {
  await page.waitForFunction((k) => { const d = document.querySelector('#drawer'); return !d.hidden && d.querySelector('.dh .lbl')?.textContent === k; }, key, { timeout: 5000 });
  const st = await drawerState(page);
  assert.equal(st.hidden, false);
  assert.equal(st.key, key);
  assert.equal(st.title, title(key));
}

async function expectClosed(page) {
  await page.waitForFunction(() => document.querySelector('#drawer').hidden, null, { timeout: 5000 });
  const st = await drawerState(page);
  assert.equal(st.hidden, true);
  assert.equal(st.task, null);
}

const drawerState = (page) => page.evaluate(() => {
  const d = document.querySelector('#drawer');
  return { hidden: d.hidden, task: S.task, key: d.querySelector('.dh .lbl')?.textContent ?? null, title: d.querySelector('.dh h2')?.textContent ?? null };
});

// A point in the Todo column below the cards, checked to be outside the panel.
async function emptyTodoSpot(page) {
  const p = await page.evaluate(() => {
    const c = document.querySelector('#main .col.c-todo').getBoundingClientRect();
    const cards = [...document.querySelectorAll('#main .col.c-todo .card')].map((x) => x.getBoundingClientRect().bottom);
    return { x: c.left + c.width / 2, y: Math.max(...cards) + 60, colBottom: c.bottom, drawerLeft: document.querySelector('#drawer').getBoundingClientRect().left };
  });
  assert.ok(p.y < p.colBottom - 10, 'there is empty space below the cards');
  assert.ok(p.x < p.drawerLeft || p.drawerLeft === 0, 'the spot is outside the panel');
  const hit = await page.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return !!e.closest('.col.c-todo') && !e.closest('.card, #drawer'); }, [p.x, p.y]);
  assert.ok(hit, 'the spot is empty Todo column space');
  return { x: p.x, y: p.y };
}

// Same as the app's onChanged path: runs a full refresh and render.
const boardRefresh = (page) => page.evaluate(() => refresh());

module.exports = { withApp, card, openDetail, expectOpen, expectClosed, drawerState, emptyTodoSpot, boardRefresh, PNG };
