'use strict';
// Shared setup for the New request button tests: seeds a data dir and opens the real Electron app.
// Modelled on test/board-search/helpers.js.
const { _electron } = require('playwright'), path = require('path'), fs = require('fs'), os = require('os');
const { openDb } = require('../../src/core/db');

const ROOT = path.join(__dirname, '..', '..'), fx = (f) => path.join(ROOT, 'test', 'fixtures', f);
const SPEC = JSON.stringify({ description: 'Sample', workflow: { needed: false, reason: 'x' }, criteria: [], testCases: [] });

function shotsDir() {
  const dir = process.env.CTT_EVIDENCE_DIR || path.join(os.tmpdir(), 'ctt-new-request-button-shots');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

// tasks: [[key, title, col]]. Todo tasks are on hold so no Claude session starts for them.
// interviewing: adds a request that is still being clarified, so a request card shows in Todo.
function seedWith({ tasks = [], interviewing = false, paused = true }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ctt-new-request-button-'));
  const db = openDb(path.join(dir, 'tracker.db'));
  const at = new Date().toISOString(), folder = path.join(dir, 'demo');
  fs.mkdirSync(folder, { recursive: true });
  const project = db.insert('projects', { name: 'Demo', prefix: 'CTT', folder, paused: paused ? 1 : 0, next_no: tasks.length + 1 });
  const req = db.insert('requirements', { project_id: project, content: 'Seeded request', status: 'planned', created_at: at });
  if (interviewing) db.insert('requirements', { project_id: project, content: 'Seeded interview request', status: 'interviewing', created_at: at });
  for (const [key, title, col] of tasks) {
    const id = db.insert('tasks', { key, project_id: project, requirement_id: req, title, col, spec_version: 1, on_hold: col === 'todo' ? 1 : 0, updated_at: at });
    db.insert('task_specs', { task_id: id, version: 1, spec: SPEC, locked_at: col === 'todo' ? null : at });
  }
  db.close();
  return { dir, project };
}

const seeds = {
  // A project with nothing in it.
  empty: () => seedWith({}),
  // One task in each column.
  allColumns: () => seedWith({ tasks: [['CTT-1', 'Add login', 'todo'], ['CTT-2', 'Fix logout', 'doing'], ['CTT-3', 'Add search', 'finished'], ['CTT-4', 'Add sum', 'done']] }),
  // An 'interviewing' request card plus two Todo tasks.
  interviewing: () => seedWith({ interviewing: true, tasks: [['CTT-1', 'Add login', 'todo'], ['CTT-2', 'Fix logout', 'todo']] }),
  // 35 Todo tasks so the board scrolls.
  manyTodo: () => seedWith({ tasks: Array.from({ length: 35 }, (_, i) => [`CTT-${i + 1}`, `Todo task number ${i + 1}`, 'todo']) }),
  // Running project (not paused) so fake Claude answers a new request with a question.
  live: () => seedWith({ paused: false, tasks: [['CTT-1', 'Add login', 'todo']] }),
};

// Opens the app and waits for the board, not for a card, so an empty project works.
async function launch(dir, { height = 800 } = {}) {
  const app = await _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', ROOT],
    env: { ...process.env, CTT_DATA_DIR: dir, CTT_CLAUDE_BIN: fx('fake-claude.js'), CTT_GH_BIN: fx('fake-gh.js'), CTT_NO_BROWSER: '1', FAKE_LOG: path.join(dir, 'fake.log'), FAKE_SDK_ROOT: ROOT } });
  let page;
  for (let i = 0; i < 100 && !page; i++) { for (const w of app.windows()) if (w.url().endsWith('index.html')) page = w; if (!page) await new Promise((r) => setTimeout(r, 200)); }
  if (!page) throw new Error('The app window did not open');
  await app.evaluate(({ BrowserWindow }, h) => { for (const w of BrowserWindow.getAllWindows()) if (w.webContents.getURL().endsWith('index.html')) w.setSize(1360, h); }, height);
  await page.locator('#main .board section[data-col=todo]').waitFor();
  return { app, page };
}

// Runs fn with a launched app and closes it afterwards.
async function withApp(seedName, fn, opts) {
  const s = seeds[seedName](), { app, page } = await launch(s.dir, opts);
  const out = shotsDir(), shot = (name) => page.screenshot({ path: path.join(out, name + '.png') });
  try { await fn({ ...s, app, page, shot }); } finally { await app.close(); }
}

const newReqButtons = (root) => root.locator('button', { hasText: /^New request$/ });
const todoButton = (page) => newReqButtons(page.locator('section[data-col=todo]'));

// Button width and the Todo column content width (clientWidth minus left and right padding).
function widths(page) {
  return page.evaluate(() => {
    const col = document.querySelector('section[data-col=todo]'), b = col.querySelector('button[data-act=new-req]'), cs = getComputedStyle(col);
    return { button: b.getBoundingClientRect().width, content: col.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) };
  });
}
// True when the button is the element right after the Todo h2.
const firstAfterH2 = (page) => page.evaluate(() => {
  const h2 = document.querySelector('section[data-col=todo] > h2'), n = h2 && h2.nextElementSibling;
  return !!n && n.tagName === 'BUTTON' && n.textContent === 'New request';
});

module.exports = { withApp, newReqButtons, todoButton, widths, firstAfterH2 };
