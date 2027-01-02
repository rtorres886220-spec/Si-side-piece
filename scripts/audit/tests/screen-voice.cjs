// Microphone and live voice. 1: does allowing the mic in a normal tab make it work in the docked panel? 2: does live voice ever reach a running server?
const http = require("http"); const path = require("path");
const { screen } = require("../lib/screen.cjs"); const { ROOT } = require("../lib/rig.cjs");
const { WebSocketServer } = require(path.join(ROOT, "node_modules/ws"));
async function main() {
  const seen = { sockets: 0, paths: [] }; // stands in for your own server on port 3000
  const srv = http.createServer((q, r) => { seen.paths.push(q.url); q.resume(); q.on("end", () => { r.writeHead(200, { "content-type": "application/json", "access-control-allow-origin": "*", "access-control-allow-headers": "*" }); r.end(JSON.stringify({ transcript: "hello from the microphone", ok: true })); }); });
  new WebSocketServer({ server: srv }).on("connection", () => { seen.sockets++; }); await new Promise((r) => srv.listen(3000, "127.0.0.1", r));
  const s = await screen(); const { rig, sleep } = s;
  try {
    await rig.openSite("shop", "/"); await sleep(300); s.click(400, 400); s.key("ctrl+shift+space"); await s.waitPanel(); await sleep(900); const p = await s.attach(/sidepanel\.html/);
    const perm = () => p.eval(() => navigator.permissions.query({ name: "microphone" }).then((q) => q.state));
    console.log("before: microphone permission", await perm());
    const tab = await rig.ctx.newPage(); await tab.goto(`chrome-extension://${rig.id}/sidepanel.html`); await tab.bringToFront(); await sleep(700);
    const ask = tab.evaluate(() => navigator.mediaDevices.getUserMedia({ audio: true }).then((m) => { m.getTracks().forEach((t) => t.stop()); return "allowed"; }, (e) => e.name)); await sleep(1200); s.shot("mic-1.png");
    for (const k of (process.env.MIC_KEYS || "Tab Tab Return").split(" ")) { s.key(k); await sleep(150); }
    console.log("asked in a normal tab:", await Promise.race([ask, sleep(2500).then(() => "no answer yet")])); s.shot("mic-2.png"); await tab.close(); await sleep(300);
    console.log("after: permission seen by the docked panel", await perm());
    await p.eval(() => { window.__toasts = []; document.getElementById("micBtn").click(); }); await sleep(1500); const rec = await p.eval(() => document.getElementById("micBtn").classList.contains("recording"));
    await p.eval(() => document.getElementById("micBtn").click()); await sleep(1500);
    console.log(`microphone button in the docked panel: recording ${rec}; box now ${JSON.stringify(await p.eval(() => document.getElementById("promptInput").value))}; messages ${JSON.stringify(await p.eval(() => window.__toasts.splice(0)))}`);
    await p.send("Log.enable"); await p.eval(() => document.getElementById("liveVoiceBtn").click()); await sleep(1500); const s1 = await p.eval(() => document.getElementById("liveVoiceStatus").textContent); await sleep(10000);
    console.log(`live voice with a server running on port 3000: connections that reached it ${seen.sockets}; panel says "${s1}", 10 s later "${await p.eval(() => document.getElementById("liveVoiceStatus").textContent)}"; messages ${JSON.stringify(await p.eval(() => window.__toasts.splice(0)))}`);
    console.log("requests the server saw:", JSON.stringify(seen.paths));
    p.close();
  } catch (e) { console.log("FAILED", e.stack.slice(0, 400)); } finally { await s.close(); srv.closeAllConnections(); srv.close(); }
}
main().catch((e) => { console.error(e); process.exit(1); });
