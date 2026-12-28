'use strict';
// Opens the real Electron app with fake Claude and GitHub, clicks through the whole flow and takes screenshots.
const { _electron } = require('playwright'), path = require('path'), fs = require('fs'), assert = require('assert');
const { world } = require('./helpers'), out = process.argv[2] || '/tmp/shots';
(async () => {
  fs.mkdirSync(out, { recursive: true });
  const w = world('perm login norepo'), fx = (f) => path.join(__dirname, 'fixtures', f);
  const app = await _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', path.join(__dirname, '..')], env: { ...w.env, CTT_DATA_DIR: path.join(w.dir, 'ui'), CTT_CLAUDE_BIN: fx('fake-claude.js'), CTT_NO_BROWSER: '1', CTT_GH_BIN: fx('fake-gh.js') } });
  let p; for (let i = 0; i < 60 && !p; i++) { for (const x of app.windows()) if (x.url().endsWith('index.html')) p = x; await new Promise((r) => setTimeout(r, 200)); }
  const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  const file = (sel, type, name) => p.evaluate(async ([sel, type, name]) => { // drops or pastes a real image file
    const c = document.createElement('canvas'); c.width = 320; c.height = 200; const x = c.getContext('2d'); x.fillStyle = '#e8b04a'; x.fillRect(0, 0, 320, 200); x.fillStyle = '#233'; x.font = '28px sans-serif'; x.fillText(name, 20, 110);
    const f = new File([await new Promise((r) => c.toBlob(r, 'image/png'))], name, { type: 'image/png' }), d = new DataTransfer(); d.items.add(f); const el = document.querySelector(sel);
    if (type === 'drop') for (const t of ['dragover', 'drop']) el.dispatchEvent(new DragEvent(t, { bubbles: true, cancelable: true, dataTransfer: d })); else el.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: d }));
  }, [sel, type, name]);
  const shot = (n) => p.screenshot({ path: path.join(out, n + '.png') });
  await app.evaluate(({ dialog, BrowserWindow }, repo) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [repo] }); BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().endsWith('index.html')).setContentSize(1360, 860); }, w.repo);
  await p.getByRole('button', { name: 'Choose folder' }).waitFor(); await shot('1-empty');
  await p.getByRole('button', { name: 'Choose folder' }).click(); await p.locator('.banner').waitFor(); await shot('2-banner');
  await p.getByRole('button', { name: 'Settings' }).click(); await p.locator('#checks .gate').first().waitFor(); await shot('2b-settings'); await p.getByRole('button', { name: 'Cancel' }).click();
  await p.locator('.banner button').first().click(); await p.locator('#modal input').fill('good#code'); await shot('2c-claude'); await p.getByText('Send code').click();
  await p.locator('.banner', { hasText: 'GitHub' }).waitFor(); await p.locator('.banner button').click(); await p.locator('.code').waitFor(); await shot('2d-github');
  await p.locator('.banner', { hasText: 'GitHub repo' }).waitFor(); await p.locator('.banner button').click(); await p.locator('#r-name').waitFor(); await shot('2e-repo'); await p.getByRole('button', { name: 'Create repo', exact: true }).last().click(); await p.locator('.banner').waitFor({ state: 'detached' });
  await file('.board', 'drop', 'board.png'); await p.locator('#modal .att img[src]').waitFor(); await file('#modal textarea', 'paste', 'pasted.png'); await p.locator('#modal .att').nth(1).waitFor(); await p.locator('#modal textarea').fill('Add add and subtract functions'); await shot('2f-request-images'); await p.locator('#modal .att .x').first().click(); assert.equal(await p.locator('#modal .att').count(), 1); await p.getByText('Start interview').click(); await p.locator('.c-todo .att img[src]').waitFor();
  await p.locator('#side .count').first().waitFor(); await p.locator('#side [data-act=inbox]').first().click(); await p.locator('.list .sug').waitFor(); await shot('3-question'); await p.locator('.list button', { hasText: 'Suggested' }).click(); await p.locator('.board').waitFor(); // returned to the project on its own
  await p.getByText('npm audit').first().waitFor({ timeout: 40000 }); await shot('4-permission'); await p.locator('#side [data-act=project]').click(); await p.locator('.c-doing .card').waitFor(); await shot('5-board-doing');
  await p.locator('.banner button', { hasText: 'Allow' }).first().waitFor(); await p.locator('.c-doing .card button', { hasText: 'Allow' }).first().click();
  await p.locator('.c-finished .card').waitFor({ timeout: 40000 }); await shot('5b-finished'); await p.locator('.c-finished .card .t').click(); await p.locator('.thumb img[src]').first().waitFor(); await p.waitForTimeout(400); await shot('6-proof');
  await p.locator('.thumb').first().click(); await p.waitForTimeout(300); await shot('7-image'); await p.getByRole('button', { name: 'Close' }).last().click();
  await p.getByRole('button', { name: 'Workflow', exact: true }).click(); await p.locator('#flow svg').waitFor(); await shot('8-workflow');
  await p.getByRole('button', { name: 'Overview', exact: true }).click(); await shot('9-gates'); await p.getByRole('button', { name: 'Criteria and tests' }).click(); await shot('10-ac');
  await p.getByRole('button', { name: 'Close' }).click();
  await p.getByRole('button', { name: 'Chat', exact: true }).click(); await file('#chat', 'drop', 'chat.png'); await p.locator('.cf .att img[src]').waitFor(); await p.locator('#chat textarea').fill('What is on the board?'); await shot('12a-chat-image'); await p.keyboard.press('Enter'); await p.locator('.msg.assistant pre').waitFor(); await p.locator('.msg.user .att img[src]').waitFor(); assert.equal(await p.locator('.cf .att').count(), 0); await p.locator('#chat textarea').fill('need permission'); await p.keyboard.press('Enter'); await p.locator('#chat .box').waitFor(); await p.waitForTimeout(300); await shot('12-chat');
  await p.locator('#chat .box button', { hasText: 'Allow' }).first().click(); await p.locator('.msg.assistant b').waitFor();
  await p.locator('#side [data-act=inbox]').click(); await p.getByRole('button', { name: 'Approve and merge' }).waitFor(); await shot('13-needs-you'); await p.getByRole('button', { name: 'Approve and merge' }).click(); await p.locator('#side [data-act=project]').click(); await p.locator('.c-done .card').waitFor({ timeout: 20000 });
  w.sh(w.repo, 'git pull -q --rebase origin main; git commit -q --allow-empty -m local'); await p.evaluate(() => window.dispatchEvent(new Event('focus'))); await p.locator('#side [data-act=project]').click(); await p.evaluate(() => check()); await p.locator('.banner button', { hasText: 'Push' }).click(); await p.locator('.banner', { hasText: 'Unpushed' }).waitFor({ state: 'detached', timeout: 15000 });
  await p.emulateMedia({ colorScheme: 'dark' }); await p.waitForTimeout(300); await shot('11-dark');
  assert.deepEqual(errs, []); await app.close(); console.log('UI ok');
})().catch((e) => { console.error(e); process.exit(1); });
