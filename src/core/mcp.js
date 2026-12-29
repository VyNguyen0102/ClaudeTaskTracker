'use strict';
const http = require('node:http');
const crypto = require('node:crypto');
const str = { type: 'string' };
const obj = (properties, required = Object.keys(properties)) => ({ type: 'object', properties, required });
const arr = (items) => ({ type: 'array', items });
const SPEC = {
  description: { ...str, description: 'Markdown with sections Goal, Changes, Out of scope, Notes' },
  workflow: obj({ needed: { type: 'boolean' }, reason: str, mermaid: str }, ['needed', 'reason']),
  criteria: arr(obj({ id: str, given: str, when: str, then: str })),
  testCases: arr(obj({ id: str, title: str, criteria: arr(str), precondition: str, steps: str, expected: str, command: str,
    evidenceType: { type: 'string', enum: ['ui', 'terminal'] }, manualReason: str },
  ['id', 'title', 'criteria', 'precondition', 'steps', 'expected', 'evidenceType'])),
};
const TOOLS = [
  { name: 'get_context', kinds: ['interview', 'refine', 'review', 'execute'], description: 'Read the request, spec, answers, test results and what is still missing.', inputSchema: obj({}) },
  { name: 'ask_user', kinds: ['interview', 'refine', 'execute'], description: 'Send one question to the user. Returns immediately; end your turn after asking, the app resumes this session when answers arrive.', inputSchema: obj({ question: str, options: { ...arr(str), description: '2 to 4 short choices' }, recommended: { ...str, description: 'The option you recommend, copied exactly from options' }, reason: { ...str, description: 'One short sentence on why you recommend it' } }, ['question', 'options', 'recommended', 'reason']) },
  { name: 'create_tasks', kinds: ['interview'], description: 'Create all tasks for this request. Call once, when everything is clear.', inputSchema: obj({ tasks: arr(obj({ title: str, dependsOn: { ...arr({ type: 'integer' }), description: 'Positions (from 0) in this same list of tasks that must finish first' }, ...SPEC }, ['title', ...Object.keys(SPEC)])) }) },
  { name: 'update_task_spec', kinds: ['refine'], description: 'Replace the full spec of the task being revised.', inputSchema: obj({ title: str, ...SPEC }, Object.keys(SPEC)) },
  { name: 'submit_review', kinds: ['review'], description: 'Submit the review result. Call once.', inputSchema: obj({ passed: { type: 'boolean' }, issues: arr(obj({ type: { type: 'string', enum: ['question', 'fix'] }, text: str, options: { ...arr(str), description: 'For type question: 2 to 4 short choices' }, recommended: { ...str, description: 'For type question: the option you recommend, copied exactly' }, reason: str }, ['type', 'text'])) }, ['passed']) },
  { name: 'open_pr', kinds: ['execute'], description: 'The app pushes the task branch and creates or updates the PR. Commit first.', inputSchema: obj({ title: str, body: str }) },
  { name: 'run_test_cases', kinds: ['execute'], description: 'The app runs the test case commands on the current commit and stores evidence. Leave ids empty to run all.', inputSchema: obj({ ids: arr(str) }, []) },
  { name: 'attach_evidence', kinds: ['execute'], description: 'Submit a screenshot for a test case that has manualReason.', inputSchema: obj({ testCaseId: str, imagePath: str, actual: str }) },
  { name: 'request_finish', kinds: ['execute'], description: 'Ask to move the task to Finished. The app checks and returns what is missing.', inputSchema: obj({ summary: { ...str, description: 'Markdown bullet list of the changes' } }) },
  { name: 'return_to_todo', kinds: ['execute'], description: 'Send the task back to Todo because the requirement is wrong, contradictory or must change.', inputSchema: obj({ reason: str }) },
  { name: 'get_board', kinds: ['chat'], description: 'Read all tasks on the board with their column, status, what is missing, PR and open questions.', inputSchema: obj({}) },
  { name: 'new_request', kinds: ['chat'], description: 'Start a new request on the board. The app interviews the user, then splits it into tasks.', inputSchema: obj({ content: str }) },
  { name: 'change_task', kinds: ['chat'], description: 'Send a task back to be revised with the given instruction. Works for any task that is not Done.', inputSchema: obj({ key: str, instruction: str }) },
  { name: 'hold_task', kinds: ['chat'], description: 'Hold a Todo task or release it.', inputSchema: obj({ key: str, hold: { type: 'boolean' } }) },
  { name: 'retry_task', kinds: ['chat'], description: 'Retry a task that shows an error.', inputSchema: obj({ key: str }) },
  { name: 'approve', kinds: ['execute', 'chat'], hidden: true, description: 'Used by Claude Code to ask for permission. Do not call it yourself.', inputSchema: { type: 'object', properties: { tool_name: str, input: { type: 'object' }, tool_use_id: str }, required: ['tool_name', 'input'] } },
];
for (const t of TOOLS) if (t.hidden) t.kindsServed = t.kinds, t.kinds = [];
const servedTo = (t, kind) => (t.kindsServed || t.kinds).includes(kind);
const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

function startMcp({ findSession, call, port = 0 }) {
  const server = http.createServer(async (req, res) => {
    const deny = (code, text) => { res.writeHead(code, { 'Content-Type': 'text/plain' }); res.end(text); };
    // Web pages in a browser on this machine can reach this port too, so check Host and Origin.
    if (!/^127\.0\.0\.1(:\d+)?$/.test(req.headers.host || '') || req.headers.origin) return deny(403, 'forbidden');
    const token = (/^Bearer (.+)$/.exec(req.headers.authorization || '') || [])[1] || '';
    const session = token && findSession(token);
    if (!session) return deny(401, 'unauthorized');
    if (req.url !== '/mcp') return deny(404, 'not found');
    if (req.method !== 'POST') return deny(405, 'POST only');
    let body = '';
    req.setEncoding('utf8');
    try { for await (const d of req) { body += d; if (body.length > 5e6) return deny(413, 'too large'); } } catch { return; }
    let m; try { m = JSON.parse(body); } catch { return deny(400, 'bad json'); }
    if (!m || Array.isArray(m) || typeof m.method !== 'string') return deny(400, 'bad request');
    if (m.id === undefined) { res.writeHead(202); return res.end(); }
    const ok = (result) => ({ jsonrpc: '2.0', id: m.id, result });
    const json = (x) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(x)); };
    if (m.method === 'initialize') {
      const want = m.params && m.params.protocolVersion;
      return json(ok({ protocolVersion: VERSIONS.includes(want) ? want : VERSIONS[0], capabilities: { tools: {} }, serverInfo: { name: 'tracker', version: '0.2.0' } }));
    }
    if (m.method === 'ping') return json(ok({}));
    if (m.method === 'tools/list') return json(ok({ tools: TOOLS.filter((t) => servedTo(t, session.kind)).map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) }));
    if (m.method !== 'tools/call') return json({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Method not found' } });
    // Waiting for the user's permission can take long: send headers now and keep the connection open with SSE.
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
    res.write(': ok\n\n');
    const beat = setInterval(() => res.write(': wait\n\n'), 15000);
    const gone = new AbortController();
    res.on('close', () => { clearInterval(beat); gone.abort(); });
    let result;
    try {
      const { name, arguments: args = {} } = m.params || {};
      const tool = TOOLS.find((t) => t.name === name && servedTo(t, session.kind));
      if (!tool) throw new Error(`This session cannot use the tool ${name}`);
      for (const k of tool.inputSchema.required || []) if (args[k] === undefined) throw new Error(`Missing parameter ${k}`);
      const r = await call(session, name, args, gone.signal);
      result = { content: [{ type: 'text', text: typeof r === 'string' ? r : JSON.stringify(r, null, 2) }] };
    } catch (e) { result = { content: [{ type: 'text', text: e.message }], isError: true }; }
    clearInterval(beat);
    res.end(`event: message\ndata: ${JSON.stringify(ok(result))}\n\n`);
  });
  server.requestTimeout = 0;
  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(port, '127.0.0.1', () => resolve({ port: server.address().port, close: () => { server.closeAllConnections(); server.close(); } }));
  });
}
const newToken = () => crypto.randomBytes(32).toString('hex');
module.exports = { TOOLS, startMcp, newToken };
