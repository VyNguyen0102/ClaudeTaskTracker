'use strict';
// Shared setup for the working crab tests: seeds a data dir and opens the real Electron app.
// Modelled on test/board-search/helpers.js.
const { _electron } = require('playwright'), path = require('path'), fs = require('fs'), os = require('os'), crypto = require('crypto');
const { openDb } = require('../../src/core/db');

const ROOT = path.join(__dirname, '..', '..'), fx = (f) => path.join(ROOT, 'test', 'fixtures', f);
const spec = (description) => JSON.stringify({ description, workflow: { needed: false, reason: 'x' }, criteria: [], testCases: [] });

function shotsDir() {
  const dir = process.env.CTT_EVIDENCE_DIR || path.join(os.tmpdir(), 'ctt-working-crab-shots');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

// tasks: [{ key, title, col, error?, question?: 'permission' | 'question', running? }]
// Todo tasks are put on hold so that no Claude session starts.
// running: seeds a queued execute session and a worktree folder, so the app starts fake-claude, which hangs.
function seed({ paused = false, tasks }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ctt-working-crab-'));
  const db = openDb(path.join(dir, 'tracker.db'));
  const at = new Date().toISOString(), folder = path.join(dir, 'demo');
  fs.mkdirSync(folder, { recursive: true });
  const project = db.insert('projects', { name: 'Demo', prefix: 'CTT', folder, paused: paused ? 1 : 0, next_no: tasks.length + 1 });
  const req = db.insert('requirements', { project_id: project, content: 'Seeded request', status: 'planned', created_at: at });
  const ids = {};
  let running = false;
  for (const t of tasks) {
    const row = { key: t.key, project_id: project, requirement_id: req, title: t.title, col: t.col, spec_version: 1, on_hold: t.col === 'todo' ? 1 : 0, error: t.error ?? null, updated_at: at };
    if (t.running) { row.worktree = path.join(dir, 'worktrees', t.key); row.branch = `task/${t.key.toLowerCase()}`; fs.mkdirSync(row.worktree, { recursive: true }); }
    const id = db.insert('tasks', row);
    db.insert('task_specs', { task_id: id, version: 1, spec: spec(t.running ? 'Add function add' : 'Sample'), locked_at: t.col === 'todo' ? null : at });
    // The app cancels open 'permission' requests on start (their Claude session is gone), so a permission
    // request is seeded as a test command request, the kind that survives a restart. Both read 'Needs permission'.
    if (t.question) db.insert('questions', { project_id: project, requirement_id: req, task_id: id, kind: t.question === 'permission' ? 'command' : 'question',content: t.question === 'permission' ? 'Allow npm audit?' : 'Which name?', options: JSON.stringify(t.question === 'permission' ? ['Allow', 'Deny'] : ['A', 'B']), payload: t.question === 'permission' ? JSON.stringify({ command: 'npm audit' }) : null, created_at: at });
    if (t.running) {
      running = true;
      db.insert('sessions', { claude_id: crypto.randomUUID(), token: crypto.randomBytes(16).toString('hex'), kind: 'execute', project_id: project, requirement_id: req, task_id: id, status: 'queued', prompt: 'Implement the task', start_version: 1, created_at: at });
    }
    ids[t.key] = id;
  }
  db.close();
  return { dir, project, ids, running };
}

// Opens the app and waits for a card in the given column.
async function launch(dir, col, { hang = false } = {}) {
  const env = { ...process.env, CTT_DATA_DIR: dir, CTT_CLAUDE_BIN: fx('fake-claude.js'), CTT_GH_BIN: fx('fake-gh.js'), CTT_NO_BROWSER: '1', FAKE_LOG: path.join(dir, 'fake.log'), FAKE_SDK_ROOT: ROOT };
  if (hang) env.FAKE_SCENARIO = 'hang';
  const app = await _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', ROOT], env });
  let page;
  for (let i = 0; i < 100 && !page; i++) { for (const w of app.windows()) if (w.url().endsWith('index.html')) page = w; if (!page) await new Promise((r) => setTimeout(r, 200)); }
  if (!page) throw new Error('The app window did not open');
  await page.locator(`.col.c-${col} .card[data-act=open]`).first().waitFor();
  return { app, page };
}

// Runs fn with a launched app and closes it afterwards.
async function withApp(opts, col, fn) {
  const s = seed(opts), { app, page } = await launch(s.dir, col, { hang: s.running });
  const out = shotsDir(), shot = (name) => page.screenshot({ path: path.join(out, name + '.png') });
  try { await fn({ ...s, app, page, shot }); } finally { await app.close(); }
}

const card = (page, key) => page.locator('.card[data-act=open]', { has: page.locator('.k', { hasText: new RegExp(`^${key}$`) }) });
const crabs = (root) => root.locator('[role=img][aria-label=Working]');
const workingChips = (root) => root.locator('.chip', { hasText: /^Working$/ });
const labelChip = (page, key, text) => card(page, key).locator('.chip', { hasText: new RegExp(`^${text}$`) });
// Counts crabs and Working chips inside a card, or on the whole board when key is omitted.
async function counts(page, key) {
  const root = key ? card(page, key) : page.locator('#main .board');
  return { crabs: await crabs(root).count(), chips: await workingChips(root).count() };
}
// Calls the app's API the same way its buttons do, then waits until S.data reflects the change.
async function apiCall(page, args, until, arg) {
  await page.evaluate((a) => api.call(...a), args);
  await page.waitForFunction(until, arg);
}
module.exports = { withApp, card, crabs, workingChips, labelChip, counts, apiCall };
