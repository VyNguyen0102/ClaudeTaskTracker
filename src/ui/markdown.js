// A small, safe Markdown-to-HTML renderer for task descriptions and change summaries.
// All text is escaped first (same rules as h() in app.js), so raw HTML in the input is shown as text.
// Links are not parsed: link syntax stays as its raw source text.
// Works in the browser (window.renderMarkdown) and in Node (module.exports).
(function () {
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // Inline formatting on already escaped text. Code spans are cut out first so their content stays literal.
  function inline(text) {
    var parts = esc(text).split(/(`[^`\n]+`)/);
    return parts.map(function (p, i) {
      if (i % 2) return '<code>' + p.slice(1, -1) + '</code>';
      return p
        .replace(/\*\*(?=\S)([^*\n]*?\S)\*\*/g, '<strong>$1</strong>')
        .replace(/(^|[^*\w])\*(?=[^\s*])([^*\n]*?[^\s*])\*(?![*\w])/g, '$1<em>$2</em>');
    }).join('');
  }

  var FENCE = /^\s*```/;
  var HEADING = /^(#{1,3})\s+(.*?)\s*#*\s*$/;
  var BULLET = /^\s*[-*]\s+(.*)$/;
  var NUMBER = /^\s*\d+[.)]\s+(.*)$/;

  function renderMarkdown(text) {
    if (text == null || text === '') return '';
    var lines = String(text).replace(/\r\n?/g, '\n').split('\n');
    var out = [], para = [], list = null;

    function flushPara() {
      if (para.length) out.push('<p>' + para.map(inline).join('<br>') + '</p>');
      para = [];
    }
    function flushList() {
      if (list) out.push('<' + list.tag + '>' + list.items.map(function (x) { return '<li>' + inline(x) + '</li>'; }).join('') + '</' + list.tag + '>');
      list = null;
    }
    function flush() { flushPara(); flushList(); }

    for (var i = 0; i < lines.length; i++) {
      var line = lines[i], m;
      if (FENCE.test(line)) {
        flush();
        var code = [];
        for (i++; i < lines.length && !FENCE.test(lines[i]); i++) code.push(lines[i]);
        out.push('<pre><code>' + esc(code.join('\n')) + '</code></pre>');
        continue;
      }
      if (!line.trim()) { flush(); continue; }
      if ((m = HEADING.exec(line))) {
        flush();
        var lvl = m[1].length;
        out.push('<h' + lvl + '>' + inline(m[2]) + '</h' + lvl + '>');
        continue;
      }
      var b = BULLET.exec(line), n = !b && NUMBER.exec(line);
      if (b || n) {
        flushPara();
        var tag = b ? 'ul' : 'ol';
        if (list && list.tag !== tag) flushList();
        if (!list) list = { tag: tag, items: [] };
        list.items.push((b || n)[1]);
        continue;
      }
      // A plain line right after a list item continues that item.
      if (list && /^\s+/.test(line)) { list.items[list.items.length - 1] += ' ' + line.trim(); continue; }
      flushList();
      para.push(line.trim());
    }
    flush();
    return out.join('');
  }

  if (typeof window !== 'undefined') window.renderMarkdown = renderMarkdown;
  if (typeof module !== 'undefined' && module.exports) module.exports = { renderMarkdown: renderMarkdown };
})();
