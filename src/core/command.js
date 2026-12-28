'use strict';
// Lệnh test được chạy KHÔNG qua shell. Mọi ký tự điều khiển shell nằm ngoài dấu nháy đều bị từ chối.
function parseCommand(text) {
  const args = []; let cur = '', quote = null, has = false;
  const s = String(text || '').trim();
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '\n' || c === '\r' || c === '\0') return { error: 'Lệnh phải nằm trên một dòng' };
    if (quote) {
      if (c === quote) quote = null;
      else if (quote === '"' && (c === '$' || c === '`' || c === '\\')) return { error: `Không cho phép ký tự ${c} trong lệnh` };
      else cur += c;
    } else if (c === '"' || c === "'") { quote = c; has = true; }
    else if (/\s/.test(c)) { if (has || cur) { args.push(cur); cur = ''; has = false; } }
    else if (';&|<>`$\\(){}!'.includes(c)) return { error: `Không cho phép ký tự ${c} trong lệnh` };
    else cur += c;
  }
  if (quote) return { error: 'Thiếu dấu nháy đóng' };
  if (has || cur) args.push(cur);
  if (!args.length) return { error: 'Chưa có lệnh' };
  if (/^[A-Za-z_]\w*=/.test(args[0])) return { error: 'Không đặt biến môi trường trong lệnh' };
  return { args };
}
// Đúng khi một mục cho phép là phần đầu của lệnh, tính theo từng tham số.
function isAllowed(text, allowed) {
  const p = parseCommand(text);
  if (p.error) return false;
  return allowed.some((a) => {
    const q = parseCommand(a);
    return !q.error && q.args.length <= p.args.length && q.args.every((x, i) => x === p.args[i]);
  });
}
module.exports = { parseCommand, isAllowed };
