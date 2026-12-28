'use strict';
const { parseCommand, isAllowed } = require('./command');
const REGRESSION = '__regression';
const filled = (x) => typeof x === 'string' && x.trim().length > 0;
const item = (id, text, problems) => ({ id, text, ok: problems.length === 0, problems });

function gate1({ spec, openQuestions, deps, reviewed, onHold, allowed }) {
  const ac = spec.criteria || [], tc = spec.testCases || [], wf = spec.workflow || {};
  const p3 = ac.filter((a) => !tc.some((t) => (t.criteria || []).includes(a.id))).map((a) => `${a.id} chưa có test case`);
  const p2 = ac.length ? [] : ['Chưa có acceptance criteria'];
  for (const a of ac) for (const [k, n] of [['given', 'Given'], ['when', 'When'], ['then', 'Then']])
    if (!filled(a[k])) p2.push(`${a.id} thiếu ${n}`);
  if (new Set(ac.map((a) => a.id)).size !== ac.length) p2.push('Mã AC bị trùng');
  const p4 = [];
  if (new Set(tc.map((t) => t.id)).size !== tc.length) p4.push('Mã test case bị trùng');
  for (const t of tc) {
    for (const [k, n] of [['title', 'tên'], ['precondition', 'điều kiện đầu'], ['steps', 'các bước'], ['expected', 'kết quả mong đợi']])
      if (!filled(t[k])) p4.push(`${t.id} thiếu ${n}`);
    if (!['ui', 'terminal'].includes(t.evidenceType)) p4.push(`${t.id} thiếu loại bằng chứng`);
    if (!(t.criteria || []).length) p4.push(`${t.id} chưa gắn với AC nào`);
    for (const c of t.criteria || []) if (!ac.some((a) => a.id === c)) p4.push(`${t.id} trỏ tới ${c} không tồn tại`);
    if (filled(t.manualReason)) continue;
    const c = parseCommand(t.command);
    if (c.error) p4.push(`${t.id}: ${c.error}`);
    else if (!isAllowed(t.command, allowed)) p4.push(`${t.id}: lệnh "${t.command}" chưa được cho phép`);
  }
  const p5 = [];
  if (typeof wf.needed !== 'boolean') p5.push('Chưa kết luận có cần workflow hay không');
  if (!filled(wf.reason)) p5.push('Thiếu lý do cho kết luận về workflow');
  if (wf.needed === true) {
    if (!filled(wf.mermaid)) p5.push('Thiếu sơ đồ workflow');
    else if (wf.error) p5.push(`Sơ đồ không hiển thị được: ${wf.error}`);
  }
  return [
    item('G1-1', 'Không còn câu hỏi chưa trả lời', openQuestions ? [`Còn ${openQuestions} câu hỏi`] : []),
    item('G1-2', 'Acceptance criteria đầy đủ', p2),
    item('G1-3', 'Mỗi AC có test case', p3),
    item('G1-4', 'Test case đầy đủ và chạy được', p4),
    item('G1-5', 'Đã xác định workflow', p5),
    item('G1-6', 'Rà soát độc lập đạt', reviewed ? [] : ['Chưa đạt rà soát']),
    item('G1-7', 'Các task phụ thuộc đã Done', deps.filter((d) => d.col !== 'done').map((d) => `Đang chờ ${d.key}`)),
    item('G1-8', 'Không bị tạm giữ', onHold ? ['Đang tạm giữ'] : []),
  ];
}

// runs: lần chạy mới nhất của từng test case, đúng phiên bản đặc tả và đúng commit đang xét.
function gate2({ spec, runs, pr, headSha, regressionCommand, summary }) {
  const tc = spec.testCases || [], by = new Map(runs.map((r) => [r.tc_id, r]));
  const reg = by.get(REGRESSION);
  return [
    item('G2-1', 'Có PR đang mở', pr && pr.state === 'OPEN' ? [] : ['Chưa có PR đang mở']),
    item('G2-2', 'Mọi test case có kết quả', tc.filter((t) => !by.has(t.id)).map((t) => `${t.id} chưa có kết quả ở commit mới nhất`)),
    item('G2-3', 'Mọi test case đều đạt', tc.filter((t) => by.has(t.id) && !by.get(t.id).passed).map((t) => `${t.id} không đạt`)),
    item('G2-4', 'Mỗi test case có hình', tc.filter((t) => !by.has(t.id) || !by.get(t.id).images.length).map((t) => `${t.id} thiếu hình`)),
    item('G2-5', 'Bằng chứng đúng commit của PR', !headSha ? ['Chưa có commit'] : pr && pr.headRefOid === headSha ? [] : ['PR chưa có commit mới nhất']),
    item('G2-6', 'Bộ test sẵn có vẫn đạt', !regressionCommand ? [] : !reg ? ['Chưa chạy bộ test của project'] : reg.passed ? [] : ['Bộ test của project không đạt']),
    item('G2-7', 'PR không xung đột', pr && pr.mergeable === 'MERGEABLE' ? [] : [pr && pr.mergeable === 'CONFLICTING' ? 'PR đang xung đột với nhánh chính' : 'GitHub chưa xác nhận PR merge được']),
    item('G2-8', 'Có tóm tắt thay đổi', filled(summary) ? [] : ['Thiếu tóm tắt']),
  ];
}

function gate3({ spec, runs, pr, headSha }) {
  const tc = spec.testCases || [], ids = new Set(tc.map((t) => t.id));
  const by = new Map(runs.filter((r) => r.tc_id !== REGRESSION).map((r) => [r.tc_id, r]));
  const good = (t) => by.get(t.id) && by.get(t.id).passed && by.get(t.id).images.length > 0;
  const p2 = [];
  for (const a of spec.criteria || []) {
    const mine = tc.filter((t) => t.criteria.includes(a.id));
    if (!mine.length || !mine.every(good)) p2.push(`${a.id} chưa đủ test case đạt và có hình`);
  }
  return [
    item('G3-1', 'Test đã chạy khớp với test đã định nghĩa', [
      ...tc.filter((t) => !by.has(t.id)).map((t) => `Thiếu ${t.id}`),
      ...[...by.keys()].filter((k) => !ids.has(k)).map((k) => `Thừa ${k}`)]),
    item('G3-2', 'Mỗi AC có đủ test đạt và hình', p2),
    item('G3-3', 'PR vẫn là commit đã test', pr && pr.state === 'OPEN' && headSha && pr.headRefOid === headSha ? [] : ['PR đã đổi hoặc không còn mở']),
    item('G3-4', 'Đã xác nhận các test Claude tự báo', [...by.values()].filter((r) => r.source === 'claude' && !r.confirmed).map((r) => `${r.tc_id} chờ bạn xác nhận`)),
  ];
}
const passed = (g) => g.every((x) => x.ok);
const missing = (g) => g.flatMap((x) => x.problems.map((p) => `${x.id}: ${p}`));
module.exports = { gate1, gate2, gate3, passed, missing, REGRESSION };
