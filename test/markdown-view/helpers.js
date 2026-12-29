'use strict';
// Shared setup for the Markdown view tests: seeds a Finished task with a given description and change summary,
// opens the real app and the task's Overview tab. Modelled on test/evidence-arrows/helpers.js.
const { _electron } = require('playwright'), path = require('path'), fs = require('fs'), os = require('os');
const { openDb } = require('../../src/core/db');

const ROOT = path.join(__dirname, '..', '..'), fx = (f) => path.join(ROOT, 'test', 'fixtures', f);

function shotsDir() {
  const dir = process.env.CTT_EVIDENCE_DIR || path.join(os.tmpdir(), 'ctt-markdown-view-shots');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function seed({ description, summary, request }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ctt-markdown-view-'));
  const db = openDb(path.join(dir, 'tracker.db'));
  const at = new Date().toISOString(), folder = path.join(dir, 'demo');
  fs.mkdirSync(folder, { recursive: true });
  const project = db.insert('projects', { name: 'Demo', prefix: 'CTT', folder, paused: 0, next_no: 2 });
  const req = db.insert('requirements', { project_id: project, content: request, images: '[]', status: 'planned', created_at: at });
  const spec = { description, workflow: { needed: false, reason: 'x', mermaid: '' }, criteria: [{ id: 'AC-1', given: 'a', when: 'b', then: 'c' }],
    testCases: [{ id: 'TC-1', title: 'Case', criteria: ['AC-1'], precondition: 'x', steps: 'x', expected: 'x', command: 'node x.js', evidenceType: 'ui', manualReason: '' }] };
  const task = db.insert('tasks', { key: 'CTT-1', project_id: project, requirement_id: req, title: 'Format the description', col: 'finished', spec_version: 1, on_hold: 0, summary, updated_at: at });
  db.insert('task_specs', { task_id: task, version: 1, spec: JSON.stringify(spec) });
  db.close();
  return { dir };
}

async function launch(dir) {
  const app = await _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', ROOT],
    env: { ...process.env, CTT_DATA_DIR: dir, CTT_CLAUDE_BIN: fx('fake-claude.js'), CTT_GH_BIN: fx('fake-gh.js'), CTT_NO_BROWSER: '1', FAKE_LOG: path.join(dir, 'fake.log'), FAKE_SDK_ROOT: ROOT } });
  let page;
  for (let i = 0; i < 100 && !page; i++) { for (const w of app.windows()) if (w.url().endsWith('index.html')) page = w; if (!page) await new Promise((r) => setTimeout(r, 200)); }
  if (!page) throw new Error('The app window did not open');
  await app.evaluate(({ BrowserWindow }) => { const win = BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().endsWith('index.html')); win.setContentSize(1500, 900); });
  await page.locator('.card[data-act=open]').first().waitFor();
  return { app, page };
}

// Runs fn with the app open on the task's Overview tab, and closes the app afterwards.
async function withOverview(opts, fn) {
  const { dir } = seed(opts), { app, page } = await launch(dir);
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  const shot = (name) => page.screenshot({ path: path.join(shotsDir(), name + '.png') });
  try {
    // A Finished task opens on Evidence, so switch to Overview.
    await page.locator('.card[data-act=open]').first().click();
    await page.locator('#drawer .tabs button[data-id=req]').click();
    await page.locator('#drawer .db h3', { hasText: 'Description' }).waitFor({ timeout: 10000 });
    await page.waitForTimeout(300);
    await fn({ app, page, shot });
    if (errs.length) throw new Error('Page errors: ' + errs.join('\n'));
  } finally { await app.close(); }
}

// The Overview sections by their h3 title: the element right after each h3.
const sections = (page) => page.evaluate(() => {
  const out = {};
  for (const t of document.querySelectorAll('#drawer .db h3')) {
    const b = t.nextElementSibling;
    out[t.textContent.trim()] = b && { cls: b.className, html: b.innerHTML, text: b.innerText,
      h2: b.querySelectorAll('h2').length, li: b.querySelectorAll('li').length, img: b.querySelectorAll('img').length };
  }
  return out;
});

module.exports = { withOverview, sections };
