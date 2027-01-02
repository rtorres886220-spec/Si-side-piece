import fs from "fs";
import path from "path";
import { ALL_MANUAL_ENTRIES_COUNT, MANUAL_CHAPTERS, MANUAL_META } from "../src/manualContent";

function escHtml(input: string): string {
  return String(input || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Generates offline, zero-dependency, strict MV3 CSP-compliant
 * public/manual.html + public/manual.js from src/manualContent.ts.
 */
export function buildOfflineManual(rootDir = process.cwd()) {
  const publicDir = path.join(rootDir, "public");
  const navHtml = MANUAL_CHAPTERS.map(
    (ch) =>
      `<a class="nav-link" href="#ch-${escHtml(ch.id)}"><span class="nav-num">${escHtml(
        ch.number
      )}</span><span>${escHtml(ch.title)}</span></a>`
  ).join("\n        ");

  const sectionsHtml = MANUAL_CHAPTERS.map((ch) => {
    const entriesHtml = ch.entries
      .map((entry) => {
        const badge = entry.badge
          ? `<span class="badge">${escHtml(entry.badge)}</span>`
          : "";
        const steps = entry.how.map((s) => `<li>${escHtml(s)}</li>`).join("");
        const exampleBlock = entry.example
          ? `<div class="example-row">
              <div class="example-text"><span class="label-inline">Try this</span><code>${escHtml(
                entry.example
              )}</code></div>
              <button type="button" class="copy-btn" data-copy="${escHtml(
                entry.example
              )}">Copy</button>
            </div>`
          : "";
        const tipBlock = entry.tip
          ? `<div class="tip"><strong>Good to know:</strong> ${escHtml(entry.tip)}</div>`
          : "";

        return `<article class="entry" data-search="${escHtml(
          [
            ch.title,
            entry.title,
            entry.badge || "",
            entry.what,
            entry.why,
            entry.how.join(" "),
            entry.example || "",
            entry.tip || "",
          ]
            .join(" ")
            .toLowerCase()
        )}">
            <div class="entry-head">
              <h4>${escHtml(entry.title)}</h4>
              ${badge}
            </div>
            <div class="two-col">
              <div>
                <div class="field-label">What it is</div>
                <p>${escHtml(entry.what)}</p>
              </div>
              <div>
                <div class="field-label">Why it helps</div>
                <p class="dim">${escHtml(entry.why)}</p>
              </div>
            </div>
            <div>
              <div class="field-label">How to use it</div>
              <ol>${steps}</ol>
            </div>
            ${exampleBlock}
            ${tipBlock}
          </article>`;
      })
      .join("\n        ");

    return `<section class="chapter" id="ch-${escHtml(ch.id)}" data-chapter="${escHtml(
      ch.id
    )}">
        <div class="chapter-head">
          <div class="chapter-num">CHAPTER ${escHtml(ch.number)}</div>
          <h2>${escHtml(ch.title)}</h2>
          <p class="chapter-intro">${escHtml(ch.intro)}</p>
        </div>
        <div class="entries">
          ${entriesHtml}
        </div>
      </section>`;
  }).join("\n\n      ");

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escHtml(MANUAL_META.title)} (${escHtml(MANUAL_META.version)})</title>
  <style>
    @font-face {
      font-family: "Geist";
      font-weight: 100 900;
      font-style: normal;
      src: url("fonts/Geist-VariableFont.woff2") format("woff2-variations"),
           url("fonts/Geist-VariableFont.woff2") format("woff2");
      font-display: swap;
    }
    @font-face {
      font-family: "Geist Mono";
      font-weight: 100 900;
      font-style: normal;
      src: url("fonts/GeistMono-VariableFont.woff2") format("woff2-variations"),
           url("fonts/GeistMono-VariableFont.woff2") format("woff2");
      font-display: swap;
    }
    :root {
      color-scheme: dark;
      --bg: #0e0f12;
      --surface: #14161a;
      --sidebar: #111317;
      --ink: #eef0f4;
      --ink-dim: #b4bcc9;
      --mute: #9ca6b8;
      --hairline: rgba(255, 255, 255, 0.1);
      --font-sans: "Geist", -apple-system, BlinkMacSystemFont, sans-serif;
      --font-mono: "Geist Mono", ui-monospace, SFMono-Regular, monospace;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html { scroll-behavior: smooth; }
    @media (prefers-reduced-motion: reduce) {
      html { scroll-behavior: auto; }
    }
    body {
      background: var(--bg);
      color: var(--ink);
      font-family: var(--font-sans);
      font-size: 14px;
      font-weight: 400;
      line-height: 1.65;
      -webkit-font-smoothing: antialiased;
    }
    .topbar {
      position: sticky;
      top: 0;
      z-index: 20;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 12px 20px;
      background: rgba(14, 15, 18, 0.96);
      border-bottom: 1px solid var(--hairline);
    }
    .brand { display: flex; align-items: baseline; gap: 10px; }
    .brand h1 { font-size: 15px; font-weight: 500; color: var(--ink); }
    .brand span { font-family: var(--font-mono); font-size: 12px; color: var(--mute); }
    .search-wrap { display: flex; align-items: center; gap: 8px; }
    .search-input {
      width: 260px;
      max-width: 70vw;
      height: 34px;
      background: var(--surface);
      border: 1px solid rgba(255, 255, 255, 0.14);
      border-radius: 6px;
      padding: 6px 12px;
      color: var(--ink);
      font-family: var(--font-sans);
      font-size: 13px;
      outline: none;
    }
    .search-input:focus { border-color: rgba(255, 255, 255, 0.36); }
    .search-input::placeholder { color: var(--mute); }
    .clear-btn {
      background: rgba(255, 255, 255, 0.04);
      border: 1px solid rgba(255, 255, 255, 0.14);
      border-radius: 6px;
      color: var(--ink-dim);
      font-size: 12px;
      height: 34px;
      padding: 0 12px;
      cursor: pointer;
    }
    .clear-btn:hover { color: var(--ink); background: rgba(255, 255, 255, 0.08); }
    .hidden { display: none !important; }
    .layout { display: flex; min-height: calc(100vh - 59px); }
    aside {
      width: 256px;
      flex-shrink: 0;
      border-right: 1px solid var(--hairline);
      background: var(--sidebar);
      padding: 18px 12px;
      position: sticky;
      top: 59px;
      height: calc(100vh - 59px);
      overflow-y: auto;
    }
    .aside-label {
      padding: 0 10px 8px;
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--mute);
    }
    .nav-link {
      display: flex;
      gap: 8px;
      align-items: center;
      padding: 7px 10px;
      border-radius: 6px;
      color: var(--ink-dim);
      text-decoration: none;
      font-size: 13px;
      line-height: 1.4;
      transition: color 140ms ease, background-color 140ms ease;
    }
    .nav-link:hover { color: var(--ink); background: rgba(255, 255, 255, 0.05); }
    .nav-num { font-family: var(--font-mono); font-size: 11px; color: var(--mute); flex-shrink: 0; }
    .aside-foot {
      margin-top: 20px;
      padding: 0 10px;
      font-size: 12px;
      color: var(--mute);
      line-height: 1.5;
    }
    main {
      flex: 1;
      min-width: 0;
      padding: 32px 24px 72px;
      display: flex;
      justify-content: center;
    }
    .content { width: 100%; max-width: 780px; }
    .hero { border-bottom: 1px solid var(--hairline); padding-bottom: 20px; margin-bottom: 32px; }
    .eyebrow {
      font-size: 12px;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--mute);
      margin-bottom: 6px;
    }
    .hero h2 { font-size: 22px; font-weight: 500; margin-bottom: 6px; }
    .hero p { color: var(--ink-dim); font-size: 14px; }
    .match-meta { margin-top: 8px; font-size: 12px; color: var(--ink-dim); }
    .empty-state {
      background: var(--surface);
      border: 1px solid var(--hairline);
      border-radius: 10px;
      padding: 24px;
      text-align: center;
      color: var(--ink-dim);
      margin-bottom: 24px;
    }
    .chapter { margin-bottom: 40px; scroll-margin-top: 76px; }
    .chapter-head { border-bottom: 1px solid var(--hairline); padding-bottom: 12px; margin-bottom: 16px; }
    .chapter-num { font-family: var(--font-mono); font-size: 12px; color: var(--mute); margin-bottom: 4px; }
    .chapter-head h2 { font-size: 18px; font-weight: 500; color: var(--ink); }
    .chapter-intro { margin-top: 4px; font-size: 13px; color: var(--ink-dim); }
    .entries { display: flex; flex-direction: column; gap: 12px; }
    .entry {
      background: var(--surface);
      border: 1px solid var(--hairline);
      border-radius: 10px;
      padding: 18px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .entry-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: baseline; gap: 8px; }
    .entry-head h4 { font-size: 15px; font-weight: 500; color: var(--ink); }
    .badge {
      font-size: 11px;
      color: var(--ink-dim);
      background: rgba(255, 255, 255, 0.05);
      border: 1px solid var(--hairline);
      border-radius: 5px;
      padding: 2px 7px;
    }
    .two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; font-size: 13px; }
    .field-label {
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--mute);
      margin-bottom: 3px;
    }
    .entry p { color: var(--ink); }
    .entry p.dim { color: var(--ink-dim); }
    .entry ol { padding-left: 18px; font-size: 13px; color: var(--ink); }
    .entry li { margin-bottom: 3px; }
    .example-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      background: rgba(255, 255, 255, 0.025);
      border: 1px solid var(--hairline);
      border-radius: 6px;
      padding: 8px 10px;
    }
    .example-text { min-width: 0; font-size: 12px; }
    .label-inline { font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; color: var(--mute); margin-right: 8px; }
    code { font-family: var(--font-mono); font-size: 12px; color: var(--ink); word-break: break-word; }
    .copy-btn {
      background: rgba(255, 255, 255, 0.05);
      border: 1px solid rgba(255, 255, 255, 0.14);
      border-radius: 6px;
      color: var(--ink-dim);
      font-size: 12px;
      padding: 4px 10px;
      cursor: pointer;
      flex-shrink: 0;
    }
    .copy-btn:hover { color: var(--ink); background: rgba(255, 255, 255, 0.1); }
    .tip {
      border-top: 1px solid var(--hairline);
      padding-top: 8px;
      font-size: 12px;
      color: var(--ink-dim);
    }
    .tip strong { font-weight: 500; color: var(--ink); }
    @media (max-width: 820px) {
      aside { display: none; }
      .two-col { grid-template-columns: 1fr; }
      main { padding: 20px 14px 56px; }
    }
  </style>
</head>
<body>
  <header class="topbar">
    <div class="brand">
      <h1>${escHtml(MANUAL_META.title)}</h1>
      <span>${escHtml(MANUAL_META.version)}</span>
    </div>
    <div class="search-wrap">
      <input id="manualSearch" class="search-input" type="text" placeholder="Search any tool or task…" aria-label="Search manual" />
      <button id="clearSearchBtn" class="clear-btn hidden" type="button">Clear</button>
    </div>
  </header>

  <div class="layout">
    <aside>
      <div class="aside-label">Chapters (${MANUAL_CHAPTERS.length})</div>
      <nav aria-label="Manual chapters">
        ${navHtml}
      </nav>
      <div class="aside-foot">
        ${ALL_MANUAL_ENTRIES_COUNT} plain-English guides included offline inside your SI extension.
      </div>
    </aside>

    <main>
      <div class="content">
        <div class="hero">
          <div class="eyebrow">Plain-English Handbook · ${escHtml(MANUAL_META.version)}</div>
          <h2>${escHtml(MANUAL_META.title)}</h2>
          <p>${escHtml(MANUAL_META.subtitle)}</p>
          <div id="matchMeta" class="match-meta hidden"></div>
        </div>

        <div id="emptyState" class="empty-state hidden">
          No guides matched your search. Try a simple word like "summary", "password", "undo", "price", or "macro".
        </div>

        ${sectionsHtml}
      </div>
    </main>
  </div>

  <script src="manual.js"></script>
</body>
</html>
`;

  const js = `(function () {
  var input = document.getElementById("manualSearch");
  var clearBtn = document.getElementById("clearSearchBtn");
  var matchMeta = document.getElementById("matchMeta");
  var emptyState = document.getElementById("emptyState");
  var chapters = Array.prototype.slice.call(document.querySelectorAll(".chapter"));

  function applyFilter() {
    var q = (input && input.value ? input.value : "").trim().toLowerCase();
    if (clearBtn) clearBtn.classList.toggle("hidden", !q);
    var totalShown = 0;

    chapters.forEach(function (chapter) {
      var entries = Array.prototype.slice.call(chapter.querySelectorAll(".entry"));
      var chapterShown = 0;
      entries.forEach(function (entry) {
        var hay = entry.getAttribute("data-search") || "";
        var ok = !q || hay.indexOf(q) !== -1;
        entry.classList.toggle("hidden", !ok);
        if (ok) {
          chapterShown++;
          totalShown++;
        }
      });
      chapter.classList.toggle("hidden", chapterShown === 0);
    });

    if (matchMeta) {
      if (q) {
        matchMeta.textContent = "Showing " + totalShown + " matching " + (totalShown === 1 ? "guide" : "guides") + ".";
        matchMeta.classList.remove("hidden");
      } else {
        matchMeta.classList.add("hidden");
      }
    }
    if (emptyState) {
      emptyState.classList.toggle("hidden", totalShown > 0);
    }
  }

  if (input) input.addEventListener("input", applyFilter);
  if (clearBtn) {
    clearBtn.addEventListener("click", function () {
      if (input) {
        input.value = "";
        input.focus();
      }
      applyFilter();
    });
  }

  document.addEventListener("click", function (ev) {
    var btn = ev.target && ev.target.closest ? ev.target.closest(".copy-btn") : null;
    if (!btn) return;
    var text = btn.getAttribute("data-copy") || "";
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).catch(function () {});
    }
    var orig = btn.textContent;
    btn.textContent = "Copied";
    window.setTimeout(function () {
      btn.textContent = orig || "Copy";
    }, 1500);
  });
})();
`;

  fs.writeFileSync(path.join(publicDir, "manual.html"), html, "utf-8");
  fs.writeFileSync(path.join(publicDir, "manual.js"), js, "utf-8");
  return { chapters: MANUAL_CHAPTERS.length, entries: ALL_MANUAL_ENTRIES_COUNT };
}

if (process.argv[1] && process.argv[1].endsWith("build-manual.ts")) {
  const res = buildOfflineManual();
  console.log(`[build-manual] Wrote public/manual.html & public/manual.js (${res.chapters} chapters, ${res.entries} entries)`);
}
