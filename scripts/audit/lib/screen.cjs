// A real Chrome window on a virtual screen, with real mouse and keyboard. Needs Xvfb, openbox, xdotool and ImageMagick.
const { spawn, execFileSync } = require("child_process");
const path = require("path");
const { launch, sleep, ROOT, OUT } = require("./rig.cjs");
const WebSocket = require(path.join(ROOT, "node_modules/ws"));
async function screen(opts = {}) {
  const missing = ["Xvfb", "openbox", "xdotool", "import"].filter((c) => { try { execFileSync("which", [c], { stdio: "ignore" }); return false; } catch { return true; } });
  if (missing.length) { console.log(`SKIPPED: needs ${missing.join(", ")} (apt-get install xvfb openbox xdotool imagemagick)`); process.exit(0); }
  const disp = ":" + (90 + Math.floor(Math.random() * 400)), env = { ...process.env, DISPLAY: disp };
  const xv = spawn("Xvfb", [disp, "-screen", "0", "1400x900x24"], { stdio: "ignore" }); await sleep(800);
  process.env.DISPLAY = disp;
  const ob = spawn("openbox", [], { stdio: "ignore", env }); await sleep(500);
  const port = 9300 + Math.floor(Math.random() * 600);
  const rig = await launch({ ...opts, headed: true, args: [`--remote-debugging-port=${port}`, "--use-fake-device-for-media-stream", "--window-size=1300,820", "--window-position=20,20", ...(opts.args || [])] });
  const s = { rig, sleep, port };
  s.x = (...a) => { try { return execFileSync("xdotool", a.map(String), { env }).toString().trim(); } catch (e) { return "xdotool failed: " + String(e.message).slice(0, 80); } };
  s.key = (k) => s.x("key", "--clearmodifiers", k);
  s.type = (t) => s.x("type", "--delay", "15", t);
  s.click = (px, py, b = 1) => s.x("mousemove", Math.round(px), Math.round(py), "click", b);
  s.shot = (name) => execFileSync("import", ["-window", "root", path.join(OUT, name)], { env });
  s.windows = () => s.x("search", "--onlyvisible", "--name", "Chrom").split("\n").filter(Boolean);
  s.attach = async (match, n = 0) => { // reaches the docked side panel, which the normal test tool cannot see
    const t = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).filter((q) => match.test(q.url))[n]; if (!t) return null;
    const ws = new WebSocket(t.webSocketDebuggerUrl, { perMessageDeflate: false }); await new Promise((r) => ws.on("open", r));
    let id = 0; const wait = new Map(); ws.on("message", (d) => { const m = JSON.parse(d); wait.get(m.id)?.(m); wait.delete(m.id); });
    const send = (method, params = {}) => new Promise((r) => { const k = ++id; wait.set(k, r); ws.send(JSON.stringify({ id: k, method, params })); });
    const p = { send, id: t.id, close: () => ws.close() };
    p.eval = async (fn, ...a) => { const r = await send("Runtime.evaluate", { expression: typeof fn === "string" ? fn : `(${fn})(${a.map((v) => JSON.stringify(v)).join(",")})`, awaitPromise: true, returnByValue: true, userGesture: true }); return r.result?.exceptionDetails ? "ERR " + (r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text) : r.result?.result?.value; };
    await p.eval("window.__toasts=[]; (t=>{let a=0; new MutationObserver(()=>{const s=t.textContent.trim(); if(s&&!(window.__toasts.at(-1)===s&&Date.now()-a<60)) window.__toasts.push(s); a=Date.now();}).observe(t,{childList:true,characterData:true,subtree:true})})(document.getElementById('toastNotification')||document.body)");
    return p;
  };
  s.panels = () => rig.sw.evaluate(() => chrome.runtime.getContexts({ contextTypes: ["SIDE_PANEL"] }).then((c) => c.map((y) => y.windowId)));
  s.waitPanel = async (ms = 3000, want = 1) => { const t = Date.now(); while (Date.now() - t < ms) { if ((await s.panels()).length >= want) return Date.now() - t; await sleep(20); } return null; };
  s.last = (p) => p.eval(() => [...document.querySelectorAll(".message-row.assistant:not(.is-writing) .message-content, .diagnostic-card")].at(-1)?.textContent.replace(/\s+/g, " ").trim() || "");
  s.close = async () => { await rig.close(); ob.kill(); xv.kill(); };
  return s;
}
module.exports = { screen };
