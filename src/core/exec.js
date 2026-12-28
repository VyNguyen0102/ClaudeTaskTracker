'use strict';
const { spawn, execFile } = require('node:child_process');
const live = new Set();
function killTree(child) {
  try { process.kill(-child.pid, 'SIGTERM'); } catch { try { child.kill(); } catch {} }
  setTimeout(() => { try { process.kill(-child.pid, 'SIGKILL'); } catch {} }, 3000).unref();
}
// Runs a program without a shell and merges stdout and stderr in the order received.
function run(cmd, args, { cwd, env, timeout = 120000, cap = 2e6, onChild } = {}) {
  return new Promise((resolve) => {
    let out = '', stdout = '', timedOut = false, child, settled = false;
    const done = (r) => { if (settled) return; settled = true; clearTimeout(t); live.delete(child); resolve(r); };
    const t = setTimeout(() => { timedOut = true; if (child) killTree(child); }, timeout);
    try { child = spawn(cmd, args, { cwd, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] }); }
    catch (e) { return done({ code: 127, out: e.message, stdout: '' }); }
    live.add(child); if (onChild) onChild(child);
    child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
    child.stdout.on('data', (d) => { if (out.length < cap) { out += d; stdout += d; } });
    child.stderr.on('data', (d) => { if (out.length < cap) out += d; });
    child.on('error', (e) => done({ code: 127, out: e.code === 'ENOENT' ? `Command not found: "${cmd}"` : e.message, stdout }));
    child.on('close', (code) => done({ code: timedOut ? 124 : code ?? 1, out: timedOut ? out + '\n[Timed out, the app stopped this command]' : out, stdout }));
  });
}
const killAll = () => { for (const c of live) killTree(c); };
// Apps opened from Finder do not get the terminal environment (PATH, CLAUDE_CONFIG_DIR, proxies...), so read it from the login shell.
function loginEnv() {
  return new Promise((resolve) => {
    const env = { ...process.env };
    execFile(env.SHELL || '/bin/zsh', ['-ilc', 'printf "\\0__CTT__\\0"; /usr/bin/env -0; printf "__CTT__\\0"'], { timeout: 10000, maxBuffer: 4e6 }, (e, so) => {
      const m = /\0__CTT__\0([\s\S]*?)__CTT__\0/.exec(so || '');
      for (const l of m ? m[1].split('\0') : []) { const i = l.indexOf('='); if (i > 0 && !['PWD', 'OLDPWD', 'SHLVL', '_'].includes(l.slice(0, i))) env[l.slice(0, i)] = l.slice(i + 1); }
      // Keep the app's sessions from being mistaken for a child of another Claude Code.
      for (const k of ['ELECTRON_RUN_AS_NODE', 'CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT', 'CLAUDE_CODE_SESSION_ID']) delete env[k];
      env.PATH = [...new Set([...(env.PATH || '').split(':'), ...(process.env.PATH || '/usr/bin:/bin').split(':'), '/opt/homebrew/bin', '/usr/local/bin', `${process.env.HOME}/.local/bin`].filter(Boolean))].join(':');
      resolve(env);
    });
  });
}
module.exports = { run, killTree, killAll, loginEnv };
