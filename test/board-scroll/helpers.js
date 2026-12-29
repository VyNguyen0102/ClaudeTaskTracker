'use strict';
// Shared setup for the board scroll tests: seeds a data dir with many cards and opens the real Electron app.
const { _electron } = require('playwright'), path = require('path'), fs = require('fs'), os = require('os');
const { openDb } = require('../../src/core/db');

const ROOT = path.join(__dirname, '..', '..'), fx = (f) => path.join(ROOT, 'test', 'fixtures', f);
const SPEC = JSON.stringify({ description: 'Sample', workflow: { needed: false, reason: 'x' }, criteria: [], testCases: [] });
const COLS = ['todo', 'doing', 'finished', 'done'];

function shotsDir() {
  const dir = process.env.CTT_EVIDENCE_DIR || path.join(os.tmpdir(), 'ctt-board-scroll-shots');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

// Default: 1 card in Todo, 1 in Finished, 25 in Done, Doing empty.
const MANY = { todo: 1, doing: 0, finished: 1, done: 25 };

function seed(counts = MANY) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ctt-board-scroll-'));
  const db = openDb(path.join(dir, 'tracker.db')), at = new Date().toISOString(), folder = path.join(dir, 'demo');
  fs.mkdirSync(folder, { recursive: true });
  const tasks = COLS.flatMap((c) => Array.from({ length: counts[c] || 0 }, (_, i) => [c, `${c} task ${i + 1}`]));
  const project = db.insert('projects', { name: 'Demo', prefix: 'DEM', folder, paused: 1, next_no: tasks.length + 1 });
  const req = db.insert('requirements', { project_id: project, content: 'Seeded request', status: 'planned', created_at: at });
  const ids = {};
  tasks.forEach(([col, title], i) => {
    const key = `DEM-${i + 1}`;
    const id = db.insert('tasks', { key, project_id: project, requirement_id: req, title, col, spec_version: 1, updated_at: at });
    db.insert('task_specs', { task_id: id, version: 1, spec: SPEC });
    ids[key] = id; ids[col] = ids[col] || id;
  });
  db.close();
  return { dir, project, ids };
}

async function launch(dir, width, height) {
  const app = await _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', ROOT],
    env: { ...process.env, CTT_DATA_DIR: dir, CTT_CLAUDE_BIN: fx('fake-claude.js'), CTT_GH_BIN: fx('fake-gh.js'), CTT_NO_BROWSER: '1' } });
  let page;
  for (let i = 0; i < 100 && !page; i++) { for (const w of app.windows()) if (w.url().endsWith('index.html')) page = w; if (!page) await new Promise((r) => setTimeout(r, 200)); }
  if (!page) throw new Error('The app window did not open');
  await app.evaluate(({ BrowserWindow }, [w, h]) => { const win = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().endsWith('index.html')); win.setMinimumSize(400, 400); win.setContentSize(w, h); }, [width, height]);
  await page.waitForFunction(([w, h]) => innerWidth === w && innerHeight === h, [width, height]);
  await page.locator('#main .board .col.c-done').waitFor();
  // The environment checks add a banner; wait until they are back so the layout is stable.
  await page.waitForFunction(() => S.project && S.checks[S.project]);
  await page.waitForTimeout(300);
  return { app, page };
}

// Runs fn with a launched app and closes it afterwards.
async function withApp({ counts = MANY, width = 1280, height = 800, chat = false } = {}, fn) {
  const s = seed(counts), { app, page } = await launch(s.dir, width, height);
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  const out = shotsDir(), shot = (name) => page.screenshot({ path: path.join(out, name + '.png') });
  try {
    if (chat) { await page.getByRole('button', { name: 'Chat', exact: true }).click(); await page.waitForFunction(() => document.querySelector('#app').classList.contains('chatting')); await page.waitForTimeout(200); }
    await fn({ ...s, app, page, shot });
    if (errs.length) throw new Error('Page errors: ' + errs.join('\n'));
  } finally { await app.close(); }
}

// Scroll and position of the board and every column.
const state = (page) => page.evaluate(() => {
  const b = document.querySelector('#main .board'), r = (e) => e.getBoundingClientRect();
  const cols = {};
  for (const c of document.querySelectorAll('#main .board .col')) cols[c.dataset.col] = { top: r(c).top, bottom: r(c).bottom, scrollTop: c.scrollTop, scrollHeight: c.scrollHeight, clientHeight: c.clientHeight };
  return { board: { scrollTop: b.scrollTop, scrollLeft: b.scrollLeft, scrollWidth: b.scrollWidth, clientWidth: b.clientWidth }, cols, innerHeight };
});

// Moves the mouse over the middle of a column, turns the wheel and waits until scrolling settles.
async function wheel(page, col, dy) {
  const sel = `#main .col.c-${col}`;
  await page.locator(sel).evaluate((e) => e.scrollIntoView({ inline: 'nearest', block: 'nearest' }));
  const box = await page.locator(sel).boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (let left = dy; left > 0; left -= 100) { await page.mouse.wheel(0, Math.min(100, left)); await page.waitForTimeout(30); }
  let last = -1;
  for (let i = 0; i < 40; i++) {
    await page.waitForTimeout(100);
    const now = await page.evaluate(() => JSON.stringify([...document.querySelectorAll('#main .board, #main .col')].map((x) => x.scrollTop)));
    if (now === last) break;
    last = now;
  }
}

module.exports = { withApp, state, wheel, COLS };
