// The Express server, started the way `npm start` does, talking to a local stand-in for Google.
const http = require("http");
const net = require("net");
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const { sleep, median, ROOT } = require("../lib/rig.cjs");
const WebSocket = require(path.join(ROOT, "node_modules/ws"));

function google() { // answers the Interactions API: plain JSON or a stream of pieces
  const calls = []; const api = { calls, mode: "ok", pieces: 10, gap: 20 };
  const s = http.createServer((req, res) => {
    const b = []; req.on("data", (c) => b.push(c)); req.on("end", async () => {
      let body = {}; try { body = JSON.parse(Buffer.concat(b)); } catch {}
      const call = { t: Date.now(), url: req.url, aborted: false, body }; calls.push(call);
      res.on("close", () => { if (!res.writableEnded) call.aborted = true; });
      if (api.mode === "429") { res.writeHead(429, { "content-type": "application/json" }); return res.end(JSON.stringify({ error: { code: 429, message: "You exceeded your current quota. Please retry in 7.2s.", status: "RESOURCE_EXHAUSTED" } })); }
      if (api.mode === "hang") return;
      if (body.stream) {
        res.writeHead(200, { "content-type": "text/event-stream" });
        for (let i = 0; i < api.pieces && !res.destroyed; i++) { res.write(`event: content.delta\ndata: ${JSON.stringify({ event_type: "content.delta", index: 0, delta: { type: "text", text: `piece${i} ` } })}\n\n`); await sleep(api.gap); }
        if (!res.destroyed) res.end(`event: interaction.complete\ndata: ${JSON.stringify({ event_type: "interaction.complete", interaction: { id: "x", status: "completed" } })}\n\ndata: [DONE]\n\n`);
        return;
      }
      await sleep(api.gap);
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ id: "x", status: "completed", steps: [{ type: "model_output", content: [{ type: "text", text: "hello from google" }] }], outputs: [{ type: "text", text: "hello from google" }], output_text: "hello from google", candidates: [{ content: { parts: [{ text: "hello from google" }] }, finishReason: "STOP" }] }));
    });
  });
  return new Promise((r) => s.listen(0, "127.0.0.1", () => { api.port = s.address().port; api.server = s; r(api); }));
}
async function main() {
  const g = await google();
  const port = 4100 + Math.floor(Math.random() * 800);
  const t0 = Date.now();
  const env = { ...process.env, NODE_ENV: "production", SIDEKICK_PORT: String(port), GEMINI_API_KEY: ["AI", "zaTEST_server_key_00000000000000000000"].join(""), GOOGLE_GEMINI_BASE_URL: `http://127.0.0.1:${g.port}` };
  for (const k of ["HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy", "SIDEKICK_PROXY_SECRET"]) delete env[k];
  const srv = spawn("node", ["server.ts"], { cwd: ROOT, env }); let log = ""; srv.stdout.on("data", (d) => { log += d; }); srv.stderr.on("data", (d) => { log += d; });
  let died = null; srv.on("exit", (c, s) => { died = `${c} ${s}`; });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 200; i++) { if (await fetch(base + "/api/health").then((r) => r.ok).catch(() => false)) break; await sleep(50); }
  const rss = () => Math.round(Number(fs.readFileSync(`/proc/${srv.pid}/status`, "utf8").match(/VmRSS:\s+(\d+)/)[1]) / 1024);
  console.log(`starts in ${Date.now() - t0} ms, memory ${rss()} MB`);
  const health = () => fetch(base + "/api/health").then((r) => r.json());
  const post = (p, body, h = {}) => fetch(base + p, { method: "POST", headers: { "content-type": "application/json", ...h }, body: typeof body === "string" ? body : JSON.stringify(body) });

  // Streaming answer
  const stream = async (opts = {}) => { const t = Date.now(); const r = await post("/api/gemini/stream", { prompt: "hi", ...opts.body }, opts.headers); const d = new TextDecoder(); let out = "", first = 0; for await (const c of r.body) { if (!first) first = Date.now() - t; out += d.decode(c, { stream: true }); } return { status: r.status, deltas: (out.match(/event: delta/g) || []).length, done: /event: done/.test(out), first, ms: Date.now() - t, out }; };
  let s = await stream();
  console.log(`\nstreamed answer: Google sent ${g.pieces} pieces, the client received ${s.deltas}, done ${s.done}, first piece after ${s.first} ms${s.deltas ? "" : "\n   raw: " + s.out.slice(0, 300)}`);
  // Client leaves half way
  g.pieces = 200; g.gap = 50;
  const ac = new AbortController();
  const pr = fetch(base + "/api/gemini/stream", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ prompt: "long" }), signal: ac.signal }).then(async (r) => { for await (const _ of r.body); }).catch(() => {});
  await sleep(600); const during = (await health()).activeConcurrent; ac.abort(); await pr; await sleep(1500);
  console.log(`user closes the panel during an answer: slots in use ${during}, 1.5 s after leaving ${(await health()).activeConcurrent}; call to Google stopped: ${g.calls.at(-1).aborted}`);
  // More than five at once
  g.pieces = 20; g.gap = 50; await sleep(200);
  const many = await Promise.all(Array.from({ length: 8 }, () => stream()));
  console.log(`8 questions at once: statuses ${many.map((m) => m.status).join(", ")}; refusal text: ${many.find((m) => m.status === 429)?.out.slice(0, 160)}; slots after ${(await health()).activeConcurrent}`);
  g.pieces = 5; g.gap = 5;
  // Errors from Google
  g.mode = "429"; const tq = Date.now(); s = await stream(); console.log(`Google says "retry in 7 s": ${Date.now() - tq} ms, Google called ${g.calls.filter((c) => c.t >= tq).length} times, client gets ${s.out.replace(/\s+/g, " ").slice(0, 220)}`); g.mode = "ok";
  let r = await post("/api/gemini", { rawPayload: { contents: [{ role: "user", parts: [{ text: "hi" }] }] } }); console.log(`plain answer route: ${r.status} ${(await r.text()).slice(0, 160)}`);
  // Bad input
  r = await post("/api/gemini", "{bad json"); const bj = await r.text(); console.log(`\nbroken JSON: ${r.status} ${r.headers.get("content-type")} ${bj.replace(/\s+/g, " ").slice(0, 200)}`);
  r = await post("/api/gemini", JSON.stringify({ promptText: "x".repeat(11 * 1048576) })).catch((e) => ({ status: e.cause?.code || e.message, headers: new Headers(), text: async () => "" })); console.log(`11 MB request: ${r.status} ${(await r.text()).replace(/\s+/g, " ").slice(0, 160)}`);
  r = await fetch(base + "/api/nothing-here"); console.log(`unknown API address: ${r.status} ${r.headers.get("content-type")}`);
  r = await fetch(base + "/%E0%A4%A"); console.log(`malformed address: ${r.status} ${(await r.text()).replace(/\s+/g, " ").slice(0, 140)}`);
  // Who may use the server's key
  r = await post("/api/gemini/stream", { prompt: "hi" }, { origin: "https://evil.example" }); console.log(`another website asking: ${r.status}`); await r.text();
  r = await post("/api/gemini/stream", { prompt: "hi" }, { "x-forwarded-for": "203.0.113.9" }); console.log(`request passed on from the internet: ${r.status}`); await r.text();
  // Web sockets: rubbish frames, sudden drops, idle sockets
  await new Promise((ok) => { const c = net.connect(port, "127.0.0.1", () => { c.write(`GET /ws/live HTTP/1.1\r\nHost: localhost:${port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n`); setTimeout(() => { c.write(Buffer.from([0xff, 0xff, 0xff, 0xff, 0xff])); setTimeout(() => { c.destroy(); ok(); }, 200); }, 200); }); c.on("error", () => {}); });
  const socks = Array.from({ length: 12 }, () => { const w = new WebSocket(`ws://127.0.0.1:${port}/ws/live`); w.on("error", () => {}); return w; });
  await sleep(600); const idle = (await health()).activeConcurrent; socks.forEach((w) => w.terminate()); await sleep(600);
  console.log(`voice sockets: rubbish frame and 12 idle sockets -> slots used ${idle}, after they drop ${(await health()).activeConcurrent}; server ${died ? "DIED " + died : "still running"}`);
  // Files and speed
  for (const p of ["/", ...fs.readdirSync(path.join(ROOT, "dist/assets")).map((f) => "/assets/" + f), "/manual", "/sidekick-extension.zip"]) { const q = await fetch(base + p, { headers: { "accept-encoding": "gzip, br" } }); const b = Buffer.from(await q.arrayBuffer()); console.log(`   ${p}: ${q.status}, ${Math.round(b.length / 1024)} KB, compressed: ${q.headers.get("content-encoding") || "NO"}, browser may keep it: ${q.headers.get("cache-control")}`); }
  const m0 = rss(), th = Date.now(); for (let i = 0; i < 40; i++) await Promise.all(Array.from({ length: 50 }, () => fetch(base + "/api/health").then((x) => x.text()))); const el = Date.now() - th;
  console.log(`2,000 small requests: ${Math.round(2000 / (el / 1000))} a second, memory ${m0} -> ${rss()} MB`);
  await sleep(300);
  console.log(`server log lines: ${log.split("\n").filter(Boolean).length}; shows a key: ${/AIzaTEST/.test(log)}`);
  srv.kill(); g.server.closeAllConnections(); g.server.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
