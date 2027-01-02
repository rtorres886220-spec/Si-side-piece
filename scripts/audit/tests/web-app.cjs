// The web page the server shows: speed, errors, accessibility, phone width, and whether its download is the current build.
const fs = require("fs");
const path = require("path");
const { spawn, execFileSync } = require("child_process");
const { chromium } = require("playwright");
const { sleep, ROOT, TMP, CHROME, OUT, axeSource } = require("../lib/rig.cjs");
const AXE = axeSource();
async function main() {
  const port = 5000 + Math.floor(Math.random() * 800);
  const env = { ...process.env, NODE_ENV: "production", SIDEKICK_PORT: String(port) }; delete env.GEMINI_API_KEY;
  const srv = spawn("node", ["server.ts"], { cwd: ROOT, env, stdio: "ignore" });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 200; i++) { if (await fetch(base + "/api/health").then((r) => r.ok).catch(() => false)) break; await sleep(50); }
  const b = await chromium.launch({ headless: true, executablePath: CHROME, args: ["--no-sandbox", "--no-proxy-server"] });
  for (const [name, vp] of [["desktop", { width: 1280, height: 800 }], ["phone", { width: 390, height: 844 }]]) {
    const ctx = await b.newContext({ viewport: vp }); const p = await ctx.newPage(); const errs = [], reqs = [];
    p.on("pageerror", (e) => errs.push("error: " + e.message.slice(0, 160))); p.on("console", (m) => m.type() === "error" && errs.push("console: " + m.text().slice(0, 160)));
    p.on("requestfinished", (r) => reqs.push(r)); p.on("requestfailed", (r) => errs.push(`failed: ${r.url().slice(0, 100)}`));
    await p.addInitScript(() => { window.__lcp = 0; window.__cls = 0; new PerformanceObserver((l) => l.getEntries().forEach((e) => { window.__lcp = e.startTime; })).observe({ type: "largest-contentful-paint", buffered: true }); new PerformanceObserver((l) => l.getEntries().forEach((e) => { if (!e.hadRecentInput) window.__cls += e.value; })).observe({ type: "layout-shift", buffered: true }); });
    const cdp = await ctx.newCDPSession(p); await cdp.send("Performance.enable"); await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
    await cdp.send("Network.enable"); await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 150, downloadThroughput: 200000, uploadThroughput: 90000 });
    await p.goto(base + "/", { waitUntil: "load" }); await sleep(1500);
    const m = Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map((x) => [x.name, x.value]));
    const v = await p.evaluate(() => ({ lcp: Math.round(window.__lcp), cls: window.__cls.toFixed(3), load: Math.round(performance.getEntriesByType("navigation")[0].loadEventEnd), side: document.documentElement.scrollWidth - innerWidth, nodes: document.querySelectorAll("*").length }));
    let kb = 0; for (const r of reqs) kb += (await r.sizes().catch(() => ({ responseBodySize: 0 }))).responseBodySize / 1024;
    console.log(`\n${name} (slow phone network, 4x slower processor): main content after ${v.lcp} ms, loaded ${v.load} ms, downloads ${Math.round(kb)} KB, script time ${Math.round(m.ScriptDuration * 1000)} ms, layout jumps ${v.cls}, scrolls sideways by ${v.side} px, ${v.nodes} nodes`);
    console.log(`   errors: ${JSON.stringify([...new Set(errs)].slice(0, 6))}`);
    await p.screenshot({ path: `${OUT}web-${name}.png` });
    await cdp.send("Emulation.setCPUThrottlingRate", { rate: 1 }); await cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
    const ax = await p.evaluate(AXE + `; axe.run(document, { resultTypes: ["violations"] }).then((r) => r.violations.map((v) => v.impact + " " + v.id + " x" + v.nodes.length + " e.g. " + v.nodes[0].target.join(" ").slice(0, 60)))`);
    console.log(`   accessibility: ${ax.length ? ax.join("; ") : "no problems found"}`);
    if (name === "desktop") {
      errs.length = 0; // press every visible button once
      const n = await p.evaluate(() => document.querySelectorAll("button").length); let dead = [];
      for (let i = 0; i < n; i++) { const info = await p.evaluate((k) => { const x = document.querySelectorAll("button")[k]; if (!x || !x.offsetParent || x.disabled) return null; const h = document.body.innerHTML.length + location.href; x.click(); return { t: (x.textContent.trim() || x.title || x.getAttribute("aria-label") || "NO NAME").slice(0, 40), h }; }, i).catch(() => null); if (!info) continue; await sleep(120); await p.keyboard.press("Escape").catch(() => {}); }
      console.log(`   pressed every button (${n}); errors: ${JSON.stringify([...new Set(errs)].slice(0, 8))}`);
      const ta = await p.$("textarea"); if (ta) { await p.reload(); await sleep(700); await p.fill("textarea", "what does the page say?").catch(() => {}); await p.keyboard.press("Enter"); await sleep(1800); console.log("   question with no key on the server:", JSON.stringify((await p.evaluate(() => document.body.innerText.replace(/\s+/g, " "))).match(/.{0,60}(GEMINI_API_KEY|not configured|error|offline|unavailable|demo).{0,160}/i)?.[0] || "no clear message")); }
      await p.screenshot({ path: `${OUT}web-after.png` });
    }
    await ctx.close();
  }
  const list = (buf) => { const f = path.join(TMP, "served.zip"); fs.writeFileSync(f, buf); const o = execFileSync("unzip", ["-v", f]).toString(); fs.rmSync(f); return o.split("\n").map((l) => l.trim().split(/\s+/)).filter((c) => c.length === 8).map((c) => `${c[6]} ${c[7]}`).sort().join("\n"); };
  const served = Buffer.from(await (await fetch(base + "/sidekick-extension.zip")).arrayBuffer());
  console.log(`\ndownload of the extension: ${Math.round(served.length / 1024)} KB, same files as in the repo: ${list(served) === list(fs.readFileSync(path.join(ROOT, "public/sidekick-extension.zip"))) ? "yes" : "NO"}`);
  await b.close(); srv.kill();
}
main().catch((e) => { console.error(e); process.exit(1); });
