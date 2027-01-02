/**
 * Shows an answer's Markdown as real formatting. Builds page elements directly and never parses HTML, so text
 * in an answer can not become code. Only http(s) links are made clickable.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.SidekickMarkdown = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const FENCE = /^\s{0,3}(```+|~~~+)\s*([\w+#.-]*)\s*$/;
  const HEADING = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/;
  const RULE = /^\s{0,3}(?:(?:-\s*){3,}|(?:\*\s*){3,}|(?:_\s*){3,})$/;
  const ITEM = /^(\s*)(?:([-*•+])|(\d{1,4})[.)])\s+(.*)$/;
  const QUOTE = /^\s{0,3}>\s?(.*)$/;
  const TABLE_LINE = /^\s*\|?(?:\s*:?-{1,}:?\s*\|)+\s*(?::?-{1,}:?\s*)?$/;
  const isTableStart = (lines, i) => lines[i].includes("|") && i + 1 < lines.length && lines[i + 1].includes("-") && TABLE_LINE.test(lines[i + 1]);

  /** Cuts the text into paragraphs, lists, tables and so on: [{ type, source }]. */
  function splitBlocks(text) {
    const lines = String(text || "").replace(/\r\n?/g, "\n").split("\n");
    const blocks = [];
    let i = 0;
    const take = (type, end) => {
      blocks.push({ type, source: lines.slice(i, end).join("\n") });
      i = end;
    };
    while (i < lines.length) {
      const line = lines[i];
      if (!line.trim()) { i++; continue; }
      const fence = line.match(FENCE);
      if (fence) {
        let end = i + 1;
        while (end < lines.length && !(lines[end].trim().startsWith(fence[1]) && lines[end].trim().replace(/[`~]/g, "") === "")) end++;
        take("code", Math.min(lines.length, end + 1));
      } else if (HEADING.test(line)) {
        take("heading", i + 1);
      } else if (RULE.test(line)) {
        take("rule", i + 1);
      } else if (isTableStart(lines, i)) {
        let end = i + 2;
        while (end < lines.length && lines[end].includes("|")) end++;
        take("table", end);
      } else if (ITEM.test(line)) {
        let end = i + 1;
        while (end < lines.length) {
          const next = lines[end];
          if (ITEM.test(next) || /^\s{2,}\S/.test(next)) { end++; continue; }
          // A blank line stays inside the list only if the list goes on after it
          if (!next.trim() && end + 1 < lines.length && (ITEM.test(lines[end + 1]) || /^\s{2,}\S/.test(lines[end + 1]))) { end++; continue; }
          break;
        }
        take("list", end);
      } else if (QUOTE.test(line)) {
        let end = i + 1;
        while (end < lines.length && QUOTE.test(lines[end])) end++;
        take("quote", end);
      } else {
        let end = i + 1;
        while (end < lines.length && lines[end].trim() && !FENCE.test(lines[end]) && !HEADING.test(lines[end]) && !ITEM.test(lines[end]) && !QUOTE.test(lines[end]) && !isTableStart(lines, end)) end++;
        take("text", end);
      }
    }
    return blocks;
  }

  const make = (tag, className) => {
    const el = document.createElement(tag);
    if (className) el.className = className;
    return el;
  };

  const INLINE = new RegExp([
    "(`+)([^`]|[^`][\\s\\S]*?[^`])\\1(?!`)", // 1,2 code
    "\\[([^\\]\\n]{1,300})\\]\\((https?:\\/\\/[^\\s)]+)(?:\\s+\"[^\"]*\")?\\)", // 3,4 link
    "(https?:\\/\\/[^\\s<>\"'`|)\\]]+)", // 5 bare address
    "\\*\\*(?=\\S)([\\s\\S]*?\\S)\\*\\*", // 6 bold
    "__(?=\\S)([\\s\\S]*?\\S)__(?!\\w)", // 7 bold
    "~~(?=\\S)([\\s\\S]*?\\S)~~", // 8 crossed out
    "\\*(?=[^\\s*])([^*\\n]*?[^\\s*])\\*(?!\\*)", // 9 italic
    "(?<![\\w])_(?=[^\\s_])([^_\\n]*?[^\\s_])_(?!\\w)" // 10 italic
  ].join("|"), "g");

  function addLink(parent, url, label) {
    const a = make("a");
    a.href = url;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.textContent = label;
    parent.appendChild(a);
  }

  function addInline(parent, text, depth = 0) {
    let last = 0;
    const addPlain = (s) => { if (s) parent.appendChild(document.createTextNode(s)); };
    if (depth > 4) return addPlain(text);
    for (const m of String(text).matchAll(INLINE)) {
      addPlain(text.slice(last, m.index));
      last = m.index + m[0].length;
      const wrap = (tag, inner) => {
        const el = make(tag);
        addInline(el, inner, depth + 1);
        parent.appendChild(el);
      };
      if (m[2] !== undefined) {
        const code = make("code");
        code.textContent = m[2].trim() || m[2];
        parent.appendChild(code);
      } else if (m[4]) {
        addLink(parent, m[4], m[3]);
      } else if (m[5]) {
        const url = m[5].replace(/[.,;:!?]+$/, "");
        addLink(parent, url, url);
        last -= m[5].length - url.length;
      } else if (m[6] !== undefined) wrap("strong", m[6]);
      else if (m[7] !== undefined) wrap("strong", m[7]);
      else if (m[8] !== undefined) wrap("s", m[8]);
      else wrap("em", m[9] ?? m[10]);
    }
    addPlain(text.slice(last));
  }

  function addLines(parent, text) {
    text.split("\n").forEach((line, i) => {
      if (i > 0) parent.appendChild(make("br"));
      addInline(parent, line.trim());
    });
  }

  const cellsOf = (line) => line.trim().replace(/^\|/, "").replace(/\|$/, "").split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, "|"));

  function buildTable(source) {
    const [head, line, ...rows] = source.split("\n");
    const sides = cellsOf(line).map((c) => (/^:-+:$/.test(c) ? "center" : /-:$/.test(c) ? "right" : ""));
    const names = cellsOf(head);
    const wrap = make("div", "md-table");
    wrap.tabIndex = 0;
    wrap.setAttribute("role", "region");
    wrap.setAttribute("aria-label", "Table");
    const table = make("table");
    const addRow = (parent, tag, cells) => {
      const tr = make("tr");
      names.forEach((_n, i) => {
        const cell = make(tag);
        if (sides[i]) cell.style.textAlign = sides[i];
        (cells[i] || "").split(/<br\s*\/?>/i).forEach((part, n) => {
          if (n > 0) cell.appendChild(make("br"));
          addInline(cell, part);
        });
        tr.appendChild(cell);
      });
      parent.appendChild(tr);
    };
    const thead = make("thead");
    addRow(thead, "th", names);
    const tbody = make("tbody");
    rows.forEach((r) => addRow(tbody, "td", cellsOf(r)));
    table.append(thead, tbody);
    wrap.appendChild(table);
    return wrap;
  }

  function buildList(source) {
    const top = make("div");
    const open = []; // lists we are inside of, outermost first: { indent, el, item }
    for (const line of source.split("\n")) {
      const m = line.match(ITEM);
      if (!m) {
        const item = open[open.length - 1]?.item;
        if (item && line.trim()) {
          item.appendChild(make("br"));
          addInline(item, line.trim());
        }
        continue;
      }
      const indent = m[1].replace(/\t/g, "    ").length;
      const tag = m[2] ? "ul" : "ol";
      while (open.length > 1 && indent < open[open.length - 1].indent) open.pop();
      let current = open[open.length - 1];
      if (!current || indent >= current.indent + 2) {
        const el = make(tag);
        if (tag === "ol" && Number(m[3]) > 1) el.start = Number(m[3]);
        (current?.item || top).appendChild(el);
        current = { indent, el, item: null };
        open.push(current);
      } else if (current.el.tagName.toLowerCase() !== tag) {
        const el = make(tag);
        if (tag === "ol" && Number(m[3]) > 1) el.start = Number(m[3]);
        current.el.parentNode.appendChild(el);
        current.el = el;
      }
      const item = make("li");
      const task = m[4].match(/^\[([ xX])\]\s+(.*)$/);
      addInline(item, task ? `${task[1] === " " ? "☐" : "☑"} ${task[2]}` : m[4]);
      current.el.appendChild(item);
      current.item = item;
    }
    return top.childNodes.length === 1 ? top.firstChild : top;
  }

  function buildBlock({ type, source }) {
    if (type === "code") {
      const lines = source.split("\n");
      const mark = lines[0].trim().slice(0, 3);
      const closed = lines.length > 1 && lines[lines.length - 1].trim().startsWith(mark);
      const pre = make("pre");
      pre.tabIndex = 0;
      const code = make("code");
      code.textContent = lines.slice(1, closed ? -1 : undefined).join("\n");
      pre.appendChild(code);
      return pre;
    }
    if (type === "heading") {
      const [, marks, words] = source.match(HEADING);
      const el = make("h2"); // all one level: an answer may start with "##" or jump from "#" to "###"
      if (marks.length < 2) el.className = "md-top";
      addInline(el, words);
      return el;
    }
    if (type === "rule") return make("hr");
    if (type === "table") return buildTable(source);
    if (type === "list") return buildList(source);
    if (type === "quote") {
      const el = make("blockquote");
      splitBlocks(source.split("\n").map((l) => l.match(QUOTE)[1]).join("\n")).forEach((b) => el.appendChild(buildBlock(b)));
      return el;
    }
    const p = make("p");
    addLines(p, source);
    return p;
  }

  /**
   * Keeps `container` showing `text`. Call it again as the text grows: only what changed is built again, so a
   * long answer stays cheap to show while it is being written.
   */
  function show(container, text) {
    const blocks = splitBlocks(text);
    const before = container._mdBlocks || [];
    let same = 0;
    while (same < blocks.length && same < before.length && blocks[same].source === before[same].source && blocks[same].type === before[same].type) same++;
    while (container.childNodes.length > same) container.lastChild.remove();
    for (const block of blocks.slice(same)) container.appendChild(buildBlock(block));
    container._mdBlocks = blocks;
  }

  return { show, splitBlocks };
});
