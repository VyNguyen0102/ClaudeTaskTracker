'use strict';
// Test commands run WITHOUT a shell. Any shell control character outside quotes is rejected.
function parseCommand(text) {
  const args = []; let cur = '', quote = null, has = false;
  const s = String(text || '').trim();
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '\n' || c === '\r' || c === '\0') return { error: 'The command must be on one line' };
    if (quote) {
      if (c === quote) quote = null;
      else if (quote === '"' && (c === '$' || c === '`' || c === '\\')) return { error: `Character not allowed: ${c} ` };
      else cur += c;
    } else if (c === '"' || c === "'") { quote = c; has = true; }
    else if (/\s/.test(c)) { if (has || cur) { args.push(cur); cur = ''; has = false; } }
    else if (';&|<>`$\\(){}!'.includes(c)) return { error: `Character not allowed: ${c} ` };
    else cur += c;
  }
  if (quote) return { error: 'Missing closing quote' };
  if (has || cur) args.push(cur);
  if (!args.length) return { error: 'No command given' };
  if (/^[A-Za-z_]\w*=/.test(args[0])) return { error: 'Do not set environment variables in the command' };
  return { args };
}
// True when an allowed entry is a prefix of the command, compared argument by argument.
function isAllowed(text, allowed) {
  const p = parseCommand(text);
  if (p.error) return false;
  return allowed.some((a) => {
    const q = parseCommand(a);
    return !q.error && q.args.length <= p.args.length && q.args.every((x, i) => x === p.args[i]);
  });
}
module.exports = { parseCommand, isAllowed };
