// Sidekick used through your own server (no key in the extension), then the same server with one word changed.
const fs = require("fs");
const http = require("http");
const path = require("path");
const { spawn } = require("child_process");
const { launch, ask, sleep, mk, ROOT } = require("../lib/rig.cjs");
async function google() {
  const calls = [];
  const s = http.createServer((req, res) => { const b = []; req.on("data", (c) => b.push(c)); req.on("end", async () => {
    let body = {}; try { body = JSON.parse(Buffer.concat(b)); } catch {}
    const call = { t: Date.now(), stream: Boolean(body.stream), aborted: false }; calls.push(call); res.on("close", () => { if (!res.writableEnded) call.aborted = true; });
    if (body.stream) { res.writeHead(200, { "content-type": "text/event-stream" }); for (let i = 0; i < 30 && !res.destroyed; i++) { res.write(`event: content.delta\ndata: ${JSON.stringify({ event_type: "content.delta", index: 0, delta: { type: "text", text: `word${i} ` } })}\n\n`); await sleep(40); } if (!res.destroyed) res.end("data: [DONE]\n\n"); return; }
    res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ id: "x", status: "completed", outputs: [{ type: "text", text: "Full answer." }], steps: [{ type: "model_output", content: [{ type: "text", text: "Full answer." }] }], output_text: "Full answer." }));
  }); });
  await new Promise((r) => s.listen(0, "127.0.0.1", r)); return { calls, port: s.address().port, server: s };
}
async function startServer(dir, gport) {
  const port = 6000 + Math.floor(Math.random() * 900);
  const env = { ...process.env, NODE_ENV: "production", SIDEKICK_PORT: String(port), GEMINI_API_KEY: ["AI", "zaTEST_server_key_00000000000000000000"].join(""), GOOGLE_GEMINI_BASE_URL: `http://127.0.0.1:${gport}` };
  for (const k of ["HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy"]) delete env[k];
  const p = spawn("node", ["--preserve-symlinks", "--preserve-symlinks-main", "server.ts"], { cwd: dir, env }); let err = ""; p.stderr.on("data", (d) => { err += d; });
  for (let i = 0; i < 160; i++) { if (await fetch(`http://127.0.0.1:${port}/api/health`).then((r) => r.ok).catch(() => false)) return { p, port }; await sleep(50); }
  throw new Error("server did not start: " + err.slice(0, 400));
}
async function main() {
  const g = await google();
  const src = fs.readFileSync(path.join(ROOT, "server.ts"), "utf8");
  const bad = "req.on('close', () => { closed = true; });";
  console.log(`"${bad}" appears ${src.split(bad).length - 1} times in server.ts`);
  const fixedDir = mk("srv-"); const LINKS = ["src", "node_modules", "dist", "public"]; for (const d of LINKS) fs.symlinkSync(path.join(ROOT, d), path.join(fixedDir, d)); for (const f of ["package.json", "README.md"]) fs.copyFileSync(path.join(ROOT, f), path.join(fixedDir, f));
  fs.writeFileSync(path.join(fixedDir, "server.ts"), src.replaceAll(bad, "res.on('close', () => { closed = true; });"));
  for (const [name, dir] of [["your server as it is", ROOT], ["the same server with req.on changed to res.on", fixedDir]]) {
    const { p, port } = await startServer(dir, g.port);
    const r = await fetch(`http://127.0.0.1:${port}/api/gemini/stream`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ prompt: "hi" }) }).then((x) => x.text());
    console.log(`\n${name}: pieces received ${(r.match(/event: delta/g) || []).length} of 30`);
    const ac = new AbortController(); const n = g.calls.length;
    fetch(`http://127.0.0.1:${port}/api/gemini/stream`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ prompt: "hi" }), signal: ac.signal }).then(async (x) => { for await (const _ of x.body); }).catch(() => {});
    await sleep(350); ac.abort(); await sleep(500);
    console.log(`   client leaves half way: call to Google stopped ${g.calls[n]?.aborted}, slots in use ${(await (await fetch(`http://127.0.0.1:${port}/api/health`)).json()).activeConcurrent}`);
    const rig = await launch({ key: null, storage: { gemini_sidekick_proxy_url: `http://localhost:${port}` } });
    const panel = await rig.openPanel(); await rig.openSite("shop", "/");
    for (const q of ["what does the spade cost?", "/verify the spade price", "/explain", "/summarize"]) { const a = await ask(panel, q, { timeout: 8000 }); await sleep(1400); const shown = await panel.evaluate(() => [...document.querySelectorAll(".message-row.assistant .message-content, .diagnostic-card")].at(-1)?.textContent.replace(/\s+/g, " ").trim()); console.log(`   in the panel, "${q}" -> ${JSON.stringify((shown || a.text || "NOTHING").slice(0, 150))} (${(a.ms / 1000).toFixed(1)} s)`); }
    await rig.close(); p.kill();
  }
  g.server.closeAllConnections(); g.server.close();
  for (const d of LINKS) fs.unlinkSync(path.join(fixedDir, d)); // the links only, never what they point to
  fs.rmSync(fixedDir, { recursive: true, force: true });
}
main().catch((e) => { console.error(e); process.exit(1); });
