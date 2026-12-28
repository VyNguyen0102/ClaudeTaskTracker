'use strict';
const http = require('node:http');
const crypto = require('node:crypto');
const str = { type: 'string' };
const obj = (properties, required = Object.keys(properties)) => ({ type: 'object', properties, required });
const arr = (items) => ({ type: 'array', items });
const SPEC = {
  description: str,
  workflow: obj({ needed: { type: 'boolean' }, reason: str, mermaid: str }, ['needed', 'reason']),
  criteria: arr(obj({ id: str, given: str, when: str, then: str })),
  testCases: arr(obj({ id: str, title: str, criteria: arr(str), precondition: str, steps: str, expected: str, command: str,
    evidenceType: { type: 'string', enum: ['ui', 'terminal'] }, manualReason: str },
  ['id', 'title', 'criteria', 'precondition', 'steps', 'expected', 'evidenceType'])),
};
const TOOLS = [
  { name: 'get_context', kinds: ['interview', 'refine', 'review', 'execute'], description: 'Đọc yêu cầu, đặc tả, câu trả lời, kết quả test và các điều kiện còn thiếu.', inputSchema: obj({}) },
  { name: 'ask_user', kinds: ['interview', 'refine', 'execute'], description: 'Gửi một câu hỏi tới người dùng. Trả về ngay; hãy kết thúc lượt sau khi hỏi xong, app sẽ tiếp tục phiên khi có câu trả lời.', inputSchema: obj({ question: str, options: { ...arr(str), description: 'Tối đa 4 lựa chọn gợi ý, có thể bỏ trống' } }, ['question']) },
  { name: 'create_tasks', kinds: ['interview'], description: 'Tạo toàn bộ task của yêu cầu này. Chỉ gọi một lần, khi mọi điểm đã rõ.', inputSchema: obj({ tasks: arr(obj({ title: str, dependsOn: { ...arr({ type: 'integer' }), description: 'Vị trí (từ 0) của các task phải xong trước, trong chính danh sách này' }, ...SPEC }, ['title', ...Object.keys(SPEC)])) }) },
  { name: 'update_task_spec', kinds: ['refine'], description: 'Thay toàn bộ đặc tả của task đang sửa.', inputSchema: obj({ title: str, ...SPEC }, Object.keys(SPEC)) },
  { name: 'submit_review', kinds: ['review'], description: 'Nộp kết quả rà soát. Chỉ gọi một lần.', inputSchema: obj({ passed: { type: 'boolean' }, issues: arr(obj({ type: { type: 'string', enum: ['question', 'fix'] }, text: str, options: arr(str) }, ['type', 'text'])) }, ['passed']) },
  { name: 'open_pr', kinds: ['execute'], description: 'App push nhánh của task và tạo hoặc cập nhật PR. Phải commit trước.', inputSchema: obj({ title: str, body: str }) },
  { name: 'run_test_cases', kinds: ['execute'], description: 'App tự chạy lệnh của các test case ở commit hiện tại và lưu bằng chứng. Bỏ trống ids để chạy tất cả.', inputSchema: obj({ ids: arr(str) }, []) },
  { name: 'attach_evidence', kinds: ['execute'], description: 'Nộp hình cho test case có manualReason.', inputSchema: obj({ testCaseId: str, imagePath: str, actual: str }) },
  { name: 'request_finish', kinds: ['execute'], description: 'Yêu cầu chuyển task sang Finished. App kiểm tra và trả về các mục còn thiếu.', inputSchema: obj({ summary: str }) },
  { name: 'return_to_todo', kinds: ['execute'], description: 'Trả task về Todo vì yêu cầu sai, mâu thuẫn hoặc cần đổi.', inputSchema: obj({ reason: str }) },
  { name: 'approve', kinds: ['execute'], hidden: true, description: 'Dành cho Claude Code hỏi quyền. Không tự gọi.', inputSchema: { type: 'object', properties: { tool_name: str, input: { type: 'object' }, tool_use_id: str }, required: ['tool_name', 'input'] } },
];
for (const t of TOOLS) if (t.hidden) t.kindsServed = t.kinds, t.kinds = [];
const servedTo = (t, kind) => (t.kindsServed || t.kinds).includes(kind);
const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];

function startMcp({ findSession, call, port = 0 }) {
  const server = http.createServer(async (req, res) => {
    const deny = (code, text) => { res.writeHead(code, { 'Content-Type': 'text/plain' }); res.end(text); };
    // Trang web trong trình duyệt trên cùng máy cũng gọi được cổng này, nên kiểm tra Host và Origin.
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
      return json(ok({ protocolVersion: VERSIONS.includes(want) ? want : VERSIONS[0], capabilities: { tools: {} }, serverInfo: { name: 'tracker', version: '0.1.0' } }));
    }
    if (m.method === 'ping') return json(ok({}));
    if (m.method === 'tools/list') return json(ok({ tools: TOOLS.filter((t) => servedTo(t, session.kind)).map(({ name, description, inputSchema }) => ({ name, description, inputSchema })) }));
    if (m.method !== 'tools/call') return json({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Method not found' } });
    // Chờ người dùng cấp quyền có thể rất lâu: gửi header ngay và giữ kết nối bằng SSE.
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
    res.write(': ok\n\n');
    const beat = setInterval(() => res.write(': wait\n\n'), 15000);
    const gone = new AbortController();
    res.on('close', () => { clearInterval(beat); gone.abort(); });
    let result;
    try {
      const { name, arguments: args = {} } = m.params || {};
      const tool = TOOLS.find((t) => t.name === name && servedTo(t, session.kind));
      if (!tool) throw new Error(`Phiên này không được dùng tool ${name}`);
      for (const k of tool.inputSchema.required || []) if (args[k] === undefined) throw new Error(`Thiếu tham số ${k}`);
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
