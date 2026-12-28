'use strict';
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { killTree } = require('./exec');
const { SYSTEM, SYSTEM_CHAT } = require('./prompts');
const { TOOLS } = require('./mcp');

function buildArgs({ session, configFile, model, allowed, addDirs = [] }) {
  const tools = TOOLS.filter((t) => t.kinds.includes(session.kind)).map((t) => `mcp__tracker__${t.name}`);
  const a = ['-p', '--output-format', 'stream-json', '--verbose',
    '--mcp-config', configFile, '--strict-mcp-config', '--append-system-prompt', session.kind === 'chat' ? SYSTEM_CHAT : SYSTEM, '--max-turns', '250'];
  if (session.started) a.push('--resume', session.claude_id); else a.push('--session-id', session.claude_id);
  if (model) a.push('--model', model);
  if (addDirs.length) a.push('--add-dir', ...addDirs);
  if (session.kind === 'chat') {
    const bash = ['git status', 'git diff', 'git log', 'git show', ...allowed].flatMap((c) => [`Bash(${c})`, `Bash(${c} *)`]);
    a.push('--permission-mode', 'acceptEdits', '--permission-prompt-tool', 'mcp__tracker__approve', '--allowedTools', ...tools, 'Read', 'Grep', 'Glob', ...bash, '--disallowedTools', 'AskUserQuestion');
  } else if (session.kind === 'execute') {
    const bash = ['git status', 'git diff', 'git log', 'git show', 'git add', 'git commit', 'git fetch origin', 'git merge', ...allowed]
      .flatMap((c) => [`Bash(${c})`, `Bash(${c} *)`]);
    a.push('--permission-mode', 'acceptEdits', '--permission-prompt-tool', 'mcp__tracker__approve',
      '--allowedTools', ...tools, 'Read', 'Grep', 'Glob', ...bash,
      '--disallowedTools', 'Bash(git push)', 'Bash(git push *)', 'Bash(gh *)', 'AskUserQuestion');
  } else {
    // Interviews and reviews are read-only.
    a.push('--tools', 'Read,Grep,Glob', '--permission-mode', 'dontAsk', '--allowedTools', ...tools, 'Read', 'Grep', 'Glob');
  }
  return a;
}

let seq = 0;
function launch({ bin, session, prompt, cwd, env, port, dir, model, allowed, addDirs, onStarted, onLine, onExit }) {
  fs.mkdirSync(dir, { recursive: true });
  const configFile = path.join(dir, `mcp-${session.id}-${Date.now()}-${++seq}.json`);
  fs.writeFileSync(configFile, JSON.stringify({ mcpServers: { tracker: {
    type: 'http', url: `http://127.0.0.1:${port}/mcp`, headers: { Authorization: `Bearer ${session.token}` }, timeout: 86400000 } } }), { mode: 0o600 });
  const child = spawn(bin, buildArgs({ session, configFile, model, allowed, addDirs }), {
    cwd, detached: true, stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...env, MCP_TOOL_TIMEOUT: '86400000', CLAUDE_CODE_MCP_TOOL_IDLE_TIMEOUT: '86400000', CLAUDE_CODE_MCP_AUTO_BACKGROUND_MS: '86400000' },
  });
  const log = fs.createWriteStream(path.join(dir, `${session.id}.jsonl`), { flags: 'a', mode: 0o600 });
  let buf = '', err = '', result = null, ended = false, sid = null, moved = false;
  // A session counts as started only once Claude does real work; a sign-in failure before that must resend the full request.
  const progress = () => { if (!moved) { moved = true; onStarted(sid); } };
  child.stdin.on('error', () => {});
  child.stdin.end(prompt);
  child.stdout.setEncoding('utf8'); child.stderr.setEncoding('utf8');
  const line = (l) => {
    if (!l.trim()) return;
    log.write(l + '\n');
    let m; try { m = JSON.parse(l); } catch { return; }
    if (m.type === 'system' && m.subtype === 'init') sid = m.session_id;
    if (m.type === 'result') { result = m; if (!m.is_error) progress(); }
    if (m.type === 'assistant' && m.message) for (const c of m.message.content || []) {
      if (c.type === 'text' && c.text.trim()) onLine(c.text.trim(), 'text');
      if (c.type === 'tool_use') progress();
      if (c.type === 'tool_use') onLine(`▸ ${c.name.replace('mcp__tracker__', '')} ${String((c.input && (c.input.command || c.input.file_path || c.input.pattern)) || '').slice(0, 200)}`, 'tool');
    }
  };
  child.stdout.on('data', (d) => { buf += d; let i; while ((i = buf.indexOf('\n')) >= 0) { line(buf.slice(0, i)); buf = buf.slice(i + 1); } });
  child.stderr.on('data', (d) => { err = (err + d).slice(-4000); });
  const finish = (code, spawnErr) => {
    if (ended) return; ended = true;
    line(buf); log.end();
    try { fs.rmSync(configFile, { force: true }); } catch {}
    let error = null;
    if (spawnErr) error = spawnErr.code === 'ENOENT' ? 'Claude Code was not found. Install it and try again.' : spawnErr.message;
    else if (result && (result.is_error || (result.subtype && result.subtype !== 'success'))) error = String(result.result || result.subtype);
    else if (code !== 0) error = err.trim() || `Claude stopped with code ${code}`;
    onExit(error && error.slice(0, 1000), moved);
  };
  child.on('error', (e) => finish(null, e));
  child.on('close', (code) => finish(code));
  return { kill: () => killTree(child) };
}
module.exports = { launch, buildArgs };
