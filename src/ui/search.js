// Hàm thuần so khớp task theo mã (key) hoặc tiêu đề (title).
// Dùng được cả trong trình duyệt (window.matchTask) lẫn Node (module.exports).
(function () {
  function normalize(s) {
    return String(s == null ? '' : s)
      .replace(/đ/g, 'd')
      .replace(/Đ/g, 'D')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase();
  }

  function matchTask(task, query) {
    var q = normalize(String(query == null ? '' : query).trim());
    if (!q) return true;
    var t = task || {};
    return normalize(t.key).indexOf(q) !== -1 || normalize(t.title).indexOf(q) !== -1;
  }

  if (typeof window !== 'undefined') window.matchTask = matchTask;
  if (typeof module !== 'undefined' && module.exports) module.exports = { matchTask: matchTask };
})();
