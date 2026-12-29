'use strict';
// Shared setup for the evidence viewer arrow tests: seeds a Finished task with evidence images and opens the real app.
// Modelled on test/drawer-outside/helpers.js.
const { _electron } = require('playwright'), path = require('path'), fs = require('fs'), os = require('os'), zlib = require('zlib'), crypto = require('crypto');
const assert = require('assert');
const { openDb } = require('../../src/core/db');

const ROOT = path.join(__dirname, '..', '..'), fx = (f) => path.join(ROOT, 'test', 'fixtures', f);
const SHA = 'a'.repeat(40);

// A solid colour PNG with a darker band, so each picture is easy to tell apart in screenshots.
function png(w, h, [r, g, b]) {
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td)); return Buffer.concat([len, td, crc]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1) + 1 + x * 3, k = y > h * 0.4 && y < h * 0.6 ? 0.5 : 1; raw[o] = r * k; raw[o + 1] = g * k; raw[o + 2] = b * k; }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const COLORS = [[220, 60, 60], [60, 160, 80], [60, 100, 220]];

function shotsDir() {
  const dir = process.env.CTT_EVIDENCE_DIR || path.join(os.tmpdir(), 'ctt-evidence-arrows-shots');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

// A Finished task. `single`: one test case with one image. Otherwise TC-1 has two images and TC-2 one.
// TC-2's run is saved first, so evidence ids are not in table order: the order must come from the task data.
function seed({ single = false, attachment = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ctt-evidence-arrows-'));
  const db = openDb(path.join(dir, 'tracker.db'));
  const at = new Date().toISOString(), folder = path.join(dir, 'demo'), ev = path.join(dir, 'evidence');
  fs.mkdirSync(folder, { recursive: true }); fs.mkdirSync(ev, { recursive: true });
  const project = db.insert('projects', { name: 'Demo', prefix: 'CTT', folder, paused: 0, next_no: 2 });
  let images = [];
  if (attachment) { const f = path.join(dir, 'att.png'); fs.writeFileSync(f, png(200, 120, [240, 180, 40])); images = [db.insert('attachments', { project_id: project, name: 'att.png', path: f, created_at: at })]; }
  const req = db.insert('requirements', { project_id: project, content: 'Seeded request', images: JSON.stringify(images), status: 'planned', created_at: at });
  const tcs = (single ? ['TC-1'] : ['TC-1', 'TC-2']).map((id) => ({ id, title: `Case ${id}`, criteria: ['AC-1'], precondition: 'x', steps: 'x', expected: 'x', command: 'node x.js', evidenceType: 'ui', manualReason: '' }));
  const spec = { description: 'Sample', workflow: { needed: false, reason: 'x', mermaid: '' }, criteria: [{ id: 'AC-1', given: 'a', when: 'b', then: 'c' }], testCases: tcs };
  const task = db.insert('tasks', { key: 'CTT-1', project_id: project, requirement_id: req, title: 'Show evidence', col: 'finished', spec_version: 1, on_hold: 0, head_sha: SHA, updated_at: at });
  db.insert('task_specs', { task_id: task, version: 1, spec: JSON.stringify(spec) });
  const plan = single ? [['TC-1', 1]] : [['TC-2', 1], ['TC-1', 2]];
  const byTc = {}, data = {};
  let c = 0;
  for (const [tc, n] of plan) {
    const run = db.insert('test_runs', { task_id: task, tc_id: tc, spec_version: 1, commit_sha: SHA, passed: 1, actual: 'Passed', exit_code: 0, source: 'app', created_at: at });
    byTc[tc] = [];
    for (let i = 0; i < n; i++) {
      const b = png(480, 270, COLORS[(single ? 0 : tc === 'TC-2' ? 2 : i) % 3]), f = path.join(ev, `${tc}-${i}.png`); fs.writeFileSync(f, b); c++;
      const id = db.insert('evidence', { run_id: run, path: f, sha256: crypto.createHash('sha256').update(b).digest('hex') });
      byTc[tc].push(id); data[id] = 'data:image/png;base64,' + b.toString('base64');
    }
  }
  db.close();
  // Table order: test cases in spec order, each run's images first to last.
  const order = tcs.flatMap((t) => byTc[t.id]);
  return { dir, project, task, order, data, attachments: images };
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

// Replaces the image call in the main process with a fake. `plan[id]` is { delay } or { fail: true }.
// Every call is logged with its id, when it was made and when it settled.
function fakeImages(app, plan) {
  return app.evaluate((_, p) => {
    const main = Object.values(process.mainModule.constructor._cache).find((m) => /[\\/]src[\\/]main\.js$/.test(m.filename));
    const t = main.exports.tracker, real = t.image.bind(t);
    globalThis.__imgLog = [];
    t.image = (id) => {
      const e = { id, calledAt: Date.now(), settledAt: null }; globalThis.__imgLog.push(e);
      const x = p[id] || {};
      return new Promise((ok, no) => setTimeout(() => { e.settledAt = Date.now(); if (x.fail) no(new Error('Fake image failure')); else { try { ok(real(id)); } catch (err) { no(err); } } }, x.delay || 0));
    };
  }, plan);
}
const imageLog = (app) => app.evaluate(() => globalThis.__imgLog || []);
const mainNow = (app) => app.evaluate(() => Date.now());

// Runs fn with the app open, the task's Evidence tab showing, and closes the app afterwards.
async function withApp(opts, fn) {
  const s = seed(opts), { app, page } = await launch(s.dir);
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  const out = shotsDir(), shot = (name) => page.screenshot({ path: path.join(out, name + '.png') });
  try {
    if (opts.images) await fakeImages(app, opts.images(s.order));
    if (opts.open !== false) await openEvidence(page);
    await fn({ ...s, app, page, shot });
    if (errs.length) throw new Error('Page errors: ' + errs.join('\n'));
  } finally { await app.close(); }
}

async function openEvidence(page) {
  await page.locator('.card[data-act=open]').first().click();
  await page.locator('#drawer .thumb').first().waitFor();
}

const thumb = (page, id) => page.locator(`#drawer .thumb[data-id="${id}"]`);
// Clicks the thumbnail of `id` once its picture is loaded, and waits for the viewer.
async function openImage(page, id) {
  await page.waitForFunction((i) => document.querySelector(`#drawer .thumb[data-id="${i}"] img`)?.getAttribute('src'), id);
  await thumb(page, id).click();
  await page.locator('#modal [data-viewer]').waitFor();
}

// What the viewer shows right now.
const viewer = (page) => page.evaluate(() => {
  const m = document.querySelector('#modal'), v = m.open && m.querySelector('[data-viewer]');
  if (!v) return { open: m.open, viewer: false };
  const img = v.querySelector('.vimg img');
  return { open: true, viewer: true, id: img ? +img.dataset.id : null, src: img ? img.getAttribute('src') : null, counter: v.querySelector('[data-counter]').textContent,
    prevDisabled: v.querySelector('[data-act="img-prev"]').disabled, nextDisabled: v.querySelector('[data-act="img-next"]').disabled, text: v.querySelector('.vimg').textContent.trim() };
});
// Waits until the viewer shows `id` with its picture loaded.
const waitShown = (page, id) => page.waitForFunction((i) => { const img = document.querySelector('#modal[open] [data-viewer] .vimg img'); return img && +img.dataset.id === i && img.getAttribute('src') && img.complete; }, id, { timeout: 5000 });

async function expectShown(page, id, data, counter) {
  await waitShown(page, id);
  const v = await viewer(page);
  assert.equal(v.id, id, 'the viewer shows the expected image');
  assert.equal(v.src, data[id], 'the picture is that image\'s data');
  assert.equal(v.counter, counter);
  return v;
}

const next = (page) => page.locator('#modal [data-act="img-next"]');
const prev = (page) => page.locator('#modal [data-act="img-prev"]');

module.exports = { withApp, openImage, viewer, waitShown, expectShown, next, prev, thumb, imageLog, mainNow, png };
