'use strict';
// Shared setup for the image viewer tests: seeds a data dir and opens the real Electron app.
// Modelled on test/working-crab/helpers.js.
const { _electron } = require('playwright'), path = require('path'), fs = require('fs'), os = require('os'), crypto = require('crypto'), zlib = require('zlib');
const assert = require('assert');
const { openDb } = require('../../src/core/db');

const ROOT = path.join(__dirname, '..', '..'), fx = (f) => path.join(ROOT, 'test', 'fixtures', f);
const KEY = 'CTT-1', SHA = 'a'.repeat(40);
const SPEC = JSON.stringify({
  description: 'Sample', workflow: { needed: false, reason: 'x' },
  criteria: [{ id: 'AC-1', given: 'g', when: 'w', then: 't' }],
  testCases: [{ id: 'TC-1', title: 'Shows the board', criteria: ['AC-1'], precondition: 'p', steps: 's', expected: 'e', command: 'node --test x', evidenceType: 'ui', manualReason: '' }],
});

// A solid colour PNG, large enough to click on.
function png(w, h, [r, g, b]) {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const x of buf) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4), body = Buffer.concat([Buffer.from(type), data]), c = Buffer.alloc(4); len.writeUInt32BE(data.length); c.writeUInt32BE(crc(body)); return Buffer.concat([len, body, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const row = Buffer.alloc(1 + w * 3); for (let x = 0; x < w; x++) row.set([r, g, b], 1 + x * 3);
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const PNG = png(480, 320, [40, 120, 200]);

function shotsDir() {
  const dir = process.env.CTT_EVIDENCE_DIR || path.join(os.tmpdir(), 'ctt-evidence-viewer-shots');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

// One Finished task whose TC-1 run has two evidence images, and whose request has one attached image.
function seed() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ctt-evidence-viewer-'));
  const db = openDb(path.join(dir, 'tracker.db'));
  const at = new Date().toISOString(), folder = path.join(dir, 'demo');
  fs.mkdirSync(folder, { recursive: true });
  const project = db.insert('projects', { name: 'Demo', prefix: 'CTT', folder, paused: 0, next_no: 2 });
  const attFile = path.join(dir, 'attached.png'); fs.writeFileSync(attFile, png(400, 260, [200, 90, 60]));
  const att = db.insert('attachments', { project_id: project, name: 'attached.png', path: attFile, used: 1, created_at: at });
  const req = db.insert('requirements', { project_id: project, content: 'Seeded request', status: 'planned', images: JSON.stringify([att]), created_at: at });
  const id = db.insert('tasks', { key: KEY, project_id: project, requirement_id: req, title: 'Fix sign-out', col: 'finished', spec_version: 1, head_sha: SHA, summary: 'Done', updated_at: at });
  db.insert('task_specs', { task_id: id, version: 1, spec: SPEC, locked_at: at });
  const run = db.insert('test_runs', { task_id: id, tc_id: 'TC-1', spec_version: 1, commit_sha: SHA, passed: 1, actual: 'ok', exit_code: 0, source: 'app', created_at: at });
  [[60, 160, 90], [150, 60, 170]].forEach((c, i) => {
    const b = png(640, 400, c), f = path.join(dir, `evidence-${i}.png`); fs.writeFileSync(f, b);
    db.insert('evidence', { run_id: run, path: f, sha256: crypto.createHash('sha256').update(b).digest('hex') });
  });
  db.close();
  return { dir, project, id };
}

async function launch(dir) {
  const app = await _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', ROOT],
    env: { ...process.env, CTT_DATA_DIR: dir, CTT_CLAUDE_BIN: fx('fake-claude.js'), CTT_GH_BIN: fx('fake-gh.js'), CTT_NO_BROWSER: '1', FAKE_LOG: path.join(dir, 'fake.log'), FAKE_SDK_ROOT: ROOT } });
  let page;
  for (let i = 0; i < 100 && !page; i++) { for (const w of app.windows()) if (w.url().endsWith('index.html')) page = w; if (!page) await new Promise((r) => setTimeout(r, 200)); }
  if (!page) throw new Error('The app window did not open');
  await app.evaluate(({ BrowserWindow }) => { const win = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().endsWith('index.html')); win.setMinimumSize(400, 400); win.setContentSize(1400, 900); });
  await page.waitForFunction(() => innerWidth === 1400 && innerHeight === 900);
  await page.locator('.col.c-finished .card[data-act=open]').first().waitFor();
  await page.waitForFunction(() => S.project && S.checks[S.project]);
  await page.waitForTimeout(300);
  return { app, page };
}

// Runs fn with a launched app and closes it afterwards. Fails on page errors.
async function withApp(fn) {
  const s = seed(), { app, page } = await launch(s.dir);
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  const out = shotsDir(), shot = (name) => page.screenshot({ path: path.join(out, name + '.png') });
  try {
    await fn({ ...s, app, page, shot });
    if (errs.length) throw new Error('Page errors: ' + errs.join('\n'));
  } finally { await app.close(); }
}

const MAIN = '#modal.viewer[open]', NESTED = 'dialog.viewer.nested[open]';
const isOpen = (page, sel) => page.evaluate((s) => !!document.querySelector(s), sel);
const tab = (page) => page.evaluate(() => ({ task: S.task, tab: S.tab, drawerHidden: document.querySelector('#drawer').hidden, on: document.querySelector('#drawer .tabs .on')?.textContent }));

// Opens the task drawer on the Evidence tab and the first evidence image in the viewer.
async function openEvidence(page) {
  await page.locator('.col.c-finished .card[data-act=open]').first().click();
  await page.locator('#drawer .tabs .on', { hasText: 'Evidence' }).waitFor();
  await page.locator('#drawer .thumb[data-act=image] img[src]').first().waitFor();
  await openFirstThumb(page);
}
async function openFirstThumb(page) {
  await page.locator('#drawer .thumb[data-act=image]').first().click();
  await page.locator(`${MAIN} img[alt="Test evidence"]`).waitFor();
  await waitImage(page, MAIN);
}
const waitImage = (page, sel) => page.waitForFunction((s) => { const i = document.querySelector(`${s} img`); return i && i.complete && i.naturalWidth > 1 && i.getBoundingClientRect().width > 50; }, sel);

// The top-left corner of the window, checked to be outside the dialog's box and on its backdrop.
async function backdropPoint(page, sel) {
  const p = { x: 6, y: 6 };
  const ok = await page.evaluate(([x, y, s]) => { const d = document.querySelector(s), r = d.getBoundingClientRect(); return { outside: x < r.left && y < r.top, hit: document.elementFromPoint(x, y) === d }; }, [p.x, p.y, sel]);
  assert.ok(ok.outside, 'the point is outside the dialog box');
  assert.ok(ok.hit, 'the point hits the dialog backdrop');
  return p;
}
async function imageCentre(page, sel) {
  const p = await page.evaluate((s) => { const r = document.querySelector(`${s} img`).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, sel);
  assert.equal(await page.evaluate(([x, y, s]) => document.elementFromPoint(x, y) === document.querySelector(`${s} img`), [p.x, p.y, sel]), true, 'the point hits the image');
  return p;
}
async function drag(page, from, to) {
  await page.mouse.move(from.x, from.y); await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps: 5 }); await page.mouse.up();
  await page.waitForTimeout(250);
}

// Opens New request, types the text and attaches one PNG.
async function newRequest(page, text) {
  await page.locator('[data-act="new-req"]').click();
  await page.locator('#modal[open] textarea[data-draft=req]').waitFor();
  await page.locator('#modal textarea').fill(text);
}
async function attachOne(page) {
  await page.evaluate((b64) => { const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)); return attach('req' + S.project, [new File([bytes], 'shot.png', { type: 'image/png' })]); }, PNG.toString('base64'));
  await page.locator('#modal [data-act=view-att] img[src]').waitFor();
}
async function openNested(page) {
  await page.locator('#modal [data-act=view-att]').click();
  await page.locator(`${NESTED} img[alt="Attached image"]`).waitFor();
  await waitImage(page, NESTED);
}
const formState = (page) => page.evaluate(() => ({ open: document.querySelector('#modal').open, text: document.querySelector('#modal textarea')?.value, atts: document.querySelectorAll('#modal [data-act=view-att]').length, nested: document.querySelectorAll('dialog.nested').length }));
async function expectForm(page, text) {
  const st = await formState(page);
  assert.deepEqual(st, { open: true, text, atts: 1, nested: 0 });
}

module.exports = { withApp, MAIN, NESTED, isOpen, tab, openEvidence, openFirstThumb, waitImage, backdropPoint, imageCentre, drag, newRequest, attachOne, openNested, formState, expectForm };
