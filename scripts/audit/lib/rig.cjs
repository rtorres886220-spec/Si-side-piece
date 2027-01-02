// Starts Chrome with the packed extension (public/sidekick-extension.zip), a stand-in for Gemini and a small test website.
// Nothing here talks to Google, and the project's files are never changed.
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFileSync } = require("child_process");
const { chromium } = require("playwright");
const { startModel, decision } = require("./model.cjs");
const { startSite } = require("./site.cjs");

const ROOT = process.env.SIDEKICK_ROOT || path.resolve(__dirname, "../../..");
const TMP = process.env.RIG_TMP || os.tmpdir();
const CHROME = process.env.CHROME_PATH || ["/opt/pw-browsers/chromium"].find((f) => fs.existsSync(f)) || chromium.executablePath();
const OUT = (process.env.RIG_OUT || path.resolve(__dirname, "../results")) + path.sep;
const KEY = ["AI", "zaTEST_key_for_stand_in_0000000000000"].join(""); // not a real key
/** axe-core checks accessibility. It is not a dependency of the project: `npm install --no-save axe-core`, or point AXE_PATH at axe.min.js. */
const axeSource = () => { const f = process.env.AXE_PATH || path.join(ROOT, "node_modules/axe-core/axe.min.js"); if (!fs.existsSync(f)) { console.log("SKIPPED: axe-core not found. Run: npm install --no-save axe-core"); process.exit(0); } return fs.readFileSync(f, "utf8"); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const mk = (p) => fs.mkdtempSync(path.join(TMP, p));
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : NaN; };

async function launch({ extension = true, key = KEY, brain, realWeb = false, viewport = { width: 1280, height: 800 }, storage = {}, args = [], port = 0, headed = false, patch = null } = {}) {
  const dir = mk("sidekick-audit-");
  const model = await startModel({ dir, brain });
  const site = await startSite(port);
  const ext = path.join(dir, "ext");
  if (extension) execFileSync("unzip", ["-q", path.join(ROOT, "public/sidekick-extension.zip"), "-d", ext]);
  if (extension && patch) patch(ext);
  const rules = `MAP generativelanguage.googleapis.com 127.0.0.1:${model.port}, MAP *.test 127.0.0.1`;
  const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
  const ctx = await chromium.launchPersistentContext(path.join(dir, "profile"), {
    executablePath: CHROME, headless: false, viewport: headed ? null : viewport,
    args: [...(headed ? [] : ["--headless=new"]), "--no-sandbox", "--ignore-certificate-errors", `--host-resolver-rules=${rules}`,
      ...(realWeb && proxy ? [`--proxy-server=${proxy}`, "--proxy-bypass-list=*.test,generativelanguage.googleapis.com,127.0.0.1,localhost"] : ["--no-proxy-server"]),
      ...(extension ? [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`] : ["--disable-extensions"]), ...args]
  });
  const rig = { ctx, model, site, ext, dir, sleep, problems: [], url: (host, p) => `http://${host}.test:${site.port}${p}` };
  const note = (where) => (e) => rig.problems.push(`${where}: ${String(e?.message || e).slice(0, 300)}`);
  if (extension) {
    rig.sw = ctx.serviceWorkers()[0] || await ctx.waitForEvent("serviceworker", { timeout: 20000 });
    rig.id = rig.sw.url().split("/")[2];
    await rig.sw.evaluate(() => {
      self.__errs = [];
      self.addEventListener("error", (e) => self.__errs.push("error: " + e.message));
      self.addEventListener("unhandledrejection", (e) => self.__errs.push("unhandled: " + (e.reason?.message || e.reason)));
    });
    await rig.sw.evaluate((s) => chrome.storage.local.set(s), { ...(key ? { gemini_sidekick_api_key: key } : {}), ...storage });
    rig.openPanel = async () => {
      const panel = await ctx.newPage();
      panel.on("pageerror", note("panel error"));
      panel.on("console", (m) => { if (m.type() === "error") note("panel console")(m.text()); });
      await panel.addInitScript(() => {
        window.__toasts = [];
        addEventListener("DOMContentLoaded", () => {
          const t = document.getElementById("toastNotification");
          let at = 0; if (t) new MutationObserver(() => { const s = t.textContent.trim(); if (s && !(window.__toasts.at(-1) === s && Date.now() - at < 60)) window.__toasts.push(s); at = Date.now(); }).observe(t, { childList: true, characterData: true, subtree: true });
        });
      });
      await panel.goto(`chrome-extension://${rig.id}/sidepanel.html`);
      await panel.waitForFunction(() => document.getElementById("chatForm"));
      await sleep(300);
      return panel;
    };
    rig.swErrors = () => rig.sw.evaluate(() => self.__errs.splice(0)).catch(() => []);
  }
  rig.openSite = async (host, p) => {
    const pg = await ctx.newPage();
    await pg.goto(/^https?:/.test(host) ? host : rig.url(host, p), { waitUntil: "load" });
    await pg.bringToFront();
    return pg;
  };
  rig.close = async () => {
    await ctx.close().catch(() => {});
    model.server.closeAllConnections?.(); model.server.close(); site.server.closeAllConnections?.(); site.server.close();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); // this run's own browser profile
  };
  return rig;
}

/** What the panel shows while an answer is on its way. */
const waiting = (panel) => panel.evaluate(() => [...document.querySelectorAll("#messagesList .is-writing")].map((e) => e.innerText.trim().replace(/\s+/g, " ")).join(" / ")).catch(() => "");
/** The saved chats, oldest first. Chats are stored one key each. */
const savedChats = (sw) => sw.evaluate(async () => {
  const { sidekickChatIndex: index = [] } = await chrome.storage.local.get("sidekickChatIndex");
  const all = await chrome.storage.local.get(index.map((c) => `sidekickChat:${c.id}`));
  return Object.values(all).sort((a, b) => (a.updatedAt || 0) - (b.updatedAt || 0));
});
const replies = (panel) => panel.evaluate(() => [...document.querySelectorAll("#messagesList .message-row.assistant:not(.is-writing) .message-content, #messagesList .diagnostic-card")].map((e) => e.textContent.trim().replace(/\s+/g, " ")));
/** Types into the real composer and waits for a new settled reply, card or question. Returns text and seconds. */
async function ask(panel, text, { timeout = 30000 } = {}) {
  const ALL = "#messagesList .message-row.assistant:not(.is-writing) .message-content, #messagesList .diagnostic-card";
  await panel.evaluate((s) => document.querySelectorAll(s).forEach((e) => { e.__seen = true; }), ALL);
  const t0 = Date.now();
  await panel.evaluate((t) => { const i = document.getElementById("promptInput"); i.value = t; i.closest("form").requestSubmit(); }, text);
  while (Date.now() - t0 < timeout) {
    await sleep(40);
    const fresh = await panel.evaluate((s) => [...document.querySelectorAll(s)].filter((e) => !e.__seen).map((e) => e.textContent.trim().replace(/\s+/g, " ")), ALL);
    if (fresh.length && !/^Thinking…$/.test(fresh.at(-1))) return { text: fresh.at(-1), ms: Date.now() - t0, count: fresh.length };
  }
  return { text: null, ms: Date.now() - t0, count: 0 };
}
const agentState = (sw) => sw.evaluate(() => chrome.storage.session.get("sidekickAgentState").then((r) => r.sidekickAgentState || null));
async function waitAgent(rig, { timeout = 60000, until = ["COMPLETED", "ERROR", "STOPPED", "PAUSED_FOR_USER", "WAITING_APPROVAL"] } = {}) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const s = await agentState(rig.sw).catch(() => null);
    if (s && until.includes(s.status)) return s;
    await sleep(100);
  }
  return agentState(rig.sw);
}
module.exports = { launch, sleep, median, replies, savedChats, waiting, ask, decision, agentState, waitAgent, mk, ROOT, TMP, CHROME, OUT, KEY, axeSource };
