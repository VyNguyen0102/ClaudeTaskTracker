'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, Notification, Menu } = require('electron');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { Tracker } = require('./core/service');
const { loginEnv } = require('./core/exec');

app.setName('ClaudeTaskTracker');
if (process.env.CTT_DATA_DIR) app.setPath('userData', process.env.CTT_DATA_DIR);
if (!app.requestSingleInstanceLock()) app.quit();
let win, tracker, helper;
const UI = path.join(__dirname, 'ui', 'index.html');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Draws the terminal image from the run's real output.
async function renderTerminal({ title, command, output, code, sha, at }) {
  const all = output.split('\n'), lines = all.slice(-70).map((l) => l.slice(0, 400));
  const html = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><style>
  body{margin:0;background:#14161a;color:#d9dde3;font:13px/1.55 Menlo,"DejaVu Sans Mono",monospace;width:960px}
  header{padding:10px 18px;background:#22262c;color:#aab2bd;display:flex;justify-content:space-between}
  pre{margin:0;padding:16px 18px;white-space:pre-wrap;overflow-wrap:anywhere;font:inherit}
  .c{color:#8fc7ff}.m{color:#8b94a0}.ok{color:#79d18b}.no{color:#ff8f85}</style>
  <header><span>${esc(title)}</span><span>commit ${esc(sha.slice(0, 10))} · ${esc(at)}</span></header>
  <pre><span class="c">$ ${esc(command)}</span>\n${all.length > 70 ? `<span class="m">[Skipped the first ${all.length - 70} lines, see the log for everything]</span>\n` : ''}${esc(lines.join('\n'))}\n<span class="${code === 0 ? 'ok' : 'no'}">exit code ${code}</span></pre>`;
  const w = new BrowserWindow({ show: false, width: 960, height: 400, useContentSize: true, webPreferences: { offscreen: true, sandbox: true, javascript: true } });
  try {
    await w.loadURL('data:text/html;base64,' + Buffer.from(html).toString('base64'));
    const h = Math.min(6000, await w.webContents.executeJavaScript('document.documentElement.scrollHeight'));
    w.setContentSize(960, h);
    await new Promise((r) => setTimeout(r, 200));
    for (let i = 0; i < 10; i++) {
      const img = await w.webContents.capturePage({ x: 0, y: 0, width: 960, height: h });
      if (!img.isEmpty() && img.getSize().height >= h) return img.toPNG();
      await new Promise((r) => setTimeout(r, 150));
    }
    throw new Error('Could not create the terminal image');
  } finally { w.destroy(); }
}
async function validateMermaid(text) {
  if (!helper || helper.isDestroyed()) {
    helper = new BrowserWindow({ show: false, webPreferences: { sandbox: true } });
    await helper.loadFile(path.join(__dirname, 'ui', 'mermaid.html'));
  }
  return helper.webContents.executeJavaScript(`mermaid.render('v'+Date.now(), ${JSON.stringify(text)}).then(()=>null, e=>String(e.message||e).slice(0,400))`);
}

const methods = ['snapshot', 'detail', 'image', 'updateProject', 'removeProject', 'checkProject', 'startLogin', 'sendLoginCode', 'cancelLogin', 'previewRepo', 'createRepo', 'pushMain', 'addRequirement', 'answer', 'hold', 'stopTask', 'retry', 'confirmRun', 'accept', 'reject', 'answerSuggested', 'changeTask', 'chat', 'sendChat', 'stopChat', 'clearChat', 'addImage', 'removeImage', 'attachment', 'closeTask', 'reopenTask', 'closeRequest', 'reopenRequest'];
ipcMain.handle('call', async (e, name, args) => {
  if (e.senderFrame !== win?.webContents.mainFrame) return { error: 'forbidden' };
  try {
    if (name === 'pickProject') {
      const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'], buttonLabel: 'Add project' });
      return { value: r.canceled ? null : await tracker.addProject(r.filePaths[0]) };
    }
    if (name === 'openUrl') { if (/^https:\/\/[^/]+\/.+\/pull\/\d+$/.test(args[0])) await shell.openExternal(args[0]); return {}; }
    if (name === 'openLogin') { const u = tracker.loginUrl(); if (u) await shell.openExternal(u); return {}; }
    if (name === 'openHelp') { const u = { claude: 'https://code.claude.com/docs/en/setup', gh: 'https://cli.github.com' }[args[0]]; if (u) await shell.openExternal(u); return {}; }
    if (!methods.includes(name)) throw new Error('Not supported');
    return { value: await tracker[name](...args) };
  } catch (x) { return { error: x.message }; }
});

function createWindow() {
  win = new BrowserWindow({ width: 1360, height: 860, minWidth: 940, minHeight: 600, title: 'ClaudeTaskTracker', backgroundColor: '#f3f4f3',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), sandbox: true, contextIsolation: true } });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e, url) => { if (url !== pathToFileURL(UI).href) e.preventDefault(); });
  win.loadFile(UI);
  win.on('closed', () => { win = null; });
}
app.on('second-instance', () => { if (win) { win.restore(); win.focus(); } else createWindow(); });
app.on('activate', () => { if (tracker && !win) createWindow(); });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('before-quit', () => tracker && !tracker.closed && tracker.stop());

app.whenReady().then(async () => {
  Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' }]));
  const env = await loginEnv();
  tracker = new Tracker({ dataDir: app.getPath('userData'), env, renderTerminal, validateMermaid, claudeBin: process.env.CTT_CLAUDE_BIN || 'claude', ghBin: process.env.CTT_GH_BIN || 'gh' });
  let timer;
  tracker.on('changed', () => { clearTimeout(timer); timer = setTimeout(() => {
    if (win) win.webContents.send('changed');
    if (process.platform === 'darwin' && !tracker.closed) app.dock.setBadge(String(tracker.db.get("SELECT COUNT(*) n FROM questions WHERE status='open'").n || ''));
  }, 80); });
  tracker.on('activity', (a) => win && win.webContents.send('activity', a));
  tracker.on('notify', ({ title, body }) => { if (Notification.isSupported() && !(win && win.isFocused())) { const n = new Notification({ title, body: body.slice(0, 200) }); n.on('click', () => { if (win) { win.show(); win.focus(); } else createWindow(); }); n.show(); } });
  tracker.on('open-url', () => { const u = tracker.loginUrl(); if (u && !process.env.CTT_NO_BROWSER) shell.openExternal(u); });
  tracker.on('problem', (e) => console.error(e));
  await tracker.start();
  createWindow();
}).catch((e) => { dialog.showErrorBox('ClaudeTaskTracker could not open', e.message); app.quit(); });
module.exports = { get tracker() { return tracker; } };
