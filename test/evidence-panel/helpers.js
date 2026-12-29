'use strict';
// Shared setup for the evidence panel tests: seeds a Finished task with evidence images and opens the real app.
// Modelled on test/evidence-arrows/helpers.js.
const { _electron } = require('playwright'), path = require('path'), fs = require('fs'), os = require('os'), zlib = require('zlib'), crypto = require('crypto');
const { openDb } = require('../../src/core/db');

const ROOT = path.join(__dirname, '..', '..'), fx = (f) => path.join(ROOT, 'test', 'fixtures', f);
const SHA = 'a'.repeat(40), REGRESSION = '__regression';

function png(w, h, [r, g, b]) {
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td)); return Buffer.concat([len, td, crc]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1) + 1 + x * 3, k = y > h * 0.4 && y < h * 0.6 ? 0.5 : 1; raw[o] = r * k; raw[o + 1] = g * k; raw[o + 2] = b * k; }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const COLORS = [[220, 60, 60], [60, 160, 80], [60, 100, 220], [200, 140, 40]];

function shotsDir() {
  const dir = process.env.CTT_EVIDENCE_DIR || path.join(os.tmpdir(), 'ctt-evidence-panel-shots');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

const ac = (id, given, when, then) => ({ id, given: given || `${id} given text`, when: when || `${id} when text`, then: then || `${id} then text` });
const tc = (id, criteria, extra = {}) => ({ id, title: `Title of ${id}`, criteria, precondition: 'x', steps: 'x', expected: `Expected of ${id}`, command: 'node x.js', evidenceType: 'ui', manualReason: '', ...extra });

// A Finished task. Each test case gets one passed run with one image (all images are 1200x800).
// `regression`: true or false adds a Project tests run with that result and one image.
// `attachment`: the request gets one attached image.
function seed({ criteria = [], testCases = [], regression, attachment = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ctt-evidence-panel-'));
  const db = openDb(path.join(dir, 'tracker.db'));
  const at = new Date().toISOString(), folder = path.join(dir, 'demo'), ev = path.join(dir, 'evidence');
  fs.mkdirSync(folder, { recursive: true }); fs.mkdirSync(ev, { recursive: true });
  const project = db.insert('projects', { name: 'Demo', prefix: 'CTT', folder, paused: 0, next_no: 2 });
  let images = [];
  if (attachment) { const f = path.join(dir, 'att.png'); fs.writeFileSync(f, png(200, 120, [240, 180, 40])); images = [db.insert('attachments', { project_id: project, name: 'att.png', path: f, created_at: at })]; }
  const req = db.insert('requirements', { project_id: project, content: 'Seeded request', images: JSON.stringify(images), status: 'planned', created_at: at });
  const spec = { description: 'Sample', workflow: { needed: false, reason: 'x', mermaid: '' }, criteria, testCases };
  const task = db.insert('tasks', { key: 'CTT-1', project_id: project, requirement_id: req, title: 'Show evidence', col: 'finished', spec_version: 1, on_hold: 0, head_sha: SHA, updated_at: at });
  db.insert('task_specs', { task_id: task, version: 1, spec: JSON.stringify(spec) });
  const runs = testCases.map((t) => [t.id, true]);
  if (regression !== undefined) runs.push([REGRESSION, regression]);
  const ids = {};
  runs.forEach(([id, passed], n) => {
    const run = db.insert('test_runs', { task_id: task, tc_id: id, spec_version: 1, commit_sha: SHA, passed: passed ? 1 : 0, actual: passed ? 'Passed' : 'Failed', exit_code: passed ? 0 : 1, source: 'app', created_at: at });
    const b = png(1200, 800, COLORS[n % COLORS.length]), f = path.join(ev, `${n}.png`); fs.writeFileSync(f, b);
    ids[id] = db.insert('evidence', { run_id: run, path: f, sha256: crypto.createHash('sha256').update(b).digest('hex') });
  });
  db.close();
  return { dir, ids, attachments: images };
}

async function launch(dir) {
  const app = await _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', ROOT],
    env: { ...process.env, CTT_DATA_DIR: dir, CTT_CLAUDE_BIN: fx('fake-claude.js'), CTT_GH_BIN: fx('fake-gh.js'), CTT_NO_BROWSER: '1', FAKE_LOG: path.join(dir, 'fake.log'), FAKE_SDK_ROOT: ROOT } });
  let page;
  for (let i = 0; i < 100 && !page; i++) { for (const w of app.windows()) if (w.url().endsWith('index.html')) page = w; if (!page) await new Promise((r) => setTimeout(r, 200)); }
  if (!page) throw new Error('The app window did not open');
  await app.evaluate(({ BrowserWindow }) => { const win = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().endsWith('index.html')); win.setContentSize(1500, 900); });
  await page.locator('.card[data-act=open]').first().waitFor();
  await page.waitForTimeout(300);
  return { app, page };
}

// Runs fn with the app open and the task's drawer showing, and closes the app afterwards.
// Uncaught page errors fail the test.
async function withApp(opts, fn) {
  const s = seed(opts), { app, page } = await launch(s.dir);
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  const out = shotsDir(), shot = (name) => page.screenshot({ path: path.join(out, name + '.png') });
  try {
    await page.locator('.card[data-act=open]').first().click();
    if (opts.evidence !== false) await page.locator('#drawer .thumb').first().waitFor();
    await fn({ ...s, app, page, shot, errs });
    if (errs.length) throw new Error('Page errors: ' + errs.join('\n'));
  } finally { await app.close(); }
}

// Clicks the thumbnail of evidence `id` once its picture is loaded, and waits until the viewer shows it.
async function openImage(page, id) {
  await page.waitForFunction((i) => document.querySelector(`#drawer .thumb[data-id="${i}"] img`)?.getAttribute('src'), id);
  await page.locator(`#drawer .thumb[data-id="${id}"]`).click();
  await waitShown(page, id);
}
const waitShown = (page, id) => page.waitForFunction((i) => { const img = document.querySelector('#modal[open] [data-viewer] .vimg img'); return img && +img.dataset.id === i && img.getAttribute('src') && img.complete; }, id, { timeout: 5000 });

const PANEL = '#modal[open] [data-evidence-panel]';
// The panel's text, or null when the open viewer has no panel.
const panelText = (page) => page.evaluate((s) => document.querySelector(s)?.textContent ?? null, PANEL);
const next = (page) => page.locator('#modal [data-act="img-next"]');

module.exports = { withApp, openImage, waitShown, panelText, next, ac, tc, PANEL };
