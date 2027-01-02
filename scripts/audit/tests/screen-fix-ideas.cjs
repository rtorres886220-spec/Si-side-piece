// Tries small fixes on a temporary copy of the extension (the project is not touched) to see whether they really work in a real window.
const fs = require("fs"); const path = require("path"); const http = require("http");
const { screen } = require("../lib/screen.cjs"); const { ROOT } = require("../lib/rig.cjs"); const { script } = require("../lib/agent.cjs");
const { WebSocketServer } = require(path.join(ROOT, "node_modules/ws"));
const swap = (f, a, b) => { const s = fs.readFileSync(f, "utf8"); if (s.split(a).length !== 2) throw new Error("patch does not fit: " + a.slice(0, 60)); fs.writeFileSync(f, s.replace(a, () => b)); };
function patch(ext) {
  const bg = path.join(ext, "background.js"), mf = path.join(ext, "manifest.json");
  swap(mf, '"default": "Alt+Shift+X"', '"default": "Alt+Shift+K"'); swap(mf, '"mac": "Alt+Shift+X"', '"mac": "Alt+Shift+K"');
  swap(mf, "connect-src https://generativelanguage.googleapis.com https: http:;", "connect-src https://generativelanguage.googleapis.com https: http: ws: wss:;");
  // open the panel first, before anything that waits: Chrome only allows it directly after the key press
  swap(bg, `chrome.commands.onCommand.addListener(async (command) => {`, `chrome.commands.onCommand.addListener(async (command, pressedIn) => {\n    if (command === "quick-summarize" && pressedIn?.windowId !== undefined) chrome.sidePanel.open({ windowId: pressedIn.windowId }).catch((e) => { self.__open = e.message; });`);
  swap(bg, `chrome.omnibox.onInputEntered.addListener(async (text) => {`, `let lastWin = chrome.windows.WINDOW_ID_NONE; chrome.windows.getLastFocused().then((w) => { lastWin = w.id; }); chrome.windows.onFocusChanged.addListener((id) => { if (id > 0) lastWin = id; });\n  chrome.omnibox.onInputEntered.addListener(async (text) => {\n    chrome.sidePanel.open({ windowId: lastWin }).catch((e) => { self.__open2 = e.message; });`);
}
async function main() {
  let sockets = 0; const srv = http.createServer((q, r) => { q.resume(); r.writeHead(200, { "content-type": "application/json", "access-control-allow-origin": "*" }); r.end("{}"); }); new WebSocketServer({ server: srv }).on("connection", () => { sockets++; }); await new Promise((r) => srv.listen(3000, "127.0.0.1", r));
  const s = await screen({ patch, args: ["--use-fake-ui-for-media-stream"] }); const { rig, sleep } = s;
  const shut = async (p) => { p?.close(); s.click(400, 500); s.key("ctrl+shift+space"); await sleep(900); return (await s.panels()).length === 0; };
  try {
    console.log("keys:", await rig.sw.evaluate(() => chrome.commands.getAll().then((c) => c.map((y) => `${y.name}=${y.shortcut || "NONE"}`).join(", "))));
    await rig.openSite("shop", "/price"); await sleep(600); s.click(400, 500); await sleep(200);
    let n = rig.model.calls.length; s.key("alt+shift+s"); let t = await s.waitPanel(); await sleep(2500); console.log(`Alt+Shift+S, panel closed: ${t === null ? "did not open " + await rig.sw.evaluate(() => self.__open || "") : `opens in ${t} ms`}, calls ${JSON.stringify(rig.model.calls.slice(n).map((c) => c.kind))}`);
    console.log("   panel closed again:", await shut()); n = rig.model.calls.length;
    s.key("ctrl+l"); await sleep(250); s.type("si"); s.key("Tab"); await sleep(350); s.type("what does it cost"); await sleep(300); s.key("Return"); t = await s.waitPanel(); await sleep(2500);
    console.log(`address bar, panel closed: ${t === null ? "did not open " + await rig.sw.evaluate(() => self.__open2 || "") : `opens in ${t} ms`}, calls ${JSON.stringify(rig.model.calls.slice(n).map((c) => c.kind))}`);
    if (t === null) { s.click(400, 500); s.key("ctrl+shift+space"); await s.waitPanel(); await sleep(900); }
    const p = await s.attach(/sidepanel\.html/); await p.eval(() => document.getElementById("liveVoiceBtn").click()); await sleep(2500);
    console.log(`live voice with ws: and wss: allowed: connections that reached the server ${sockets}`); await p.eval(() => document.getElementById("stopLiveVoiceBtn").click());
    const site = await rig.openSite("shop", "/slowclicks"); const b = script([1, 2, 3, 4, 5, 6].map((k) => ({ el }) => ({ actionType: "CLICK", targetId: el(`Step ${k}`) }))); await rig.sw.evaluate(() => { geminiClient.pacer.startTimestamps = []; });
    rig.model.brain = (i) => { if (i.kind === "answer") return { text: JSON.stringify({ needsBrowser: true, answer: "" }) }; const r = b(i); return r ? { ...r, delayMs: 900 } : r; };
    await p.eval(() => { const i = document.getElementById("promptInput"); i.value = "press all steps"; i.closest("form").requestSubmit(); }); await sleep(2200); s.click(500, 600); await sleep(150); s.key("alt+shift+k"); await sleep(500);
    const at = await site.evaluate(() => (window.hits || []).length); await sleep(2500); console.log(`Alt+Shift+K during a task: status ${await rig.sw.evaluate(() => chrome.storage.session.get("sidekickAgentState").then((r) => r.sidekickAgentState?.status))}, steps when pressed ${at}, 2.5 s later ${await site.evaluate(() => (window.hits || []).length)}`); p.close();
  } catch (e) { console.log("FAILED", e.stack.slice(0, 500)); } finally { await s.close(); srv.closeAllConnections(); srv.close(); }
}
main().catch((e) => { console.error(e); process.exit(1); });
