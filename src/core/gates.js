'use strict';
const { parseCommand, isAllowed } = require('./command');
const REGRESSION = '__regression';
const filled = (x) => typeof x === 'string' && x.trim().length > 0;
const item = (id, text, problems) => ({ id, text, ok: problems.length === 0, problems });

function gate1({ spec, openQuestions, deps, reviewed, onHold, allowed }) {
  const ac = spec.criteria || [], tc = spec.testCases || [], wf = spec.workflow || {};
  const p3 = ac.filter((a) => !tc.some((t) => (t.criteria || []).includes(a.id))).map((a) => `${a.id} has no test case`);
  const p2 = ac.length ? [] : ['No acceptance criteria yet'];
  for (const a of ac) for (const [k, n] of [['given', 'Given'], ['when', 'When'], ['then', 'Then']])
    if (!filled(a[k])) p2.push(`${a.id} is missing ${n}`);
  if (new Set(ac.map((a) => a.id)).size !== ac.length) p2.push('Duplicate AC id');
  const p4 = [];
  if (new Set(tc.map((t) => t.id)).size !== tc.length) p4.push('Duplicate test case id');
  for (const t of tc) {
    for (const [k, n] of [['title', 'a title'], ['precondition', 'a precondition'], ['steps', 'steps'], ['expected', 'an expected result']])
      if (!filled(t[k])) p4.push(`${t.id} is missing ${n}`);
    if (!['ui', 'terminal'].includes(t.evidenceType)) p4.push(`${t.id} is missing an evidence type`);
    if (!(t.criteria || []).length) p4.push(`${t.id} is not linked to any AC`);
    for (const c of t.criteria || []) if (!ac.some((a) => a.id === c)) p4.push(`${t.id} points to ${c} which does not exist`);
    if (filled(t.manualReason)) continue;
    const c = parseCommand(t.command);
    if (c.error) p4.push(`${t.id}: ${c.error}`);
    else if (!isAllowed(t.command, allowed)) p4.push(`${t.id}: command "${t.command}" is not allowed yet`);
  }
  const p5 = [];
  if (typeof wf.needed !== 'boolean') p5.push('Not decided whether a workflow is needed');
  if (!filled(wf.reason)) p5.push('Missing the reason for the workflow decision');
  if (wf.needed === true) {
    if (!filled(wf.mermaid)) p5.push('Missing the workflow diagram');
    else if (wf.error) p5.push(`The diagram does not render: ${wf.error}`);
  }
  return [
    item('G1-1', 'No unanswered questions', openQuestions ? [`${openQuestions} open question(s)`] : []),
    item('G1-2', 'Acceptance criteria are complete', p2),
    item('G1-3', 'Every AC has a test case', p3),
    item('G1-4', 'Test cases are complete and runnable', p4),
    item('G1-5', 'Workflow decision made', p5),
    item('G1-6', 'Independent review passed', reviewed ? [] : ['Review has not passed yet']),
    item('G1-7', 'Dependencies are Done', deps.filter((d) => d.col !== 'done').map((d) => `Waiting for ${d.key}`)),
    item('G1-8', 'Not on hold', onHold ? ['On hold'] : []),
  ];
}

// runs: the latest run of each test case for the spec version and commit being judged.
function gate2({ spec, runs, pr, headSha, regressionCommand, summary }) {
  const tc = spec.testCases || [], by = new Map(runs.map((r) => [r.tc_id, r]));
  const reg = by.get(REGRESSION);
  return [
    item('G2-1', 'A PR is open', pr && pr.state === 'OPEN' ? [] : ['No open PR yet']),
    item('G2-2', 'Every test case has a result', tc.filter((t) => !by.has(t.id)).map((t) => `${t.id} has no result on the latest commit`)),
    item('G2-3', 'Every test case passes', tc.filter((t) => by.has(t.id) && !by.get(t.id).passed).map((t) => `${t.id} failed`)),
    item('G2-4', 'Every test case has a screenshot', tc.filter((t) => !by.has(t.id) || !by.get(t.id).images.length).map((t) => `${t.id} has no screenshot`)),
    item('G2-5', 'Evidence matches the PR commit', !headSha ? ['No commit yet'] : pr && pr.headRefOid === headSha ? [] : ['The PR does not have the latest commit']),
    item('G2-6', 'Existing project tests still pass', !regressionCommand ? [] : !reg ? ['The project tests have not run'] : reg.passed ? [] : ['The project tests failed']),
    item('G2-7', 'The PR has no conflicts', pr && pr.mergeable === 'MERGEABLE' ? [] : [pr && pr.mergeable === 'CONFLICTING' ? 'The PR conflicts with the main branch' : 'GitHub has not confirmed the PR can be merged']),
    item('G2-8', 'Change summary written', filled(summary) ? [] : ['Missing summary']),
  ];
}

function gate3({ spec, runs, pr, headSha }) {
  const tc = spec.testCases || [], ids = new Set(tc.map((t) => t.id));
  const by = new Map(runs.filter((r) => r.tc_id !== REGRESSION).map((r) => [r.tc_id, r]));
  const good = (t) => by.get(t.id) && by.get(t.id).passed && by.get(t.id).images.length > 0;
  const p2 = [];
  for (const a of spec.criteria || []) {
    const mine = tc.filter((t) => t.criteria.includes(a.id));
    if (!mine.length || !mine.every(good)) p2.push(`${a.id} does not have all test cases passing with screenshots`);
  }
  return [
    item('G3-1', 'Tests run match the tests defined', [
      ...tc.filter((t) => !by.has(t.id)).map((t) => `Missing ${t.id}`),
      ...[...by.keys()].filter((k) => !ids.has(k)).map((k) => `Unexpected ${k}`)]),
    item('G3-2', 'Every AC has passing tests with screenshots', p2),
    item('G3-3', 'The PR is still the tested commit', pr && pr.state === 'OPEN' && headSha && pr.headRefOid === headSha ? [] : ['The PR changed or is no longer open']),
    item('G3-4', 'Claude-reported tests are confirmed', [...by.values()].filter((r) => r.source === 'claude' && !r.confirmed).map((r) => `${r.tc_id} needs your confirmation`)),
  ];
}
const passed = (g) => g.every((x) => x.ok);
const missing = (g) => g.flatMap((x) => x.problems.map((p) => `${x.id}: ${p}`));
module.exports = { gate1, gate2, gate3, passed, missing, REGRESSION };
