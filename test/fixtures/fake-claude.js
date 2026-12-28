#!/usr/bin/env node
'use strict';
// Fake Claude: reads the same flags as the real one, connects to MCP with the official SDK, then follows a script.
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const root = process.env.FAKE_SDK_ROOT;
const { Client } = require(require.resolve('@modelcontextprotocol/sdk/client/index.js', { paths: [root] }));
const { StreamableHTTPClientTransport } = require(require.resolve('@modelcontextprotocol/sdk/client/streamableHttp.js', { paths: [root] }));
const a = process.argv.slice(2), opt = (n) => (a.includes(n) ? a[a.indexOf(n) + 1] : null);
if (a[0] === '--version') { console.log('fake'); process.exit(0); }
const AUTH = process.env.FAKE_LOG + '.claude-auth', need = (process.env.FAKE_SCENARIO || '').includes('login');
if (a[1] === 'status') process.exit(need && !fs.existsSync(AUTH) ? 1 : 0);
if (a[1] === 'login') {
  console.log("Opening browser to sign in\nIf the browser didn't open, visit:\nhttps://claude.ai/oauth/authorize?code=true\n"); process.stdout.write('Paste code here if prompted > ');
  process.stdin.once('data', (d) => { if (String(d).trim() !== 'good#code') { console.log('Invalid code'); process.exit(1); } fs.writeFileSync(AUTH, ''); process.exit(0); });
  return;
}
const say = (o) => process.stdout.write(JSON.stringify(o) + '\n');
const sh = (...x) => execFileSync(x[0], x.slice(1), { encoding: 'utf8' });
const S = process.env.FAKE_SCENARIO || '';
(async () => {
  const prompt = fs.readFileSync(0, 'utf8'), sid = opt('--resume') || opt('--session-id');
  fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify({ sid, resume: !!opt('--resume'), prompt, args: a, cwd: process.cwd() }) + '\n');
  if (need && !fs.existsSync(AUTH)) { say({ type: 'system', subtype: 'init', session_id: sid }); say({ type: 'result', subtype: 'success', is_error: true, result: 'Failed to authenticate: OAuth session expired and could not be refreshed' }); process.exit(1); }
  if (S.includes('crash') && !fs.existsSync(process.env.FAKE_LOG + '.ok')) { console.error('Credit balance too low'); process.exit(1); }
  const srv = JSON.parse(fs.readFileSync(opt('--mcp-config'), 'utf8')).mcpServers.tracker;
  const c = new Client({ name: 'fake', version: '1' });
  await c.connect(new StreamableHTTPClientTransport(new URL(srv.url), { requestInit: { headers: srv.headers } }));
  say({ type: 'system', subtype: 'init', session_id: sid });
  const names = (await c.listTools()).tools.map((t) => t.name);
  const t = async (name, args = {}) => { say({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'mcp__tracker__' + name, input: args }] } }); const r = await c.callTool({ name, arguments: args }, undefined, { timeout: 3e5 }); const text = r.content[0].text; fs.appendFileSync(process.env.FAKE_LOG + '.tools', `${name}${r.isError ? ' ERR' : ''}: ${text}\n---\n`); return { text, err: !!r.isError }; };
  const spec = (n, extra = {}) => ({ description: `Add function ${n}`, workflow: { needed: true, reason: 'Has an error branch', mermaid: 'flowchart LR\n A[Input]-->B{Valid?}\n B-->|Yes|C[Result]\n B-->|No|D[Error]' },
    criteria: [{ id: 'AC-1', given: 'two numbers', when: `calling ${n}`, then: 'returns the right result' }, { id: 'AC-2', given: 'an argument is text', when: `calling ${n}`, then: 'throws TypeError' }],
    testCases: [
      { id: 'TC-1', title: 'Right result', criteria: ['AC-1'], precondition: 'Module exists', steps: `Call ${n}(4,2)`, expected: 'Right value', command: `node --test test/${n}-ok.test.js`, evidenceType: 'terminal' },
      { id: 'TC-2', title: 'Wrong argument', criteria: ['AC-2'], precondition: 'Module exists', steps: `Call ${n}("a",2)`, expected: 'TypeError', command: `node --test test/${n}-err.test.js`, evidenceType: 'terminal' },
      ...(S.includes('manual') ? [{ id: 'TC-3', title: 'Look at the UI', criteria: ['AC-1'], precondition: 'Open app', steps: 'Look', expected: 'Right layout', evidenceType: 'ui', manualReason: 'Needs human eyes' }] : [])], ...extra });
  if (names.includes('get_board')) {
    const txt = (x) => say({ type: 'assistant', message: { content: [{ type: 'text', text: x }] } });
    if (prompt.includes('slow')) await new Promise(() => setInterval(() => {}, 1e3));
    if (prompt.includes('permission')) { const r = await t('approve', { tool_name: 'Bash', input: { command: 'git tag v1', description: 'Create the tag v1' } }); txt(/allow/.test(r.text) ? 'Tag **v1** created.' : 'Not allowed.'); }
    else if (prompt.includes('change DEM-1')) { await t('change_task', { key: 'dem-1', instruction: 'Return strings' }); txt('Revising DEM-1.'); }
    else { const b = JSON.parse((await t('get_board')).text); txt(`The board has ${b.tasks.length} tasks. Run \`npm test\` to check.\n\n\`\`\`sh\nnpm test\n\`\`\``); }
  } else if (names.includes('create_tasks')) {
    if (prompt.includes('<request>')) await t('ask_user', { question: 'Should argument types be checked?', options: ['No', 'Yes'], recommended: 'Yes', reason: 'Wrong types are a common source of bugs.' });
    else {
      const bad = spec('add'); bad.testCases[0].criteria = ['AC-9'];
      const r = await t('create_tasks', { tasks: [{ title: 'Bad', ...bad }] }); if (!r.err) throw new Error('should be rejected');
      await t('create_tasks', { tasks: [{ title: 'Add function add', ...spec('add') }, { title: 'Add function sub', dependsOn: [0], ...spec('sub') }] });
    }
  } else if (names.includes('update_task_spec')) {
    await t('update_task_spec', spec(prompt.includes('Add function sub') ? 'sub' : 'add', { description: 'Revised as suggested' }));
  } else if (names.includes('submit_review')) {
    if (S.includes('strict')) await t('submit_review', { passed: false, issues: [{ type: 'fix', text: 'Still ambiguous' }] });
    else if (S.includes('reviewask') && !prompt.includes('Revised as suggested')) await t('submit_review', { passed: false, issues: [{ type: 'question', text: 'Should results be rounded?', options: ['Yes', 'No'], recommended: 'No' }] });
    else await t('submit_review', { passed: true });
  } else {
    const ctx = JSON.parse((await t('get_context')).text), n = /Add function (\w+)|test\/(\w+)-ok/.exec(JSON.stringify(ctx.task.spec)).slice(1).find(Boolean);
    if (S.includes('perm') && !prompt.includes('did not accept')) { const r = await t('approve', { tool_name: 'Bash', input: { command: 'npm audit' } }); fs.appendFileSync(process.env.FAKE_LOG + '.perm', r.text); }
    if (S.includes('hang') && !opt('--resume')) await new Promise(() => setInterval(() => {}, 1e3));
    fs.mkdirSync('src', { recursive: true }); fs.mkdirSync('test', { recursive: true });
    const op = n === 'add' ? '+' : '-';
    fs.writeFileSync(`src/${n}.js`, `module.exports=(a,b)=>{if(typeof a!=='number')throw new TypeError('number');return a${op}b};${/did not accept|conflicts with/.test(prompt) ? '\n// fixed' : ''}\n`);
    fs.writeFileSync(`test/${n}-ok.test.js`, `require('node:test')('ok',()=>require('assert').equal(require('../src/${n}')(4,2),${S.includes('failtest') ? 99 : n === 'add' ? 6 : 2}))\n`);
    fs.writeFileSync(`test/${n}-err.test.js`, `require('node:test')('err',()=>require('assert').throws(()=>require('../src/${n}')('a',2),TypeError))\n`);
    const dirty = await t('open_pr', { title: 'x', body: 'y' }); if (!dirty.err) throw new Error('should require a commit');
    sh('git', 'add', '-A'); try { sh('git', 'commit', '-qm', `feat: ${n}`); } catch {}
    const early = await t('request_finish', { summary: 'Add function' }); if (!/NOT moved/.test(early.text)) throw new Error('should report missing items: ' + early.text);
    await t('open_pr', { title: `Add ${n}`, body: 'Body' });
    if (S.includes('failtest')) { for (let i = 0; i < 3; i++) await t('run_test_cases', {}); const r = await t('run_test_cases', {}); if (!r.err) throw new Error('should block after 3 failures'); await t('ask_user', { question: 'Tests fail, what now?', options: ['Change the requirement', 'Look again'], recommended: 'Look again', reason: 'r' }); }
    else {
      await t('run_test_cases', {});
      if (S.includes('manual')) { const f = path.join(a[a.indexOf('--add-dir') + 2], 'x.png'); fs.writeFileSync(f, Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(200)])); const out = await t('attach_evidence', { testCaseId: 'TC-3', imagePath: '/etc/hostname', actual: 'x' }); if (!out.err) throw new Error('should block outside paths'); await t('attach_evidence', { testCaseId: 'TC-3', imagePath: f, actual: 'Layout is right' }); }
      await t('request_finish', { summary: `Add function ${n} with type checks` });
    }
  }
  say({ type: 'result', subtype: 'success', is_error: false, result: 'done' });
  await c.close(); process.exit(0);
})().catch((e) => { console.error(e.stack); fs.appendFileSync(process.env.FAKE_LOG + '.tools', 'CRASH ' + e.stack); process.exit(1); });
