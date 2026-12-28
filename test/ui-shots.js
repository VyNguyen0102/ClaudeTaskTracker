'use strict';
// Mở app Electron thật với Claude và GitHub giả, đi hết luồng bằng cách bấm nút, rồi chụp hình.
const { _electron } = require('playwright'), path = require('path'), fs = require('fs'), assert = require('assert');
const { world } = require('./helpers'), out = process.argv[2] || '/tmp/shots';
(async () => {
  fs.mkdirSync(out, { recursive: true });
  const w = world('perm login norepo'), fx = (f) => path.join(__dirname, 'fixtures', f);
  const app = await _electron.launch({ executablePath: require('electron'), args: ['--no-sandbox', path.join(__dirname, '..')], env: { ...w.env, CTT_DATA_DIR: path.join(w.dir, 'ui'), CTT_CLAUDE_BIN: fx('fake-claude.js'), CTT_NO_BROWSER: '1', CTT_GH_BIN: fx('fake-gh.js') } });
  let p; for (let i = 0; i < 60 && !p; i++) { for (const x of app.windows()) if (x.url().endsWith('index.html')) p = x; await new Promise((r) => setTimeout(r, 200)); }
  const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  const shot = (n) => p.screenshot({ path: path.join(out, n + '.png') });
  await app.evaluate(({ dialog, BrowserWindow }, repo) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [repo] }); BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().endsWith('index.html')).setContentSize(1360, 860); }, w.repo);
  await p.getByRole('button', { name: 'Chọn folder' }).waitFor(); await shot('1-empty');
  await p.getByRole('button', { name: 'Chọn folder' }).click(); await p.locator('.banner').waitFor(); await shot('2-banner');
  await p.getByRole('button', { name: 'Cài đặt' }).click(); await p.locator('#checks .gate').first().waitFor(); await shot('2b-settings'); await p.getByRole('button', { name: 'Hủy' }).click();
  await p.locator('.banner button').first().click(); await p.locator('#modal input').fill('good#code'); await shot('2c-claude'); await p.getByText('Gửi mã').click();
  await p.locator('.banner', { hasText: 'GitHub' }).waitFor(); await p.locator('.banner button').click(); await p.locator('.code').waitFor(); await shot('2d-github');
  await p.locator('.banner', { hasText: 'Repo trên GitHub' }).waitFor(); await p.locator('.banner button').click(); await p.locator('#r-name').waitFor(); await shot('2e-repo'); await p.getByRole('button', { name: 'Tạo repo', exact: true }).last().click(); await p.locator('.banner').waitFor({ state: 'detached' });
  await p.getByRole('button', { name: 'Yêu cầu mới' }).click(); await p.locator('#modal textarea').fill('Thêm hàm cộng và trừ'); await p.getByText('Bắt đầu phỏng vấn').click();
  await p.locator('#side .count').first().waitFor(); await p.getByText('Cần trả lời').first().click(); await p.locator('.list textarea').fill('Có, ném TypeError'); await shot('3-question');
  await p.getByRole('button', { name: 'Gửi' }).click();
  await p.getByText('npm audit').waitFor({ timeout: 40000 }); await shot('4-permission'); await p.locator('#side [data-act=project]').click(); await p.locator('.c-doing .card').waitFor(); await shot('5-board-doing');
  await p.getByText('Cần trả lời').first().click(); await p.getByRole('button', { name: 'Cho phép', exact: true }).click(); await p.locator('#side [data-act=project]').click();
  await p.locator('.c-finished .card').waitFor({ timeout: 40000 }); await p.locator('.c-finished .card').click(); await p.locator('.thumb img[src]').first().waitFor(); await p.waitForTimeout(400); await shot('6-proof');
  await p.locator('.thumb').first().click(); await p.waitForTimeout(300); await shot('7-image'); await p.getByRole('button', { name: 'Đóng' }).last().click();
  await p.getByRole('button', { name: 'Workflow', exact: true }).click(); await p.locator('#flow svg').waitFor(); await shot('8-workflow');
  await p.getByRole('button', { name: 'Yêu cầu', exact: true }).click(); await shot('9-gates'); await p.getByRole('button', { name: 'AC và test case' }).click(); await shot('10-ac');
  await p.getByRole('button', { name: 'Done, merge PR' }).click(); await p.locator('.c-done .card').waitFor(); await p.getByRole('button', { name: 'Đóng' }).click();
  await p.emulateMedia({ colorScheme: 'dark' }); await p.waitForTimeout(300); await shot('11-dark');
  assert.deepEqual(errs, []); await app.close(); console.log('UI ok');
})().catch((e) => { console.error(e); process.exit(1); });
