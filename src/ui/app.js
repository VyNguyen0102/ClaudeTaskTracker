'use strict';
const $ = (s, r = document) => r.querySelector(s);
const h = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const COLS = [['todo', 'Todo'], ['doing', 'Doing'], ['finished', 'Finished'], ['done', 'Done']];
const S = { view: 'board', project: null, data: null, task: null, detail: null, tab: 'req', drafts: {}, images: {}, imageReq: {}, checks: {}, att: {}, thumbs: {} };
if (api.mac) document.body.classList.add('mac');
mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: 'neutral', suppressErrorRendering: true });

let toastTimer;
// Errors stay until clicked; confirmations fade.
function toast(t, error) { const e = $('#toast'); e.textContent = t; e.classList.toggle('err', !!error); e.classList.add('on'); clearTimeout(toastTimer); if (!error) toastTimer = setTimeout(() => e.classList.remove('on'), 5000); }
$('#toast').addEventListener('click', () => $('#toast').classList.remove('on'));
async function call(...a) { try { return await api.call(...a); } catch (e) { toast(e.message, true); throw e; } }
const n = (x, w) => `${x} ${w}${x === 1 ? '' : 's'}`;
const chip = (l) => `<span class="chip ${h(l.tone)}">${h(l.text)}</span>`;

// Repaints without losing typed text, the caret or scroll positions.
// During an IME composition (Telex, VNI) the area holding the focus waits until the composition ends.
function paint(el, html) {
  if (el._html === html) return false;
  if (S.composing && el.contains(document.activeElement)) { S.pendingRender = true; return false; }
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
  if (S.chatOpen && S.project) S.chat = await call('chat', S.project);
  render();
}
// When the last item in "Needs you" is handled, go back to the project it belonged to.
function leaveEmptyInbox() {
  const now = needs(); if (S.view === 'inbox' && S.needed > 0 && now === 0) { S.view = 'board'; const id = S.lastProject; if (id && id !== S.project && S.data.projects.some((p) => p.id === id)) { S.project = id; S.needed = 0; refresh(); return true; } }
  S.needed = now; return false;
}
function render() {
  if (leaveEmptyInbox()) return;
  // The search query belongs to one project: every way of switching projects ends here.
  if (S.searchProject !== S.project) { delete S.drafts.search; S.showClosed = false; S.searchProject = S.project; }
  renderSide(); S.view === 'inbox' ? renderInbox() : renderBoard(); renderDrawer(); renderChat(); renderBanners(); loginModal(); if (S.project && S.checked !== S.project) { S.checked = S.project; check(); } }
const needs = () => S.data.questions.length + S.data.approvals.length;
function renderSide() {
  const d = S.data;
  paint($('#side'), `<button class="nav ${S.view === 'inbox' ? 'on' : ''}" data-act="inbox"><span>Needs you</span>${needs() ? `<span class="count">${needs()}</span>` : ''}</button>
  <div class="sec">Project</div>${d.projects.map((p) => `<button class="nav ${S.view === 'board' && p.id === S.project ? 'on' : ''}" data-act="project" data-id="${p.id}" title="${h(p.folder)}"><span>${h(p.name)}</span>${p.questions ? `<span class="count">${p.questions}</span>` : ''}</button>`).join('')}
  <button class="nav" data-act="add-project"><span>+ Add project</span></button>`);
}
// Answers a request right where the user sees it: on the card, in the banner and in the task.
const isPerm = (q) => q.kind === 'permission' || q.kind === 'command';
const optBtns = (q) => [...q.options].sort((a, b) => (b === q.recommended) - (a === q.recommended)).map((o) => `<button class="${o === q.recommended || (isPerm(q) && o === 'Allow') ? 'primary' : ''}" data-act="answer" data-id="${q.id}" data-value="${h(o)}">${h(o)}${o === q.recommended ? ' <span class="sug">Suggested</span>' : ''}</button>`).join('');
const inline = (q) => `<div class="inl"><p class="pre">${h(q.content.replace(/^[A-Z]+\d*-\d+: /, ''))}</p>${isPerm(q) && q.payload?.command ? `<pre>${h(q.payload.command)}</pre>` : ''}<div class="row">${optBtns(q)}</div></div>`;
// An original pixel-art crab: X is shell, o is an eye.
const CRAB_PIXELS = ['X.X.......X.X', 'XXX.......XXX', '.X.........X.', '.X..X...X..X.', '.XXXXXXXXXXX.', '...XoXXXoX...', '...XXXXXXX...', '..X.X...X.X..', '.X..X...X..X.'];
const CRAB = `<span class="crab" role="img" aria-label="Working"><svg viewBox="0 0 13 9" shape-rendering="crispEdges" aria-hidden="true">${CRAB_PIXELS.flatMap((row, y) => [...row].map((c, x) => (c === '.' ? '' : `<rect x="${x}" y="${y}" width="1" height="1" fill="${c === 'o' ? '#1c211f' : 'currentColor'}"/>`))).join('')}</svg></span>`;
// The crab shows while someone works on the task: in Doing, without an error, in a project that is not paused.
const working = (t) => t.col === 'doing' && !['Error', 'Waiting for GitHub'].includes(t.label.text) && !S.data.projects.find((p) => p.id === S.project)?.paused;
function card(t) {
  const ask = S.data.questions.filter((q) => q.task_id === t.id), ok = S.data.approvals.find((a) => a.id === t.id);
  const chips = [chip(t.label)];
  if (working(t)) chips.push(CRAB, '<span class="chip run">Working</span>');
  if (t.col === 'todo') chips.push(`<span class="chip">${n(t.acs, 'AC')}, ${n(t.tcs, 'test')}</span>`); else chips.push(`<span class="chip">${t.passed}/${t.tcs} tests passed</span>`);
  if (t.workflow) chips.push('<span class="chip">Workflow</span>');
  if (t.pr) chips.push(`<span class="chip">PR #${t.pr.number}</span>`);
  if (t.deps.length) chips.push(`<span class="chip">After ${h(t.deps.join(', '))}</span>`);
  return `<div class="card" role="button" tabindex="0" draggable="true" data-act="open" data-id="${t.id}"><span class="k">${h(t.key)}</span><div class="t">${h(t.title)}</div><div class="d">${h(t.description)}</div><div class="chips">${chips.join('')}</div>${ask.map(inline).join('')}${ok ? `<div class="inl row"><button class="primary" data-act="accept" data-id="${t.id}" ${ok.ready && !ok.busy ? '' : 'disabled'}>${ok.busy ? 'Merging' : 'Approve and merge'}</button><button data-act="open" data-id="${t.id}">View evidence</button></div>` : ''}</div>`;
}
const chatBtn = () => `<button data-act="chat" class="${S.chatOpen ? 'on' : ''}" ${S.project ? '' : 'disabled'} title="Cmd+J">Chat</button>`;
const fixBtn = (c, cls = '') => { const busy = c.act === 'push-main' && S.pushing; return c.act ? `<button class="${cls}" data-act="${h(c.act)}" ${busy ? 'disabled' : ''}>${busy ? 'Pushing' : h(c.label)}</button>` : ''; };
// The board banners, each with a key that says which banner it is (see renderBanners for the order).
function banner(p) {
  const L = S.data.login, q = S.data.questions.filter((x) => x.project_id === p.id).length;
  const mine = S.data.questions.filter((x) => x.project_id === p.id), perm = mine.find(isPerm), sug = mine.filter((x) => x.recommended).length;
  const more = (k) => (k > 0 ? `<button data-act="inbox">${k} more</button>` : '');
  const out = [];
  if (perm) out.push({ key: `perm:${perm.id}`, html: `<div class="banner" data-key="perm:${perm.id}"><div class="grow"><b>${h(perm.content)}</b>${perm.payload?.command ? `<code title="${h(perm.payload.command)}">${h(perm.payload.command)}</code>` : ''}</div>${optBtns(perm)}${more(q - 1)}</div>` });
  else if (q) out.push({ key: 'questions', html: `<div class="banner" data-key="questions"><div class="grow"><b>Claude has ${n(q, 'question')} for you.</b></div>${sug ? `<button data-act="suggested" data-id="${p.id}">Accept ${sug === 1 ? 'suggestion' : 'all suggestions'}</button>` : ''}<button class="primary" data-act="inbox">Answer</button></div>` });
  if (L && !S.loginOpen && L.status !== 'ok') out.push({ key: 'login', html: `<div class="banner" data-key="login"><div class="grow">${L.status === 'error' ? h(L.message) : L.kind === 'install-gh' ? `<b>Installing GitHub CLI.</b> ${h(L.message)}` : '<b>Waiting for you to sign in.</b>'}</div><button data-act="show-login">View</button></div>` });
  else { const s = setup(p); if (s) out.push({ key: 'setup', html: s }); }
  return out;
}
// Banners float in #banners, newest on top, so the board never moves when one comes or goes.
function renderBanners() {
  const p = S.view === 'board' && S.data && S.data.projects.find((x) => x.id === S.project);
  const list = p ? banner(p) : [];
  S.bannerTimes = trackShown(S.bannerTimes, list.map((b) => b.key), Date.now());
  paint($('#banners'), orderBanners(list.map((b) => ({ ...b, created: S.bannerTimes[b.key] }))).map((b) => b.html).join(''));
  layoutBanners();
}
// Keeps the last card and the toast clear of the stack.
function layoutBanners() {
  const st = $('#banners'), on = !!st.querySelector('.banner'), top = on ? st.getBoundingClientRect().top : innerHeight;
  const gap = innerHeight - top, b = $('#main .board');
  if (b) b.style.paddingBottom = on ? `${Math.ceil(gap) + 12}px` : '';
  $('#toast').style.bottom = on ? `${Math.ceil(gap) + 12}px` : '';
}
addEventListener('resize', layoutBanners);
function setup(p) {
  const c = S.checks[p.id]; if (!c) return '';
  const bad = c.filter((x) => !x.ok); if (!bad.length) return '';
  const n = bad.find((x) => x.act) || bad[0];
  return `<div class="banner" data-key="setup"><div class="grow"><b>${h(n.name)}</b> ${h(n.fix)}${bad.length > 1 ? ` <span class="lbl">${bad.length} steps left.</span>` : ''}</div>${fixBtn(n, 'primary')}</div>`;
}
const checksHtml = (c) => (c ? c.map((x) => `<div class="gate"><span class="${x.ok ? 'y' : 'n'}">${x.ok ? '✓' : '○'}</span><div class="row"><div class="grow">${h(x.name)}${x.ok ? '' : `<div class="lbl">${h(x.fix)}</div>`}</div>${fixBtn(x)}</div></div>`).join('') : 'Checking the environment');
async function check(id = S.project) {
  if (!id) return;
  try { S.checks[id] = await api.call('checkProject', id); } catch (e) { return toast(e.message); }
  if ($('#checks') && id === S.project) $('#checks').innerHTML = checksHtml(S.checks[id]);
  if (S.data) render();
}
// Sign-in dialog: follows the real state of the running command.
function loginModal() {
  const L = S.data && S.data.login, m = $('#modal'); if (!L) return;
  if (!S.loginOpen) { if (L.status === 'ok' && !S.closing) { S.closing = true; toast(L.kind === 'install-gh' ? 'GitHub CLI installed' : 'Signed in'); call('cancelLogin').finally(() => { S.closing = false; check(); }); } return; }
  const N = { claude: 'Claude sign-in', github: 'GitHub sign-in', 'install-gh': 'Install GitHub CLI' }[L.kind];
  if (L.status === 'ok') { S.loginOpen = false; if (m.open) m.close(); toast(L.kind === 'install-gh' ? 'GitHub CLI installed' : 'Signed in'); call('cancelLogin').catch(() => {}); check(); return; }
  let body;
  if (L.status === 'error') body = `<p class="pre">${h(L.message)}</p><div class="end"><button data-act="cancel-login">Close</button><button class="primary" data-act="again-login" data-id="${h(L.kind)}">Try again</button></div>`;
  else if (L.kind === 'install-gh') body = `<p>${h(L.message || 'Starting')}</p><div class="end"><button data-act="cancel-login">Cancel</button><button class="primary" data-act="hide-login">Run in background</button></div>`;
  else if (L.kind === 'github') body = L.code ? `<p>Enter this code on the GitHub page that just opened, then approve:</p><div class="code">${h(L.code)}</div><p class="hint">The next page must say "GitHub CLI". Only use a code you see here yourself. The app notices when you are done. Git on this machine will also use this account for GitHub.</p><div class="end"><button data-act="cancel-login">Cancel</button><button data-act="hide-login">Run in background</button><button data-act="copy-code" data-id="${h(L.code)}">Copy code</button><button class="primary" data-act="open-login">Reopen GitHub page</button></div>` : '<p>Getting a code from GitHub.</p><div class="end"><button data-act="cancel-login">Cancel</button></div>';
  else body = `<p>Sign in on the page that just opened in your browser. The app notices when you are done.</p><p class="hint">If the page gives you a code, paste it here:</p><div class="row"><input type="text" class="grow" style="width:auto" data-draft="login" aria-label="Sign-in code" autocomplete="off" spellcheck="false"><button data-act="send-code">Send code</button></div><div class="end"><button data-act="cancel-login">Cancel</button>${L.url ? '<button class="primary" data-act="open-login">Reopen sign-in page</button>' : ''}</div>`;
  if (!m.open) { m._html = null; m.showModal(); }
  m.className = ''; paint(m, `<h2>${N}</h2>${body}`);
}
function renderBoard() {
  const p = S.data.projects.find((x) => x.id === S.project);
  if (!p) return paint($('#main'), `<div class="center"><h2>Add your first project</h2><p>Choose a folder. Claude works inside it, and the app helps you connect it to GitHub.</p><button class="primary" data-act="add-project">Choose folder</button></div>`);
  const reqs = S.data.requirements.map((r) => {
    const n = S.data.questions.filter((q) => q.requirement_id === r.id).length;
    // Not data-act="close": that is the drawer's close button.
    const closeReq = ['interviewing', 'error'].includes(r.status) ? `<button data-act="close-req" data-id="${r.id}">Close request</button>` : '';
    return `<div class="card req" data-req="${r.id}"><span class="k">New request</span><div class="d pre">${h(r.content)}</div>${attHtml(r.images)}<div class="chips">${r.status === 'error' ? `<span class="chip bad">Error</span></div><p class="hint pre">${h(r.error)}</p><div class="row acts">${/^Claude Code is not signed in/.test(r.error) ? '<button class="primary" data-act="login-claude">Claude sign-in</button>' : ''}<button data-act="retry-req" data-id="${r.id}">Retry</button>${closeReq}</div>` : `${n ? `<button class="chip ask" data-act="inbox">${n} to answer</button></div>${S.data.questions.filter((q) => q.requirement_id === r.id && !q.task_id).slice(0, 1).map(inline).join('')}` : '<span class="chip run">Interviewing</span></div>'}${closeReq ? `<div class="row acts">${closeReq}</div>` : ''}`}</div>`;
  }).join('');
  // Closed tasks and requests, newest close first (the snapshot sorts them). Shown under New request.
  const closed = S.data.closed || [];
  if (!closed.length) S.showClosed = false;
  const closedHtml = closed.length ? `<button class="plain closed-toggle" data-act="toggle-closed" aria-expanded="${S.showClosed ? 'true' : 'false'}">${S.showClosed ? 'Hide' : 'Show'} closed (${closed.length})</button>${S.showClosed ? `<div class="closed-list" data-scroll="closed">${closed.map((c) => `<div class="closed-item" data-type="${h(c.type)}" data-id="${c.id}"><span class="k">${h(c.key || 'Request')}</span><span class="t">${h(c.title)}</span><button data-act="reopen" data-type="${h(c.type)}" data-id="${c.id}">Reopen</button></div>`).join('')}</div>` : ''}` : '';
  const q = S.drafts.search ?? '', filtering = q.trim() !== '';
  paint($('#main'), `<div class="head"><h1>${h(p.name)}</h1>${p.paused ? '<span class="chip ask">Paused</span>' : ''}<input type="search" aria-label="Search tasks" placeholder="Search by key or title" data-draft="search" autocomplete="off" spellcheck="false"><button data-act="pause" data-id="${p.id}">${p.paused ? 'Resume' : 'Pause'}</button><button data-act="settings">Settings</button>${chatBtn()}</div>
  <div class="board" data-scroll="board">${COLS.map(([c, n]) => {
    const all = S.data.tasks.filter((t) => t.col === c), l = filtering ? all.filter((t) => matchTask(t, q)) : all, extra = c === 'todo' ? reqs : '';
    // Todo starts with a sticky New request button, shown even when Todo is empty or the search hides everything.
    const top = c === 'todo' ? `<button class="primary newreq" data-act="new-req">New request</button>${closedHtml}` : '';
    const empty = { todo: 'Click "New request" to start.', doing: 'Tasks move here on their own once they are ready.', finished: 'Finished tasks wait here for your approval.', done: 'Merged tasks.' }[c];
    const msg = all.length && !l.length ? '<div class="empty">No matching tasks</div>' : !all.length && !extra ? `<div class="empty">${empty}</div>` : '';
    return `<section class="col c-${c}" data-col="${c}" data-scroll="col-${c}"><h2><i></i>${n} <b>${filtering ? `${l.length}/${all.length}` : all.length}</b></h2>${top}${extra}${l.map(card).join('')}${msg}</section>`;
  }).join('')}</div>`);
  layoutBanners(); // a repaint drops the board's bottom padding
}
function question(q) {
  const fixed = isPerm(q), key = 'q' + q.id;
  return `<div class="box"><div class="row"><span class="chip">${h(q.project)}</span>${q.task_key ? `<button class="chip" data-act="open" data-id="${q.task_id}" data-project="${q.project_id}">${h(q.task_key)}</button>` : `<span class="chip">${q.kind === 'permission' ? 'Chat' : 'Interview'}</span>`}</div>
  <p class="pre">${h(q.content)}</p>${q.payload?.details ? `<details class="hint"><summary>Show details</summary><div class="pre">${h(q.payload.details)}</div></details>` : ''}${fixed && q.payload?.command ? `<pre>${h(q.payload.command)}</pre>` : ''}
  <div class="row">${optBtns(q)}</div>${q.reason ? `<p class="hint">${h(q.reason)}</p>` : ''}
  ${fixed ? '' : `<div class="row" style="margin-top:8px;align-items:flex-end"><textarea class="grow" style="flex-basis:300px" data-draft="${key}" aria-label="Answer" placeholder="Or type your own answer"></textarea><button class="primary" data-act="send" data-id="${q.id}">Send</button></div>`}</div>`;
}
function renderInbox() {
  const q = S.data.questions, a = S.data.approvals;
  const ap = a.map((t) => `<div class="box"><div class="row"><span class="chip">${h(t.project)}</span><span class="chip">${h(t.key)}</span>${chip(t.ready ? { text: `${t.passed}/${t.tcs} tests passed`, tone: 'ok' } : { text: 'Not ready', tone: 'bad' })}</div><p><b>${h(t.title)}</b></p><p class="pre lbl">${h(t.summary)}</p>${t.missing.length || t.error ? `<p class="no pre">${h([...t.missing, t.error].filter(Boolean).join('\n'))}</p>` : ''}<div class="row"><button class="primary" data-act="accept" data-id="${t.id}" ${t.ready && !t.busy ? '' : 'disabled'}>${t.busy ? 'Merging' : 'Approve and merge'}</button><button data-act="open" data-id="${t.id}" data-project="${t.project_id}" data-tab="proof">View evidence</button></div></div>`).join('');
  const groups = S.data.projects.map((p) => { const l = q.filter((x) => x.project_id === p.id), n = l.filter((x) => x.recommended).length; return l.length ? `${n > 1 ? `<div class="banner flat"><div class="grow"><b>${n} questions in ${h(p.name)} have a suggestion.</b></div><button class="primary" data-act="suggested" data-id="${p.id}">Accept all suggestions</button></div>` : ''}${l.map(question).join('')}` : ''; }).join('');
  paint($('#main'), `<div class="head"><h1>Needs you</h1>${chatBtn()}</div><div class="list" data-scroll="inbox">${a.length ? `<h3>Ready to approve</h3>${ap}` : ''}${q.length ? `<h3>Questions</h3>${groups}` : a.length ? '' : '<div class="empty">Nothing needs you right now. Questions and finished tasks appear here.</div>'}</div>`);
}
const gateHtml = (g) => g.map((x) => `<div class="gate"><span class="${x.ok ? 'y' : 'n'}">${x.ok ? '✓' : '○'}</span><div>${h(x.text)}${x.problems.map((p) => `<div class="no">${h(p)}</div>`).join('')}</div></div>`).join('');
// One request per evidence image id. The thumbnails and the viewer share the same pending promise.
const imageReq = (id) => (S.imageReq[id] ||= api.call('image', +id).then((u) => (S.images[id] = u)));
// All evidence images of a task in Evidence table order: test cases in spec order, then the project tests.
function evidenceIds(d) {
  const by = Object.fromEntries(d.runs.map((r) => [r.tc_id, r]));
  return [...d.spec.testCases.flatMap((t) => (by[t.id] ? by[t.id].images : [])), ...(by[d.regression] ? by[d.regression].images : [])];
}
// What to verify on an evidence image: its test case and every AC it covers, or the Project tests result.
// Returns '' when the image belongs to no known run, so the viewer shows no panel.
function evidencePanel(d, id) {
  const r = d && d.runs.find((x) => x.images.includes(+id));
  if (!r) return '';
  if (r.tc_id === d.regression) return `<aside class="vpanel" data-evidence-panel><p class="vtc">Project tests: the full project test suite ${r.passed ? 'passed' : 'failed'}</p></aside>`;
  const t = d.spec.testCases.find((x) => x.id === r.tc_id);
  if (!t) return '';
  const acs = (t.criteria || []).map((c) => { const a = d.spec.criteria.find((x) => x.id === c);
    return a ? `<div class="box" data-ac="${h(c)}"><span class="vid">${h(c)}</span><p><span class="lbl">Given</span> ${h(a.given)}</p><p><span class="lbl">When</span> ${h(a.when)}</p><p><span class="lbl">Then</span> ${h(a.then)}</p></div>`
      : `<div class="box" data-ac="${h(c)}"><span class="vid">${h(c)}</span><p class="no">AC not found</p></div>`; }).join('');
  return `<aside class="vpanel" data-evidence-panel><div class="lbl">Test case</div><p class="vtc"><span class="vid">${h(t.id)}</span> ${h(t.title)}</p><p><span class="lbl">Expected</span> ${h(t.expected)}</p>${acs}</aside>`;
}
const viewerOpen = () => !!(S.viewer && $('#modal').open && $('#modal [data-viewer]') && !document.querySelector('dialog[open]:not(#modal)'));
// Shows image i of the viewer's list. A result that arrives after the user moved on is ignored.
function showImage(i, focus) {
  const v = S.viewer; v.i = Math.max(0, Math.min(v.ids.length - 1, i));
  const id = String(v.ids[v.i]), first = v.i === 0, last = v.i === v.ids.length - 1;
  modal(`<div data-viewer><div class="vbody"><div class="vimg">${S.images[id] ? `<img data-id="${id}" src="${h(S.images[id])}" alt="Test evidence">` : `<img data-id="${id}" alt="Test evidence">`}</div>${evidencePanel(v.task, id)}</div>
  <div class="end"><button data-act="img-prev" aria-label="Previous image" ${first ? 'disabled' : ''}>‹ Previous</button><span class="vcount" data-counter>${v.i + 1} / ${v.ids.length}</span><button data-act="img-next" aria-label="Next image" ${last ? 'disabled' : ''}>Next ›</button><span class="grow"></span><button data-act="close-viewer">Close</button></div></div>`, 'wide viewer');
  const m = $('#modal'), want = focus && $(`[data-act="${focus}"]:not(:disabled)`, m); (want || $('[data-act="img-prev"]:not(:disabled), [data-act="img-next"]:not(:disabled), [data-act="close-viewer"]', m)).focus({ preventScroll: true });
  if (S.images[id]) return;
  const current = () => S.viewer === v && v.ids[v.i] === +id && viewerOpen();
  imageReq(id).then((u) => { if (current()) $('#modal .vimg img').src = u; }, () => { if (current()) $('#modal .vimg').innerHTML = '<p class="no">Could not load this image. Try the next one or close.</p>'; });
}
const moveImage = (step) => { if (!viewerOpen()) return; const v = S.viewer, i = v.i + step; if (i < 0 || i >= v.ids.length) return; showImage(i, step < 0 ? 'img-prev' : 'img-next'); };
const thumbs = (r) => r.images.map((i) => `<button class="thumb" data-act="image" data-id="${i}" aria-label="View image"><img data-img="${i}" alt="" ${S.images[i] ? `src="${S.images[i]}"` : ''}></button>`).join('');
function matrix(d) {
  const by = Object.fromEntries(d.runs.map((r) => [r.tc_id, r]));
  const rows = d.spec.testCases.map((t) => { const r = by[t.id]; return `<tr><td>${h(t.criteria.join(', '))}</td><td><b>${h(t.id)}</b> ${h(t.title)}</td><td>${h(t.expected)}</td><td>${r ? `${r.passed ? '<span class="chip ok">Passed</span>' : '<span class="chip bad">Failed</span>'}<div class="pre hint">${h(r.source === 'claude' ? r.actual : r.passed ? '' : r.actual)}</div>${r.source === 'claude' ? `<label class="hint"><input type="checkbox" data-act="confirm" data-id="${r.id}" ${r.confirmed ? 'checked' : ''}> Reported by Claude, I confirm it passes</label>` : ''}` : '<span class="chip">Not run</span>'}</td><td>${r ? thumbs(r) : ''}</td></tr>`; }).join('');
  const reg = by[d.regression];
  return `<table><thead><tr><th>AC</th><th style="width:28%">Test case</th><th style="width:26%">Expected</th><th>Actual</th><th>Evidence</th></tr></thead><tbody>${rows}${reg ? `<tr><td></td><td>Project tests</td><td>Passed</td><td><span class="chip ${reg.passed ? 'ok' : 'bad'}">${reg.passed ? 'Passed' : 'Failed'}</span></td><td>${thumbs(reg)}</td></tr>` : ''}</tbody></table>`;
}
function tabBody(d) {
  const s = d.spec;
  if (S.tab === 'req') {
    const n = { todo: 1, doing: 2, finished: 3 }[d.col];
    return `${n ? `<h3>${['', 'Needed to enter Doing', 'Needed to enter Finished', 'Needed to enter Done'][n]}</h3><div class="box">${gateHtml(d.gates[n])}</div>` : ''}
    <h3>Description</h3><div class="md">${renderMarkdown(s.description)}</div>${d.summary ? `<h3>Change summary</h3><div class="md">${renderMarkdown(d.summary)}</div>` : ''}<h3>Original request</h3><div class="pre lbl">${h(d.requirement)}</div>${attHtml(d.requirementImages)}`;
  }
  if (S.tab === 'ac') return s.criteria.map((a) => `<h3>${h(a.id)}</h3><div class="box"><p><span class="lbl">Given</span> ${h(a.given)}</p><p><span class="lbl">When</span> ${h(a.when)}</p><p><span class="lbl">Then</span> ${h(a.then)}</p></div>${s.testCases.filter((t) => t.criteria.includes(a.id)).map((t) => `<div class="box"><b>${h(t.id)} ${h(t.title)}</b><p><span class="lbl">Precondition:</span> ${h(t.precondition)}</p><p class="pre"><span class="lbl">Steps:</span> ${h(t.steps)}</p><p><span class="lbl">Expected:</span> ${h(t.expected)}</p>${t.manualReason ? `<p><span class="lbl">Cannot be automated:</span> ${h(t.manualReason)}</p>` : `<pre>${h(t.command)}</pre>`}</div>`).join('')}`).join('');
  if (S.tab === 'flow') return `<p>${s.workflow.needed ? '' : 'This task does not need a workflow. '}${h(s.workflow.reason)}</p>${s.workflow.needed ? '<div id="flow"></div>' : ''}`;
  if (S.tab === 'proof') return matrix(d);
  return `<h3>Activity</h3>${d.events.map((e) => `<div class="box"><span class="lbl">${h(new Date(e.created_at).toLocaleString('en-GB'))}, ${h(e.actor)}</span><div class="pre">${h(e.text)}</div></div>`).join('')}<h3>What Claude is doing</h3><pre style="max-height:none">${h(d.activity.join('\n') || 'No activity since the app opened.')}</pre>`;
}
async function renderDrawer() {
  const el = $('#drawer'), d = S.detail;
  el.hidden = !S.task || !d; if (el.hidden) { el._html = null; return; }
  const ready = d.col === 'finished' && d.gates[3].every((x) => x.ok);
  const acts = [];
  if ((d.col === 'todo' || d.col === 'doing') && !d.busy) acts.push('<button data-act="change">Request change</button>');
  if (d.col === 'todo') acts.push(`<button data-act="hold" data-id="${d.id}" data-on="${d.on_hold ? '' : 1}">${d.on_hold ? 'Release hold' : 'Hold'}</button>`);
  if (d.col === 'todo' && !d.closed_at) acts.push(`<button data-act="close-task" data-id="${d.id}">Close task</button>`);
  if (d.authError) acts.push('<button class="primary" data-act="login-claude">Claude sign-in</button>');
  if (d.error) acts.push(`<button data-act="retry" data-id="${d.id}">Retry</button>`); else if (d.active) acts.push(`<button data-act="stop" data-id="${d.id}">Stop</button>`);
  if (d.col === 'finished') acts.push(`<button class="danger" data-act="reject">Send back</button><button class="primary" data-act="accept" data-id="${d.id}" ${ready && !d.busy ? '' : 'disabled'}>${d.busy ? 'Merging' : 'Approve and merge'}</button>`);
  const changed = paint(el, `<div class="dh"><div class="row"><span class="lbl">${h(d.key)}</span>${chip(d.label)}<span class="lbl">Spec v${d.spec_version}</span><span class="grow"></span>${d.pr ? `<button data-act="pr" data-id="${h(d.pr.url)}">Open PR #${d.pr.number}</button>` : ''}${acts.join('')}<button class="plain" data-act="close" aria-label="Close">✕</button></div><h2>${h(d.title)}</h2>
  ${d.error || d.merge_error ? `<div class="box bad pre">${h(d.error || d.merge_error)}</div>` : ''}<div class="tabs">${[['req', 'Overview'], ['ac', 'Criteria and tests'], ['flow', 'Workflow'], ['proof', 'Evidence'], ['log', 'Log']].map(([k, n]) => `<button class="${S.tab === k ? 'on' : ''}" data-act="tab" data-id="${k}">${n}</button>`).join('')}</div></div>
  <div class="db" data-scroll="d-${d.id}-${S.tab}">${S.data.questions.filter((q) => q.task_id === d.id).map(question).join('')}${tabBody(d)}</div>`);
  if (!changed) return;
  loadThumbs(el);
  for (const i of el.querySelectorAll('img[data-img]')) if (!i.src) imageReq(i.dataset.img).then((u) => { i.src = u; }, (e) => { i.parentElement.textContent = e.message; });
  if ($('#flow')) try { const r = await mermaid.render('m' + Date.now(), d.spec.workflow.mermaid); if ($('#flow')) $('#flow').innerHTML = r.svg; } catch (e) { if ($('#flow')) $('#flow').textContent = e.message; }
}
// Small, safe formatting for replies: everything is escaped first.
function rich(t) {
  return h(t).split(/```/).map((x, i) => (i % 2 ? `<pre>${x.replace(/^[\w-]*\n/, '').trimEnd()}</pre>` : `<span class="pre">${x.trim().replace(/`([^`\n]+)`/g, '<code>$1</code>').replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>')}</span>`)).join('');
}
function renderChat() {
  const el = $('#chat'), c = S.chat; el.hidden = !S.chatOpen || !S.project || !c; $('#app').classList.toggle('chatting', !el.hidden); if (el.hidden) { el._html = null; return; }
  const p = S.data.projects.find((x) => x.id === S.project), perms = S.data.questions.filter((q) => q.kind === 'permission' && !q.task_id && q.project_id === S.project);
  const out = []; let tools = [];
  const flush = (live) => { if (tools.length) out.push(live ? `<div class="tool">${h(tools[tools.length - 1])}</div>` : `<details class="tool"><summary>${n(tools.length, 'step')}</summary>${tools.map((x) => `<div>${h(x)}</div>`).join('')}</details>`); tools = []; };
  for (const m of c.messages) { if (m.role === 'tool') { tools.push(m.text); continue; } flush(); out.push(`<div class="msg ${h(m.role)}">${m.role === 'assistant' ? rich(m.text) : `${attHtml(m.images)}<span class="pre">${h(m.text)}</span>`}${m.role === 'error' && /not signed in/.test(m.text) ? '<div><button class="primary" data-act="login-claude">Sign in</button></div>' : ''}</div>`); }
  flush(c.running);
  const list = $('.msgs', el), pin = S.chatPin || !list || list.scrollHeight - list.scrollTop - list.clientHeight < 60; S.chatPin = false;
  const changed = paint(el, `<div class="ch"><b class="grow">Chat</b><span class="lbl">${h(p.name)}</span><button class="plain" data-act="chat-clear" ${c.messages.length ? '' : 'disabled'}>New chat</button><button class="plain" data-act="chat" aria-label="Close chat">✕</button></div>
  <div class="msgs" data-scroll="chat${S.project}">${out.join('') || '<div class="empty">Ask Claude for anything the app has no button for, such as "show me what changed today" or "fix the typo in the README".</div>'}${perms.map(question).join('')}${c.running && !perms.length ? '<div class="tool">Working</div>' : ''}</div>
  <div class="cf">${attBox('chat' + S.project)}<textarea data-draft="chat${S.project}" rows="3" aria-label="Message" placeholder="Message Claude, or drop images here"></textarea><div class="row">${addBtn('chat' + S.project)}<span class="grow"></span>${c.running ? '<button data-act="chat-stop">Stop</button>' : ''}<button class="primary" data-act="chat-send">Send</button></div></div>`);
  if (changed) loadThumbs(el);
  if (changed && pin) { const n = $('.msgs', el); n.scrollTop = n.scrollHeight; }
}
// ---------- Images in chat and requests ----------
// S.att[key] holds images waiting to be sent, S.thumbs caches their pictures.
const attHtml = (ids, key) => (ids && ids.length ? `<div class="atts">${ids.map((i) => `<span class="att"><button data-act="view-att" data-id="${i}" aria-label="View image"><img data-att="${i}" alt="" ${S.thumbs[i] ? `src="${S.thumbs[i]}"` : ''}></button>${key ? `<button class="x" data-act="drop-att" data-id="${i}" data-key="${h(key)}" aria-label="Remove image">✕</button>` : ''}</span>`).join('')}</div>` : '');
const attBox = (key) => `<div class="attbox" data-atts="${h(key)}">${attHtml(S.att[key], key)}</div>`;
const addBtn = (key) => `<button data-act="pick-att" data-key="${h(key)}">Add image</button>`;
function loadThumbs(el) { for (const i of el.querySelectorAll('img[data-att]')) if (!i.getAttribute('src')) api.call('attachment', +i.dataset.att).then((u) => { S.thumbs[i.dataset.att] = u; i.src = u; }, () => { i.closest('.att').remove(); }); }
function showAtts(key) { document.querySelectorAll(`[data-atts="${CSS.escape(key)}"]`).forEach((b) => { b.innerHTML = attHtml(S.att[key], key); loadThumbs(b); }); const c = $('#chat'); c._html = null; }
async function attach(key, files) {
  const pid = S.project; if (!pid) return toast('Choose a project first', true);
  for (const f of files) {
    if ((S.att[key] || []).length >= 10) return toast('Send up to 10 images at a time', true);
    if (f.size > 2e7) { toast('Images can be up to 20 MB', true); continue; }
    try { const id = await call('addImage', pid, f.name, new Uint8Array(await f.arrayBuffer())); (S.att[key] ||= []).push(id); showAtts(key); } catch { /* shown as a toast */ }
  }
}
const takeAtts = (key) => { const l = S.att[key] || []; delete S.att[key]; return l; };
// Where dropped or pasted images go: the open dialog, else the chat, else a new request.
const attTarget = (el) => { const m = $('#modal'), k = m.open ? $('[data-atts]', m)?.dataset.atts : null; return m.open ? k : el?.closest?.('#chat') ? 'chat' + S.project : 'req' + S.project; };
const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
function modal(html, cls = '') { const m = $('#modal'); m.className = cls; m.innerHTML = html; m._html = null; loadThumbs(m); if (!m.open) m.showModal(); $('textarea,input', m)?.focus(); }
const closeModal = () => $('#modal').close();
const viewerHtml = (src, alt) => `<img src="${h(src)}" alt="${h(alt)}"><div class="end"><button data-act="close-viewer">Close</button></div>`;
// Image viewers (dialog.viewer) close on the backdrop only when the press and the release both land outside
// the dialog's box. The padding belongs to the dialog. Form dialogs never close on the backdrop.
const outsideBox = (d, e) => { const r = d.getBoundingClientRect(); return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom; };
let viewerPress = null;
document.addEventListener('pointerdown', (e) => { const d = e.target.closest?.('dialog.viewer[open]'); viewerPress = d && e.target === d && outsideBox(d, e) ? d : null; }, true);
document.addEventListener('click', (e) => { const d = viewerPress; viewerPress = null; if (d && d.open && e.target === d && outsideBox(d, e)) d.close(); });
function openTask(id, tab) { S.task = id; S.detail = null; S.tab = tab || 'req'; refresh(); }
const project = () => S.data.projects.find((p) => p.id === S.project);

const noteProject = (b) => { const id = +b.dataset.id, x = b.dataset.act === 'accept' ? S.data.approvals.find((a) => a.id === id) : S.data.questions.find((q) => q.id === id); if (x) S.lastProject = x.project_id; };
async function startLogin(kind) { S.loginOpen = true; delete S.drafts.login; try { await call('startLogin', kind); } catch (e) { S.loginOpen = false; throw e; } await refresh(); }

const acts = {
  inbox() { S.view = 'inbox'; S.task = null; render(); },
  project(b) { S.view = 'board'; S.project = +b.dataset.id; S.task = null; S.chat = null; S.chatPin = true; refresh(); },
  async 'add-project'() { const id = await call('pickProject'); if (id) { S.project = id; S.view = 'board'; await refresh(); } },
  open(b) { if (b.dataset.project) { S.view = 'board'; S.project = +b.dataset.project; } const t = S.data.tasks.find((x) => x.id === +b.dataset.id); openTask(+b.dataset.id, b.dataset.tab || (t && t.col === 'finished' ? 'proof' : 'req')); },
  close() { S.task = null; renderDrawer(); },
  tab(b) { S.tab = b.dataset.id; renderDrawer(); },
  pause() { const p = project(); call('updateProject', p.id, { paused: !p.paused }); },
  hold: (b) => call('hold', +b.dataset.id, !!b.dataset.on), stop: (b) => call('stopTask', +b.dataset.id),
  retry: (b) => call('retry', { taskId: +b.dataset.id }), 'retry-req': (b) => call('retry', { requirementId: +b.dataset.id }),
  // No confirm dialog: Reopen undoes a close. A rejected call shows its message as an error toast and changes nothing.
  async 'close-task'(b) {
    const id = +b.dataset.id, key = S.detail && S.detail.id === id ? S.detail.key : S.data.tasks.find((t) => t.id === id)?.key;
    await call('closeTask', id);
    if (S.task === id) { S.task = null; S.detail = null; }
    toast(`Closed ${key}`); await refresh();
  },
  async 'close-req'(b) { await call('closeRequest', +b.dataset.id); toast('Closed request'); await refresh(); },
  'toggle-closed'() { S.showClosed = !S.showClosed; renderBoard(); },
  async reopen(b) {
    const id = +b.dataset.id, item = (S.data.closed || []).find((c) => c.type === b.dataset.type && c.id === id);
    await call(b.dataset.type === 'task' ? 'reopenTask' : 'reopenRequest', id);
    toast(item && item.key ? `Reopened ${item.key}` : 'Reopened request'); await refresh();
  },
  confirm: (b) => call('confirmRun', +b.dataset.id, b.checked), pr: (b) => call('openUrl', b.dataset.id),
  async accept(b) { noteProject(b); b.disabled = true; try { const r = await call('accept', +b.dataset.id); toast(r?.conflict ? 'The PR conflicts with newer changes. Claude is resolving it and will bring the task back.' : 'PR merged'); } finally { refresh(); } },
  answer: (b) => (noteProject(b), call('answer', +b.dataset.id, b.dataset.value)),
  async send(b) { noteProject(b); const k = 'q' + b.dataset.id; await call('answer', +b.dataset.id, S.drafts[k] || ''); delete S.drafts[k]; },
  image(b) { const id = +b.dataset.id, l = S.detail ? evidenceIds(S.detail) : []; S.viewer = { ids: l.includes(id) ? l : [id], i: 0, task: S.detail }; showImage(S.viewer.ids.indexOf(id)); },
  'img-prev': () => moveImage(-1), 'img-next': () => moveImage(1),
  'pick-att'(b) { const i = document.createElement('input'); i.type = 'file'; i.accept = 'image/png,image/jpeg,image/gif,image/webp'; i.multiple = true; i.onchange = () => attach(b.dataset.key, [...i.files]); i.click(); },
  'drop-att'(b) { const k = b.dataset.key, id = +b.dataset.id; S.att[k] = (S.att[k] || []).filter((x) => x !== id); showAtts(k); return call('removeImage', id); },
  // Over an open form the viewer is a second dialog, so the form keeps its text and attachments.
  async 'view-att'(b) {
    const u = S.thumbs[b.dataset.id] || await call('attachment', +b.dataset.id);
    const m = $('#modal'); if (m.open) { const w = document.createElement('dialog'); w.className = 'wide viewer nested'; w.innerHTML = viewerHtml(u, 'Attached image'); w.onclose = () => w.remove(); document.body.append(w); return w.showModal(); }
    modal(viewerHtml(u, 'Attached image'), 'wide viewer'); },
  // Closes only the viewer that holds the button: the nested one, or #modal.
  'close-viewer': (b) => b.closest('dialog')?.close(),
  cancel: closeModal,
  suggested: (b) => { S.lastProject = +b.dataset.id; return call('answerSuggested', +b.dataset.id); },
  change() { modal(`<h2>Request a change</h2><textarea id="chg" rows="5" aria-label="Change" placeholder="What should be different?"></textarea>${attBox('task' + S.task)}<p class="hint">Claude updates the spec, has it reviewed, then builds it. You can drop or paste images here.</p><div class="end">${addBtn('task' + S.task)}<span class="grow"></span><button data-act="cancel">Cancel</button><button class="primary" data-act="do-change">Send</button></div>`); },
  async 'do-change'() { const k = 'task' + S.task; await call('changeTask', S.task, $('#chg').value, S.att[k] || []); takeAtts(k); closeModal(); },
  chat() { S.chatOpen = !S.chatOpen; refresh().then(() => S.chatOpen && $('#chat textarea')?.focus()); },
  async 'chat-send'() { const k = 'chat' + S.project; await call('sendChat', S.project, S.drafts[k] || '', S.att[k] || []); delete S.drafts[k]; takeAtts(k); $('#chat')._html = null; S.chatPin = true; await refresh(); $('#chat textarea')?.focus(); },
  'chat-stop': () => call('stopChat', S.project),
  'chat-clear': () => call('clearChat', S.project),
  'new-req'() { modal(`<h2>New request</h2><textarea data-draft="req" rows="9" aria-label="Request" placeholder="Describe what you want. It does not have to be complete, Claude will ask."></textarea>${attBox('req' + S.project)}<p class="hint">Drop or paste screenshots here.</p><div class="end">${addBtn('req' + S.project)}<span class="grow"></span><button data-act="cancel">Cancel</button><button class="primary" data-act="save-req">Start interview</button></div>`); $('#modal textarea').value = S.drafts.req || ''; },
  async 'save-req'() { const k = 'req' + S.project; await call('addRequirement', S.project, S.drafts.req || '', S.att[k] || []); delete S.drafts.req; takeAtts(k); closeModal(); },
  reject() { modal(`<h2>Send back</h2><textarea id="why" aria-label="Reason" placeholder="What is not right? You can drop or paste images here."></textarea>${attBox('task' + S.task)}<p class="hint">Choose "Does not meet the requirement" to have Claude fix it now. Choose "Change the requirement" to send the task back to Todo.</p><div class="end">${addBtn('task' + S.task)}<span class="grow"></span><button data-act="cancel">Cancel</button><button data-act="do-reject" data-id="change">Change the requirement</button><button class="primary" data-act="do-reject" data-id="wrong">Does not meet the requirement</button></div>`); },
  async 'do-reject'(b) { const k = 'task' + S.task; await call('reject', S.task, b.dataset.id, $('#why').value, S.att[k] || []); takeAtts(k); closeModal(); },
  settings() {
    const p = project();
    modal(`<h2>Settings ${h(p.name)}</h2><div class="hint">${h(p.folder)}</div><div class="box" id="checks" style="margin-top:12px">${checksHtml(S.checks[p.id])}</div>
    <label class="f"><span>Allowed commands</span><textarea id="s-cmd" rows="5" class="mono">${h(p.allowed.join('\n'))}</textarea><small>One per line. Commands that start with these run without asking.</small></label>
    <label class="f"><span>Project test command</span><input type="text" id="s-reg" value="${h(p.regression_command)}" placeholder="npm test"><small>Runs before a task enters Finished. Leave empty if there is none.</small></label>
    <label class="f"><span>Main branch</span><input type="text" id="s-main" value="${h(p.main_branch)}"></label>
    <label class="f"><span>Model</span><input type="text" id="s-model" value="${h(p.model)}" placeholder="Claude Code default"></label>
    <div class="end"><button class="danger" data-act="remove">Remove from app</button><span class="grow"></span><button data-act="cancel">Cancel</button><button class="primary" data-act="save-settings">Save</button></div>`);
    check(p.id);
  },
  'login-claude': () => startLogin('claude'), 'login-github': () => startLogin('github'), 'install-gh': () => startLogin('install-gh'), 'again-login': (b) => startLogin(b.dataset.id),
  'hide-login'() { S.loginOpen = false; closeModal(); render(); }, 'show-login'() { S.loginOpen = true; render(); },
  'open-login': () => call('openLogin'), 'get-gh': () => call('openHelp', 'gh'), 'get-claude': () => call('openHelp', 'claude'),
  async 'copy-code'(b) { await navigator.clipboard.writeText(b.dataset.id); toast('Code copied'); },
  async 'send-code'() { const c = S.drafts.login || ''; await call('sendLoginCode', c); delete S.drafts.login; toast('Code sent, checking'); },
  'cancel-login'() { S.loginOpen = false; delete S.drafts.login; closeModal(); return call('cancelLogin'); },
  async 'push-main'() {
    const id = S.project; if (S.pushing) return;
    S.pushing = true; render();
    try { await call('pushMain', id); S.checks[id] = (S.checks[id] || []).filter((c) => c.act !== 'push-main'); toast('Code pushed to GitHub'); } finally { S.pushing = false; render(); check(id); }
  },
  async 'new-repo'() {
    const v = await call('previewRepo', S.project);
    modal(`<h2>Create GitHub repo</h2><p>${v.commits ? `The app creates a new repo and uploads the existing commit history, ${v.count} file.` : `The app creates a new repo, commits and uploads ${v.count} file(s) from this folder.`}</p>
    <label class="f"><span>Repo name</span><input type="text" id="r-name" value="${h(v.name)}"></label>
    <label class="f"><input type="checkbox" id="r-public"> Public, anyone can see it</label>
    ${v.secrets.length ? `<div class="box bad pre">Some files may contain passwords or keys:\n${h(v.secrets.join('\n'))}\nAdd them to .gitignore, then reopen this dialog.</div>` : ''}
    <details><summary>Show file list</summary><pre>${h(v.files.join('\n'))}${v.count > v.files.length ? `\nand ${v.count - v.files.length} more files` : ''}</pre></details>
    <div class="end"><button data-act="cancel">Cancel</button><button class="primary" data-act="do-repo" ${v.secrets.length || !v.count ? 'disabled' : ''}>Create repo</button></div>`);
  },
  async 'do-repo'(b) { b.disabled = true; b.textContent = 'Creating'; try { await call('createRepo', S.project, { name: $('#r-name').value.trim(), isPrivate: !$('#r-public').checked }); closeModal(); toast('Repo created'); } catch (e) { if (/^The repo was created/.test(e.message)) closeModal(); throw e; } finally { b.disabled = false; b.textContent = 'Create repo'; check(); } },
  async 'save-settings'() { await call('updateProject', S.project, { allowed: $('#s-cmd').value.split('\n').map((x) => x.trim()).filter(Boolean), regression_command: $('#s-reg').value, main_branch: $('#s-main').value.trim(), model: $('#s-model').value.trim() }); closeModal(); },
  remove() { modal(`<h2>Remove this project from the app?</h2><p>Its cards and history are deleted from the app. Code in the folder and PRs on GitHub stay as they are.</p><div class="end"><button data-act="cancel">Cancel</button><button class="danger" data-act="do-remove">Remove project</button></div>`); },
  async 'do-remove'() { await call('removeProject', S.project); closeModal(); S.project = null; S.task = null; refresh(); },
};
// A click outside the detail panel closes it. Both the press and the release must be outside the panel and
// outside any open dialog. This runs in the capture phase, before an action can repaint and detach the target.
// Card clicks are left to the 'open' action, which switches the panel to that task.
// When press and release hit different elements, the click goes to their common ancestor, so the release is
// recorded on pointerup. Clicks without a press (keyboard, .click()) never close the panel.
const keepsDrawer = (t) => !!t.closest?.('#drawer, dialog[open]');
let press = null;
document.addEventListener('pointerdown', (e) => { press = { inside: keepsDrawer(e.target) }; }, true);
document.addEventListener('pointerup', (e) => { if (press && keepsDrawer(e.target)) press.inside = true; }, true);
document.addEventListener('pointercancel', () => { press = null; }, true);
document.addEventListener('click', (e) => {
  const p = press; press = null;
  if (!p || p.inside || !S.task || keepsDrawer(e.target) || e.target.closest?.('.card[data-id], [data-act="open"]')) return;
  acts.close();
}, true);
document.addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (b && acts[b.dataset.act]) Promise.resolve(acts[b.dataset.act](b)).catch(() => {}); });
document.addEventListener('input', (e) => {
  if (!e.target.dataset.draft) return;
  S.drafts[e.target.dataset.draft] = e.target.value;
  if (e.target.dataset.draft === 'search' && !e.isComposing && !S.composing) renderBoard();
});
// IME guard: while a composition runs, the focused area is not repainted (see paint).
const keepDraft = (el) => { if (el && el.dataset && el.dataset.draft) S.drafts[el.dataset.draft] = el.value; };
const flushRender = () => { if (!S.pendingRender) return false; S.pendingRender = false; render(); return true; };
document.addEventListener('compositionstart', () => { S.composing = true; });
document.addEventListener('compositionend', (e) => {
  S.composing = false; keepDraft(e.target);
  if (!flushRender() && e.target.dataset?.draft === 'search') renderBoard();
});
// A composition can end without compositionend when the focus leaves.
const endComposition = (el) => { if (!S.composing) return; S.composing = false; keepDraft(el); flushRender(); };
document.addEventListener('focusout', (e) => endComposition(e.target));
window.addEventListener('blur', () => endComposition(document.activeElement));
document.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('.card[data-act]')) { e.preventDefault(); return void acts.open(e.target); }
  if (e.key === 'Escape' && !$('#modal').open && S.task) acts.close();
  // Only the evidence image viewer uses the arrow keys. Elsewhere they keep their normal behaviour.
  if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !e.altKey && !e.metaKey && !e.ctrlKey && !e.shiftKey && viewerOpen()) { e.preventDefault(); return void moveImage(e.key === 'ArrowLeft' ? -1 : 1); }
  if (e.key === 'j' && (e.metaKey || e.ctrlKey) && S.project) { e.preventDefault(); return void acts.chat(); }
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.target.closest?.('#chat') && e.target.dataset.draft) { e.preventDefault(); return void acts['chat-send']().catch(() => {}); }
  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && e.target.dataset?.draft) (e.target.closest('.box,dialog')?.querySelector('.primary'))?.click();
});
// Dragging cannot skip a gate: it shows what is missing, or opens the approval view.
let drag = null;
document.addEventListener('dragstart', (e) => { const c = e.target.closest?.('.card[data-id]'); if (c) drag = +c.dataset.id; });
document.addEventListener('dragover', (e) => { if (!hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = attTarget(e.target) ? 'copy' : 'none'; const zone = $('#modal').open ? $('#modal') : e.target.closest('#chat') || $('#main'); document.querySelectorAll('.filedrop').forEach((x) => x !== zone && x.classList.remove('filedrop')); zone.classList.add('filedrop'); });
const endFileDrag = () => document.querySelectorAll('.filedrop').forEach((x) => x.classList.remove('filedrop'));
document.addEventListener('dragleave', (e) => { if (!e.relatedTarget) endFileDrag(); });
document.addEventListener('drop', (e) => {
  if (!hasFiles(e)) return; e.preventDefault(); endFileDrag();
  const key = attTarget(e.target), files = [...e.dataTransfer.files]; if (!key || !files.length) return;
  if (key.startsWith('req') && !$('#modal').open && S.project) acts['new-req']();
  attach(key, files);
});
document.addEventListener('paste', (e) => {
  const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/')); if (!files.length) return;
  const key = $('#modal').open || e.target.closest?.('#chat') ? attTarget(e.target) : null; if (!key) return;
  e.preventDefault(); attach(key, files);
});
document.addEventListener('dragover', (e) => { if (hasFiles(e)) return; const c = e.target.closest('.col'); document.querySelectorAll('.over').forEach((x) => x !== c && x.classList.remove('over')); if (c && drag) { e.preventDefault(); c.classList.add('over'); } });
document.addEventListener('dragend', () => { drag = null; document.querySelectorAll('.over').forEach((x) => x.classList.remove('over')); });
document.addEventListener('drop', (e) => {
  if (hasFiles(e)) return;
  const c = e.target.closest('.col'), t = S.data.tasks.find((x) => x.id === drag); drag = null; if (!c || !t || c.dataset.col === t.col) return; e.preventDefault();
  if (t.col === 'finished' && c.dataset.col === 'done') { openTask(t.id, 'proof'); return toast('Check the evidence, then click "Approve and merge"'); }
  toast(t.missing.length ? `Cannot move yet. Still missing:\n${t.missing.join('\n')}` : 'The app moves tasks on its own once they are ready.');
});
$('#modal').addEventListener('cancel', (e) => { if (S.loginOpen) { e.preventDefault(); acts['hide-login'](); } });
window.addEventListener('focus', () => { if (S.project && (S.checks[S.project] || []).some((c) => !c.ok) && !S.loginOpen) check(); });
let pending = false;
api.onChanged(async () => { if (pending) return; pending = true; await new Promise((r) => setTimeout(r, 60)); pending = false; refresh().catch(() => {}); });
let actTimer; api.onActivity((a) => { if (a.taskId === S.task && S.tab === 'log') { clearTimeout(actTimer); actTimer = setTimeout(() => refresh().catch(() => {}), 400); } });
refresh();
