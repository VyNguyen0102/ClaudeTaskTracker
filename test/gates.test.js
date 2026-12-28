'use strict';
const test = require('node:test'), assert = require('node:assert');
const { gate1, gate2, gate3, passed } = require('../src/core/gates');
const { parseCommand, isAllowed } = require('../src/core/command');
const spec = () => ({ workflow: { needed: true, reason: 'r', mermaid: 'flowchart LR\nA-->B' }, criteria: [{ id: 'AC-1', given: 'g', when: 'w', then: 't' }],
  testCases: [{ id: 'TC-1', title: 't', criteria: ['AC-1'], precondition: 'p', steps: 's', expected: 'e', command: 'npm test', evidenceType: 'terminal', manualReason: '' }] });
const c1 = (f = () => {}) => { const x = { spec: spec(), openQuestions: 0, deps: [], reviewed: true, onHold: false, allowed: ['npm test'] }; f(x); return gate1(x); };
const fails = (g) => g.filter((x) => !x.ok).map((x) => x.id);
test('Gate 1: passes when everything is there', () => assert(passed(c1())));
const cases = { 'G1-1': (x) => { x.openQuestions = 1; }, 'G1-2': (x) => { x.spec.criteria[0].then = ' '; }, 'G1-3': (x) => { x.spec.criteria.push({ id: 'AC-2', given: 'g', when: 'w', then: 't' }); }, 'G1-4': (x) => { x.spec.testCases[0].expected = ''; },
  'G1-5': (x) => { x.spec.workflow.mermaid = ''; }, 'G1-6': (x) => { x.reviewed = false; }, 'G1-7': (x) => { x.deps = [{ key: 'A', col: 'finished' }]; }, 'G1-8': (x) => { x.onHold = true; } };
for (const [id, f] of Object.entries(cases)) test(`Gate 1: only ${id} blocks when missing`, () => assert.deepEqual(fails(c1(f)), [id]));
test('Gate 1: disallowed commands, duplicate ids and an undecided workflow are blocked', () => {
  assert.deepEqual(fails(c1((x) => { x.allowed = []; })), ['G1-4']);
  assert.deepEqual(fails(c1((x) => { x.spec.testCases.push({ ...x.spec.testCases[0] }); })), ['G1-4']);
  assert.deepEqual(fails(c1((x) => { delete x.spec.workflow.needed; })), ['G1-5']);
});
const run = (o = {}) => ({ tc_id: 'TC-1', passed: 1, images: [1], source: 'app', confirmed: 0, ...o });
const c2 = (f = () => {}) => { const x = { spec: spec(), runs: [run()], pr: { state: 'OPEN', headRefOid: 'a', mergeable: 'MERGEABLE' }, headSha: 'a', regressionCommand: '', summary: 's' }; f(x); return gate2(x); };
test('Gate 2: each condition', () => {
  assert(passed(c2()));
  assert.deepEqual(fails(c2((x) => { x.pr.state = 'CLOSED'; })), ['G2-1']);
  assert.deepEqual(fails(c2((x) => { x.runs = []; })), ['G2-2', 'G2-4']);
  assert.deepEqual(fails(c2((x) => { x.runs[0].passed = 0; })), ['G2-3']);
  assert.deepEqual(fails(c2((x) => { x.runs[0].images = []; })), ['G2-4']);
  assert.deepEqual(fails(c2((x) => { x.pr.headRefOid = 'b'; })), ['G2-5']);
  assert.deepEqual(fails(c2((x) => { x.regressionCommand = 'npm test'; })), ['G2-6']);
  assert.deepEqual(fails(c2((x) => { x.pr.mergeable = 'CONFLICTING'; })), ['G2-7']);
  assert.deepEqual(fails(c2((x) => { x.summary = ''; })), ['G2-8']);
});
test('Gate 3: each condition', () => {
  const c = (f = () => {}) => { const x = { spec: spec(), runs: [run()], pr: { state: 'OPEN', headRefOid: 'a' }, headSha: 'a' }; f(x); return gate3(x); };
  assert(passed(c()));
  assert.deepEqual(fails(c((x) => { x.runs.push(run({ tc_id: 'TC-9' })); })), ['G3-1']);
  assert.deepEqual(fails(c((x) => { x.runs = []; })), ['G3-1', 'G3-2']);
  assert.deepEqual(fails(c((x) => { x.runs[0].images = []; })), ['G3-2']);
  assert.deepEqual(fails(c((x) => { x.pr.headRefOid = 'b'; })), ['G3-3']);
  assert.deepEqual(fails(c((x) => { x.runs[0].source = 'claude'; })), ['G3-4']);
});
test('Commands: no chaining and nothing outside the allow list', () => {
  assert.deepEqual(parseCommand('npm test -- "a b"').args, ['npm', 'test', '--', 'a b']);
  for (const bad of ['npm test; rm x', 'npm test && x', 'a | b', 'echo $(x)', 'echo "$X"', 'a > b', 'X=1 npm test', "a 'b", '', 'a\nb']) assert(parseCommand(bad).error, bad);
  assert(isAllowed('npm test -- x', ['npm test'])); assert(!isAllowed('npm testx', ['npm test'])); assert(!isAllowed('npm', ['npm test']));
});
test('Environment: reads variables from the login shell, including multi-line values', async () => {
  const fs = require('fs'), os = require('os'), path = require('path'), d = fs.mkdtempSync(path.join(os.tmpdir(), 'sh-')), f = path.join(d, 'sh');
  fs.writeFileSync(f, '#!/bin/sh\necho "hello"\nexport CLAUDE_CONFIG_DIR=/x/y CLAUDECODE=1 NHIEU="a\nb"\neval "$2"\n', { mode: 0o755 });
  const old = process.env.SHELL; process.env.SHELL = f;
  try { const e = await require('../src/core/exec').loginEnv(); assert.equal(e.CLAUDE_CONFIG_DIR, '/x/y'); assert.equal(e.NHIEU, 'a\nb'); assert.equal(e.CLAUDECODE, undefined); assert.match(e.PATH, /\/usr\/local\/bin/); } finally { process.env.SHELL = old; }
});
