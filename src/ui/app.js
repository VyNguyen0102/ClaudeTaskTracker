'use strict';
const $ = (s, r = document) => r.querySelector(s);
const h = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const COLS = [['todo', 'Todo'], ['doing', 'Doing'], ['finished', 'Finished'], ['done', 'Done']];
const S = { view: 'board', project: null, data: null, task: null, detail: null, tab: 'req', drafts: {}, images: {}, checks: {} };
if (api.mac) document.body.classList.add('mac');
mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: 'neutral', suppressErrorRendering: true });

let toastTimer;
function toast(t) { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => e.classList.remove('on'), 5000); }
async function call(...a) { try { return await api.call(...a); } catch (e) { toast(e.message); throw e; } }
const chip = (l) => `<span class="chip ${h(l.tone)}">${h(l.text)}</span>`;

// Vẽ lại mà không làm mất chữ đang gõ, vị trí con trỏ và vị trí cuộn.
function paint(el, html) {
  if (el._html === html) return false;
  const a = document.activeElement, key = a && el.contains(a) && a.dataset.draft, sel = key && [a.selectionStart, a.selectionEnd];
  const act = a && el.contains(a) && !key && a.dataset.act && [a.dataset.act, a.dataset.id];
  const sc = [...el.querySelectorAll('[data-scroll]')].map((x) => [x.dataset.scroll, x.scrollTop, x.scrollLeft]);
  el.innerHTML = html; el._html = html;
  el.querySelectorAll('[data-draft]').forEach((x) => { if (S.drafts[x.dataset.draft] !== undefined) x.value = S.drafts[x.dataset.draft]; });
  if (key) { const n = el.querySelector(`[data-draft="${CSS.escape(key)}"]`); if (n) { n.focus(); n.setSelectionRange(...sel); } }
  if (act) { const n = [...el.querySelectorAll('[data-act]')].find((x) => x.dataset.act === act[0] && x.dataset.id === act[1]); if (n) n.focus({ preventScroll: true }); }
  for (const [k, t, l] of sc) { const n = el.querySelector(`[data-scroll="${k}"]`); if (n) { n.scrollTop = t; n.scrollLeft = l; } }
  return true;
}

async function refresh() {
  S.data = await call('snapshot', S.project);
  if (!S.data.projects.some((p) => p.id === S.project)) {
    S.project = S.data.projects[0]?.id ?? null;
    if (S.project) S.data = await call('snapshot', S.project);
  }
  if (S.task) { try { S.detail = await api.call('detail', S.task); } catch { S.task = null; } }
  render();
}
function render() { renderSide(); S.view === 'inbox' ? renderInbox() : renderBoard(); renderDrawer(); loginModal(); if (S.project && S.checked !== S.project) { S.checked = S.project; check(); } }
function renderSide() {
  const d = S.data;
  paint($('#side'), `<button class="nav ${S.view === 'inbox' ? 'on' : ''}" data-act="inbox"><span>Cần trả lời</span>${d.questions.length ? `<span class="count">${d.questions.length}</span>` : ''}</button>
  <div class="sec">Project</div>${d.projects.map((p) => `<button class="nav ${S.view === 'board' && p.id === S.project ? 'on' : ''}" data-act="project" data-id="${p.id}" title="${h(p.folder)}"><span>${h(p.name)}</span>${p.questions ? `<span class="count">${p.questions}</span>` : ''}</button>`).join('')}
  <button class="nav" data-act="add-project"><span>+ Thêm project</span></button>`);
}
function card(t) {
  const chips = [chip(t.label)];
  if (t.col === 'todo') chips.push(`<span class="chip">${t.acs} AC, ${t.tcs} test</span>`); else chips.push(`<span class="chip">${t.passed}/${t.tcs} test đạt</span>`);
  if (t.workflow) chips.push('<span class="chip">Workflow</span>');
  if (t.pr) chips.push(`<span class="chip">PR #${t.pr.number}</span>`);
  if (t.deps.length) chips.push(`<span class="chip">Sau ${h(t.deps.join(', '))}</span>`);
  return `<button class="card" draggable="true" data-act="open" data-id="${t.id}"><span class="k">${h(t.key)}</span><div class="t">${h(t.title)}</div><div class="d">${h(t.description)}</div><div class="chips">${chips.join('')}</div></button>`;
}
const fixBtn = (c, cls = '') => (c.act ? `<button class="${cls}" data-act="${h(c.act)}">${h(c.label)}</button>` : '');
function banner(p) {
  const L = S.data.login, q = S.data.questions.filter((x) => x.project_id === p.id).length;
  const ask = q ? `<div class="banner"><div class="grow"><b>Claude đang chờ bạn trả lời ${q} câu.</b></div><button class="primary" data-act="inbox">Trả lời</button></div>` : '';
  if (L && !S.loginOpen && L.status !== 'ok') return `${ask}<div class="banner"><div class="grow">${L.status === 'error' ? h(L.message) : L.kind === 'install-gh' ? `<b>Đang cài GitHub CLI.</b> ${h(L.message)}` : '<b>Đang chờ bạn đăng nhập.</b>'}</div><button data-act="show-login">Xem</button></div>`;
  return ask + setup(p);
}
function setup(p) {
  const c = S.checks[p.id]; if (!c) return '';
  const bad = c.filter((x) => !x.ok); if (!bad.length) return '';
  const n = bad.find((x) => x.act) || bad[0];
  return `<div class="banner"><div class="grow"><b>${h(n.name)}</b> ${h(n.fix)}${bad.length > 1 ? ` <span class="lbl">Còn ${bad.length} bước để chạy được task.</span>` : ''}</div>${fixBtn(n, 'primary')}</div>`;
}
const checksHtml = (c) => (c ? c.map((x) => `<div class="gate"><span class="${x.ok ? 'y' : 'n'}">${x.ok ? '✓' : '○'}</span><div class="row"><div class="grow">${h(x.name)}${x.ok ? '' : `<div class="lbl">${h(x.fix)}</div>`}</div>${fixBtn(x)}</div></div>`).join('') : 'Đang kiểm tra môi trường');
async function check(id = S.project) {
  if (!id) return;
  try { S.checks[id] = await api.call('checkProject', id); } catch (e) { return toast(e.message); }
  if ($('#checks') && id === S.project) $('#checks').innerHTML = checksHtml(S.checks[id]);
  if (S.data) render();
}
// Hộp đăng nhập: tự cập nhật theo trạng thái thật của lệnh đang chạy.
function loginModal() {
  const L = S.data && S.data.login, m = $('#modal'); if (!L) return;
  if (!S.loginOpen) { if (L.status === 'ok' && !S.closing) { S.closing = true; toast(L.kind === 'install-gh' ? 'Đã cài GitHub CLI' : 'Đăng nhập thành công'); call('cancelLogin').finally(() => { S.closing = false; check(); }); } return; }
  const N = { claude: 'Đăng nhập Claude', github: 'Đăng nhập GitHub', 'install-gh': 'Cài GitHub CLI' }[L.kind];
  if (L.status === 'ok') { S.loginOpen = false; if (m.open) m.close(); toast(L.kind === 'install-gh' ? 'Đã cài GitHub CLI' : 'Đăng nhập thành công'); call('cancelLogin').catch(() => {}); check(); return; }
  let body;
  if (L.status === 'error') body = `<p class="pre">${h(L.message)}</p><div class="end"><button data-act="cancel-login">Đóng</button><button class="primary" data-act="again-login" data-id="${h(L.kind)}">Thử lại</button></div>`;
  else if (L.kind === 'install-gh') body = `<p>${h(L.message || 'Đang bắt đầu')}</p><div class="end"><button data-act="cancel-login">Hủy</button><button class="primary" data-act="hide-login">Để chạy ngầm</button></div>`;
  else if (L.kind === 'github') body = L.code ? `<p>Nhập mã này vào trang GitHub vừa mở, rồi bấm cho phép:</p><div class="code">${h(L.code)}</div><p class="hint">Trang tiếp theo phải ghi "GitHub CLI". Chỉ dùng mã bạn tự nhìn thấy ở đây. App tự nhận biết khi bạn làm xong. Git trên máy này cũng sẽ dùng tài khoản này khi kết nối GitHub.</p><div class="end"><button data-act="cancel-login">Hủy</button><button data-act="hide-login">Để chạy ngầm</button><button data-act="copy-code" data-id="${h(L.code)}">Sao chép mã</button><button class="primary" data-act="open-login">Mở lại trang GitHub</button></div>` : '<p>Đang lấy mã từ GitHub.</p><div class="end"><button data-act="cancel-login">Hủy</button></div>';
  else body = `<p>Đăng nhập trên trang vừa mở trong trình duyệt. App tự nhận biết khi bạn làm xong.</p><p class="hint">Nếu trang đó đưa cho bạn một mã, dán vào đây:</p><div class="row"><input type="text" class="grow" style="width:auto" data-draft="login" aria-label="Mã đăng nhập" autocomplete="off" spellcheck="false"><button data-act="send-code">Gửi mã</button></div><div class="end"><button data-act="cancel-login">Hủy</button>${L.url ? '<button class="primary" data-act="open-login">Mở lại trang đăng nhập</button>' : ''}</div>`;
  if (!m.open) { m._html = null; m.showModal(); }
  m.className = ''; paint(m, `<h2>${N}</h2>${body}`);
}
function renderBoard() {
  const p = S.data.projects.find((x) => x.id === S.project);
  if (!p) return paint($('#main'), `<div class="center"><h2>Thêm project đầu tiên</h2><p>Chọn folder của một repo đã có trên GitHub. Claude sẽ làm việc trong folder đó.</p><button class="primary" data-act="add-project">Chọn folder</button></div>`);
  const reqs = S.data.requirements.map((r) => {
    const n = S.data.questions.filter((q) => q.requirement_id === r.id).length;
    return `<div class="card"><span class="k">Yêu cầu mới</span><div class="d pre">${h(r.content)}</div><div class="chips">${r.status === 'error' ? `<span class="chip bad">Lỗi</span></div><p class="hint pre">${h(r.error)}</p><div class="row">${/^Claude Code chưa đăng nhập/.test(r.error) ? '<button class="primary" data-act="login-claude">Đăng nhập Claude</button>' : ''}<button data-act="retry-req" data-id="${r.id}">Chạy lại</button></div>` : n ? `<button class="chip ask" data-act="inbox">${n} câu cần trả lời</button></div>` : '<span class="chip run">Đang phỏng vấn</span></div>'}</div>`;
  }).join('');
  paint($('#main'), `<div class="head"><h1>${h(p.name)}</h1>${p.paused ? '<span class="chip ask">Đang tạm dừng</span>' : ''}<button data-act="pause" data-id="${p.id}">${p.paused ? 'Chạy tiếp' : 'Tạm dừng'}</button><button data-act="settings">Cài đặt</button><button class="primary" data-act="new-req">Yêu cầu mới</button></div>
  ${banner(p)}<div class="board" data-scroll="board">${COLS.map(([c, n]) => {
    const l = S.data.tasks.filter((t) => t.col === c), extra = c === 'todo' ? reqs : '';
    const empty = { todo: 'Bấm "Yêu cầu mới" để bắt đầu.', doing: 'Task đủ điều kiện sẽ tự vào đây.', finished: 'Task chờ bạn nghiệm thu.', done: 'Task đã merge.' }[c];
    return `<section class="col c-${c}" data-col="${c}"><h2><i></i>${n} <b>${l.length}</b></h2>${extra}${l.map(card).join('')}${!l.length && !extra ? `<div class="empty">${empty}</div>` : ''}</section>`;
  }).join('')}</div>`);
}
function question(q) {
  const fixed = q.kind === 'permission' || q.kind === 'command', key = 'q' + q.id;
  return `<div class="box"><div class="row"><span class="chip">${h(q.project)}</span>${q.task_key ? `<button class="chip" data-act="open" data-id="${q.task_id}" data-project="${q.project_id}">${h(q.task_key)}</button>` : '<span class="chip">Phỏng vấn</span>'}</div>
  <p class="pre">${h(q.content)}</p>${fixed && q.payload?.command ? `<pre>${h(q.payload.command)}</pre>` : ''}
  <div class="row">${q.options.map((o) => `<button data-act="answer" data-id="${q.id}" data-value="${h(o)}">${h(o)}</button>`).join('')}</div>
  ${fixed ? '' : `<div class="row" style="margin-top:8px;align-items:flex-end"><textarea class="grow" style="flex-basis:300px" data-draft="${key}" aria-label="Câu trả lời" placeholder="Hoặc nhập câu trả lời"></textarea><button class="primary" data-act="send" data-id="${q.id}">Gửi</button></div>`}</div>`;
}
function renderInbox() {
  const q = S.data.questions;
  paint($('#main'), `<div class="head"><h1>Cần trả lời</h1></div><div class="list" data-scroll="inbox">${q.length ? q.map(question).join('') : '<div class="empty">Không có câu hỏi nào. Claude sẽ hỏi ở đây khi có điều chưa rõ.</div>'}</div>`);
}
const gateHtml = (g) => g.map((x) => `<div class="gate"><span class="${x.ok ? 'y' : 'n'}">${x.ok ? '✓' : '○'}</span><div>${h(x.text)}${x.problems.map((p) => `<div class="no">${h(p)}</div>`).join('')}</div></div>`).join('');
const thumbs = (r) => r.images.map((i) => `<button class="thumb" data-act="image" data-id="${i}" aria-label="Xem hình"><img data-img="${i}" alt="" ${S.images[i] ? `src="${S.images[i]}"` : ''}></button>`).join('');
function matrix(d) {
  const by = Object.fromEntries(d.runs.map((r) => [r.tc_id, r]));
  const rows = d.spec.testCases.map((t) => { const r = by[t.id]; return `<tr><td>${h(t.criteria.join(', '))}</td><td><b>${h(t.id)}</b> ${h(t.title)}</td><td>${h(t.expected)}</td><td>${r ? `${r.passed ? '<span class="chip ok">Đạt</span>' : '<span class="chip bad">Không đạt</span>'}<div class="pre hint">${h(r.source === 'claude' ? r.actual : r.passed ? '' : r.actual)}</div>${r.source === 'claude' ? `<label class="hint"><input type="checkbox" data-act="confirm" data-id="${r.id}" ${r.confirmed ? 'checked' : ''}> Claude tự báo, tôi xác nhận đạt</label>` : ''}` : '<span class="chip">Chưa chạy</span>'}</td><td>${r ? thumbs(r) : ''}</td></tr>`; }).join('');
  const reg = by[d.regression];
  return `<table><thead><tr><th>AC</th><th style="width:28%">Test case</th><th style="width:26%">Mong đợi</th><th>Thực tế</th><th>Hình</th></tr></thead><tbody>${rows}${reg ? `<tr><td></td><td>Bộ test của project</td><td>Đạt</td><td><span class="chip ${reg.passed ? 'ok' : 'bad'}">${reg.passed ? 'Đạt' : 'Không đạt'}</span></td><td>${thumbs(reg)}</td></tr>` : ''}</tbody></table>`;
}
function tabBody(d) {
  const s = d.spec;
  if (S.tab === 'req') {
    const n = { todo: 1, doing: 2, finished: 3 }[d.col];
    return `${n ? `<h3>${['', 'Điều kiện để sang Doing', 'Điều kiện để sang Finished', 'Điều kiện để sang Done'][n]}</h3><div class="box">${gateHtml(d.gates[n])}</div>` : ''}
    <h3>Mô tả</h3><div class="pre">${h(s.description)}</div>${d.summary ? `<h3>Tóm tắt thay đổi</h3><div class="pre">${h(d.summary)}</div>` : ''}<h3>Yêu cầu gốc</h3><div class="pre lbl">${h(d.requirement)}</div>`;
  }
  if (S.tab === 'ac') return s.criteria.map((a) => `<h3>${h(a.id)}</h3><div class="box"><p><span class="lbl">Given</span> ${h(a.given)}</p><p><span class="lbl">When</span> ${h(a.when)}</p><p><span class="lbl">Then</span> ${h(a.then)}</p></div>${s.testCases.filter((t) => t.criteria.includes(a.id)).map((t) => `<div class="box"><b>${h(t.id)} ${h(t.title)}</b><p><span class="lbl">Điều kiện đầu:</span> ${h(t.precondition)}</p><p class="pre"><span class="lbl">Các bước:</span> ${h(t.steps)}</p><p><span class="lbl">Mong đợi:</span> ${h(t.expected)}</p>${t.manualReason ? `<p><span class="lbl">Không tự động được:</span> ${h(t.manualReason)}</p>` : `<pre>${h(t.command)}</pre>`}</div>`).join('')}`).join('');
  if (S.tab === 'flow') return `<p>${s.workflow.needed ? '' : 'Task này không cần workflow. '}${h(s.workflow.reason)}</p>${s.workflow.needed ? '<div id="flow"></div>' : ''}`;
  if (S.tab === 'proof') return matrix(d);
  return `<h3>Hoạt động</h3>${d.events.map((e) => `<div class="box"><span class="lbl">${h(new Date(e.created_at).toLocaleString('vi-VN'))}, ${h(e.actor)}</span><div class="pre">${h(e.text)}</div></div>`).join('')}<h3>Claude đang làm gì</h3><pre style="max-height:none">${h(d.activity.join('\n') || 'Chưa có hoạt động trong lần mở app này.')}</pre>`;
}
async function renderDrawer() {
  const el = $('#drawer'), d = S.detail;
  el.hidden = !S.task || !d; if (el.hidden) { el._html = null; return; }
  const ready = d.col === 'finished' && d.gates[3].every((x) => x.ok);
  const acts = [];
  if (d.col === 'todo') acts.push(`<button data-act="hold" data-id="${d.id}" data-on="${d.on_hold ? '' : 1}">${d.on_hold ? 'Bỏ tạm giữ' : 'Tạm giữ'}</button>`);
  if (d.authError) acts.push('<button class="primary" data-act="login-claude">Đăng nhập Claude</button>');
  if (d.error) acts.push(`<button data-act="retry" data-id="${d.id}">Chạy lại</button>`); else if (d.active) acts.push(`<button data-act="stop" data-id="${d.id}">Dừng</button>`);
  if (d.col === 'finished') acts.push(`<button class="danger" data-act="reject">Không đạt</button><button class="primary" data-act="accept" data-id="${d.id}" ${ready && !d.busy ? '' : 'disabled'}>${d.busy ? 'Đang merge' : 'Done, merge PR'}</button>`);
  const changed = paint(el, `<div class="dh"><div class="row"><span class="lbl">${h(d.key)}</span>${chip(d.label)}<span class="lbl">Đặc tả v${d.spec_version}</span><span class="grow"></span>${d.pr ? `<button data-act="pr" data-id="${h(d.pr.url)}">Mở PR #${d.pr.number}</button>` : ''}${acts.join('')}<button class="plain" data-act="close" aria-label="Đóng">✕</button></div><h2>${h(d.title)}</h2>
  ${d.error || d.merge_error ? `<div class="box bad pre">${h(d.error || d.merge_error)}</div>` : ''}<div class="tabs">${[['req', 'Yêu cầu'], ['ac', 'AC và test case'], ['flow', 'Workflow'], ['proof', 'Bằng chứng'], ['log', 'Nhật ký']].map(([k, n]) => `<button class="${S.tab === k ? 'on' : ''}" data-act="tab" data-id="${k}">${n}</button>`).join('')}</div></div>
  <div class="db" data-scroll="d-${d.id}-${S.tab}">${tabBody(d)}</div>`);
  if (!changed) return;
  for (const i of el.querySelectorAll('img[data-img]')) if (!i.src) api.call('image', +i.dataset.img).then((u) => { S.images[i.dataset.img] = u; i.src = u; }, (e) => { i.parentElement.textContent = e.message; });
  if ($('#flow')) try { const r = await mermaid.render('m' + Date.now(), d.spec.workflow.mermaid); if ($('#flow')) $('#flow').innerHTML = r.svg; } catch (e) { if ($('#flow')) $('#flow').textContent = e.message; }
}
function modal(html, wide) { const m = $('#modal'); m.className = wide ? 'wide' : ''; m.innerHTML = html; m._html = null; if (!m.open) m.showModal(); $('textarea,input', m)?.focus(); }
const closeModal = () => $('#modal').close();
function openTask(id, tab) { S.task = id; S.detail = null; S.tab = tab || 'req'; refresh(); }
const project = () => S.data.projects.find((p) => p.id === S.project);

async function startLogin(kind) { S.loginOpen = true; delete S.drafts.login; try { await call('startLogin', kind); } catch (e) { S.loginOpen = false; throw e; } await refresh(); }

const acts = {
  inbox() { S.view = 'inbox'; S.task = null; render(); },
  project(b) { S.view = 'board'; S.project = +b.dataset.id; S.task = null; refresh(); },
  async 'add-project'() { const id = await call('pickProject'); if (id) { S.project = id; S.view = 'board'; await refresh(); } },
  open(b) { if (b.dataset.project) { S.view = 'board'; S.project = +b.dataset.project; } const t = S.data.tasks.find((x) => x.id === +b.dataset.id); openTask(+b.dataset.id, t && t.col === 'finished' ? 'proof' : 'req'); },
  close() { S.task = null; renderDrawer(); },
  tab(b) { S.tab = b.dataset.id; renderDrawer(); },
  pause() { const p = project(); call('updateProject', p.id, { paused: !p.paused }); },
  hold: (b) => call('hold', +b.dataset.id, !!b.dataset.on), stop: (b) => call('stopTask', +b.dataset.id),
  retry: (b) => call('retry', { taskId: +b.dataset.id }), 'retry-req': (b) => call('retry', { requirementId: +b.dataset.id }),
  confirm: (b) => call('confirmRun', +b.dataset.id, b.checked), pr: (b) => call('openUrl', b.dataset.id),
  async accept(b) { b.disabled = true; try { await call('accept', +b.dataset.id); toast('Đã merge PR'); } finally { refresh(); } },
  answer: (b) => call('answer', +b.dataset.id, b.dataset.value),
  async send(b) { const k = 'q' + b.dataset.id; await call('answer', +b.dataset.id, S.drafts[k] || ''); delete S.drafts[k]; },
  image: async (b) => modal(`<img src="${S.images[b.dataset.id] || await call('image', +b.dataset.id)}" alt="Bằng chứng test"><div class="end"><button data-act="cancel">Đóng</button></div>`, true),
  cancel: closeModal,
  'new-req'() { modal(`<h2>Yêu cầu mới</h2><textarea data-draft="req" rows="9" aria-label="Yêu cầu" placeholder="Mô tả điều bạn muốn. Chưa rõ hết cũng được, Claude sẽ hỏi lại."></textarea><div class="end"><button data-act="cancel">Hủy</button><button class="primary" data-act="save-req">Bắt đầu phỏng vấn</button></div>`); $('#modal textarea').value = S.drafts.req || ''; },
  async 'save-req'() { await call('addRequirement', S.project, S.drafts.req || ''); delete S.drafts.req; closeModal(); },
  reject() { modal(`<h2>Nghiệm thu không đạt</h2><textarea id="why" aria-label="Lý do" placeholder="Điều gì chưa đúng?"></textarea><p class="hint">Chọn "Làm sai yêu cầu" để Claude sửa ngay. Chọn "Đổi yêu cầu" để task về Todo và làm rõ lại.</p><div class="end"><button data-act="cancel">Hủy</button><button data-act="do-reject" data-id="change">Đổi yêu cầu</button><button class="primary" data-act="do-reject" data-id="wrong">Làm sai yêu cầu</button></div>`); },
  async 'do-reject'(b) { await call('reject', S.task, b.dataset.id, $('#why').value); closeModal(); },
  settings() {
    const p = project();
    modal(`<h2>Cài đặt ${h(p.name)}</h2><div class="hint">${h(p.folder)}</div><div class="box" id="checks" style="margin-top:12px">${checksHtml(S.checks[p.id])}</div>
    <label class="f"><span>Lệnh được phép</span><textarea id="s-cmd" rows="5" class="mono">${h(p.allowed.join('\n'))}</textarea><small>Mỗi dòng một lệnh. Lệnh bắt đầu bằng nội dung này sẽ chạy mà không hỏi.</small></label>
    <label class="f"><span>Lệnh chạy bộ test của project</span><input type="text" id="s-reg" value="${h(p.regression_command)}" placeholder="npm test"><small>Chạy trước khi sang Finished. Để trống nếu chưa có.</small></label>
    <label class="f"><span>Nhánh chính</span><input type="text" id="s-main" value="${h(p.main_branch)}"></label>
    <label class="f"><span>Model</span><input type="text" id="s-model" value="${h(p.model)}" placeholder="Mặc định của Claude Code"></label>
    <div class="end"><button class="danger" data-act="remove">Gỡ khỏi app</button><span class="grow"></span><button data-act="cancel">Hủy</button><button class="primary" data-act="save-settings">Lưu</button></div>`);
    check(p.id);
  },
  'login-claude': () => startLogin('claude'), 'login-github': () => startLogin('github'), 'install-gh': () => startLogin('install-gh'), 'again-login': (b) => startLogin(b.dataset.id),
  'hide-login'() { S.loginOpen = false; closeModal(); render(); }, 'show-login'() { S.loginOpen = true; render(); },
  'open-login': () => call('openLogin'), 'get-gh': () => call('openHelp', 'gh'), 'get-claude': () => call('openHelp', 'claude'),
  async 'copy-code'(b) { await navigator.clipboard.writeText(b.dataset.id); toast('Đã sao chép mã'); },
  async 'send-code'() { const c = S.drafts.login || ''; await call('sendLoginCode', c); delete S.drafts.login; toast('Đã gửi mã, đang kiểm tra'); },
  'cancel-login'() { S.loginOpen = false; delete S.drafts.login; closeModal(); return call('cancelLogin'); },
  async 'push-main'(b) { b.disabled = true; b.textContent = 'Đang đẩy lên'; try { await call('pushMain', S.project); toast('Đã đẩy code lên GitHub'); } finally { $('#main')._html = null; check(); } },
  async 'new-repo'() {
    const v = await call('previewRepo', S.project);
    modal(`<h2>Tạo repo trên GitHub</h2><p>${v.commits ? `App tạo repo mới và đưa lịch sử commit hiện có lên, gồm ${v.count} file.` : `App tạo repo mới, commit và đưa ${v.count} file trong folder lên.`}</p>
    <label class="f"><span>Tên repo</span><input type="text" id="r-name" value="${h(v.name)}"></label>
    <label class="f"><input type="checkbox" id="r-public"> Công khai, ai cũng xem được</label>
    ${v.secrets.length ? `<div class="box bad pre">Có file có thể chứa mật khẩu hoặc khóa:\n${h(v.secrets.join('\n'))}\nHãy thêm vào .gitignore rồi mở lại hộp này.</div>` : ''}
    <details><summary>Xem danh sách file</summary><pre>${h(v.files.join('\n'))}${v.count > v.files.length ? `\nvà ${v.count - v.files.length} file khác` : ''}</pre></details>
    <div class="end"><button data-act="cancel">Hủy</button><button class="primary" data-act="do-repo" ${v.secrets.length || !v.count ? 'disabled' : ''}>Tạo repo</button></div>`);
  },
  async 'do-repo'(b) { b.disabled = true; b.textContent = 'Đang tạo'; try { await call('createRepo', S.project, { name: $('#r-name').value.trim(), isPrivate: !$('#r-public').checked }); closeModal(); toast('Đã tạo repo'); } catch (e) { if (/^Đã tạo repo/.test(e.message)) closeModal(); throw e; } finally { b.disabled = false; b.textContent = 'Tạo repo'; check(); } },
  async 'save-settings'() { await call('updateProject', S.project, { allowed: $('#s-cmd').value.split('\n').map((x) => x.trim()).filter(Boolean), regression_command: $('#s-reg').value, main_branch: $('#s-main').value.trim(), model: $('#s-model').value.trim() }); closeModal(); },
  remove() { modal(`<h2>Gỡ project khỏi app?</h2><p>Các thẻ và lịch sử của project sẽ bị xóa khỏi app. Code trong folder và PR trên GitHub không đổi.</p><div class="end"><button data-act="cancel">Hủy</button><button class="danger" data-act="do-remove">Gỡ project</button></div>`); },
  async 'do-remove'() { await call('removeProject', S.project); closeModal(); S.project = null; S.task = null; refresh(); },
};
document.addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (b && acts[b.dataset.act]) Promise.resolve(acts[b.dataset.act](b)).catch(() => {}); });
document.addEventListener('input', (e) => { if (e.target.dataset.draft) S.drafts[e.target.dataset.draft] = e.target.value; });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('#modal').open && S.task) acts.close();
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && e.target.dataset?.draft) (e.target.closest('.box,dialog')?.querySelector('.primary'))?.click();
});
// Kéo thả không vượt được cổng: chỉ cho biết còn thiếu gì, hoặc mở phần nghiệm thu.
let drag = null;
document.addEventListener('dragstart', (e) => { const c = e.target.closest?.('.card[data-id]'); if (c) drag = +c.dataset.id; });
document.addEventListener('dragover', (e) => { const c = e.target.closest('.col'); document.querySelectorAll('.over').forEach((x) => x !== c && x.classList.remove('over')); if (c && drag) { e.preventDefault(); c.classList.add('over'); } });
document.addEventListener('dragend', () => { drag = null; document.querySelectorAll('.over').forEach((x) => x.classList.remove('over')); });
document.addEventListener('drop', (e) => {
  const c = e.target.closest('.col'), t = S.data.tasks.find((x) => x.id === drag); drag = null; if (!c || !t || c.dataset.col === t.col) return; e.preventDefault();
  if (t.col === 'finished' && c.dataset.col === 'done') { openTask(t.id, 'proof'); return toast('Xem bằng chứng rồi bấm "Done, merge PR"'); }
  toast(t.missing.length ? `Chưa chuyển được. Còn thiếu:\n${t.missing.join('\n')}` : 'App tự chuyển cột khi đủ điều kiện.');
});
$('#modal').addEventListener('cancel', (e) => { if (S.loginOpen) { e.preventDefault(); acts['hide-login'](); } });
window.addEventListener('focus', () => { if (S.project && (S.checks[S.project] || []).some((c) => !c.ok) && !S.loginOpen) check(); });
let pending = false;
api.onChanged(async () => { if (pending) return; pending = true; await new Promise((r) => setTimeout(r, 60)); pending = false; refresh().catch(() => {}); });
let actTimer; api.onActivity((a) => { if (a.taskId === S.task && S.tab === 'log') { clearTimeout(actTimer); actTimer = setTimeout(() => refresh().catch(() => {}), 400); } });
refresh();
