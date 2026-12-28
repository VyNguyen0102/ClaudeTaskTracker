#!/usr/bin/env node
'use strict';
// gh giả cho test: PR lưu trong file JSON, merge squash thật vào repo bare.
const fs = require('fs'), os = require('os'), path = require('path'), { execFileSync } = require('child_process');
const a = process.argv.slice(2), F = process.env.FAKE_GH_STATE, bare = process.env.FAKE_ORIGIN;
const st = fs.existsSync(F) ? JSON.parse(fs.readFileSync(F, 'utf8')) : { prs: [] };
const save = () => fs.writeFileSync(F, JSON.stringify(st));
const git = (...x) => execFileSync('git', x, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const opt = (n) => a[a.indexOf(n) + 1];
const die = (m) => { console.error(m); process.exit(1); };
const need = (process.env.FAKE_SCENARIO || '').includes('login'), AUTH = F + '.auth';
if (a[0] === '--version' || a[1] === 'setup-git') process.exit(0);
if (a[0] === 'auth' && a[1] === 'login') { console.error('! First copy your one-time code: AB12-CD34\nOpen this URL to continue in your web browser: https://github.com/login/device'); setTimeout(() => { fs.writeFileSync(AUTH, ''); process.exit(0); }, 1500); return; }
if (a[0] === 'auth') process.exit(need && !fs.existsSync(AUTH) ? 1 : 0);
if (a[0] === 'repo') { fs.writeFileSync(F + '.repo', a.join(' ')); const s = opt('--source'); execFileSync('git', ['-C', s, 'remote', 'add', 'origin', bare]); execFileSync('git', ['-C', s, 'push', '-q', '-u', 'origin', 'HEAD']); process.exit(0); }
if (a[1] === 'create') {
  st.prs.push({ number: st.prs.length + 1, head: opt('--head'), base: opt('--base'), title: opt('--title'), state: 'OPEN' }); save();
  console.log('https://github.com/t/t/pull/' + st.prs.length);
} else if (a[1] === 'view') {
  const p = [...st.prs].reverse().find((x) => x.head === a[2]); if (!p) die(`no pull requests found for branch "${a[2]}"`);
  if (p.state === 'OPEN') p.sha = git('--git-dir', bare, 'rev-parse', p.head);
  save(); console.log(JSON.stringify({ number: p.number, url: 'https://github.com/t/t/pull/' + p.number, state: p.state, headRefOid: p.sha, mergeable: fs.existsSync(F + '.conflict') ? 'CONFLICTING' : 'MERGEABLE' }));
} else if (a[1] === 'merge') {
  const p = st.prs[+a[2] - 1];
  if (fs.existsSync(F + '.failmerge')) die('Pull request is not mergeable: required checks failed');
  if (git('--git-dir', bare, 'rev-parse', p.head) !== opt('--match-head-commit')) die('Head branch was modified');
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'gh-'));
  execFileSync('sh', ['-c', `git clone -q "${bare}" "${d}" && cd "${d}" && git merge -q --squash origin/${p.head} && git -c user.name=g -c user.email=g@g commit -qm "squash" && git push -q origin HEAD:${p.base}`], { stdio: 'ignore' });
  p.state = 'MERGED'; save();
} else die('fake gh: ' + a.join(' '));
