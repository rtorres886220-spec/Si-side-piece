// Nobody is using Sidekick. How often does its background worker wake up, and what does that cost?
// Chromium is started without attaching to the worker, because an attached debugger keeps it awake.
const { spawn, execFileSync } = require("child_process");
const fs = require("fs");
const path = require("path");
const { mk, sleep, ROOT, CHROME } = require("../lib/rig.cjs");
const { startSite } = require("../lib/site.cjs");
async function main() {
  const secs = Number(process.argv[2] || 250);
  const dir = mk("idle-");
  const ext = path.join(dir, "ext");
  execFileSync("unzip", ["-q", path.join(ROOT, "public/sidekick-extension.zip"), "-d", ext]);
  const site = await startSite();
  const port = 9300 + Math.floor(Math.random() * 500);
  const chrome = spawn(CHROME, ["--headless=new", "--no-sandbox", "--no-proxy-server", "--no-first-run", `--user-data-dir=${path.join(dir, "profile")}`, `--remote-debugging-port=${port}`, `--disable-extensions-except=${ext}`, `--load-extension=${ext}`, "--host-resolver-rules=MAP *.test 127.0.0.1", `http://shop.test:${site.port}/`], { stdio: "ignore" });
  await sleep(4000);
  const cpuOf = (pid) => { try { const s = fs.readFileSync(`/proc/${pid}/stat`, "utf8").split(") ")[1].split(" "); return (Number(s[11]) + Number(s[12])) * 10; } catch { return 0; } };
  const extProcs = () => fs.readdirSync("/proc").filter((p) => /^\d+$/.test(p)).filter((p) => { try { const c = fs.readFileSync(`/proc/${p}/cmdline`, "utf8"); return c.includes("--extension-process") && c.includes(dir); } catch { return false; } });
  let on = null, starts = 0, aliveMs = 0, last = Date.now();
  const log = [];
  const t0 = Date.now();
  let cpuDone = 0; const cpuLast = new Map();
  while (Date.now() - t0 < secs * 1000) {
    const list = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json()).catch(() => []);
    const alive = list.some((t) => t.type === "service_worker");
    const now = Date.now();
    if (on) aliveMs += now - last;
    last = now;
    if (alive !== on) { if (alive) starts++; log.push(`${alive ? "wakes" : "sleeps"} at ${((now - t0) / 1000).toFixed(0)}s`); on = alive; }
    const procs = extProcs();
    for (const p of procs) cpuLast.set(p, cpuOf(p));
    await sleep(500);
  }
  for (const v of cpuLast.values()) cpuDone += v;
  console.log(`watched ${secs} s with nothing happening: worker started ${starts} times, awake ${(aliveMs / (secs * 10)).toFixed(0)}% of the time, CPU used by the extension process ${cpuDone} ms`);
  console.log(log.join(", "));
  chrome.kill(); await sleep(800);
  site.server.closeAllConnections(); site.server.close();
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
main().catch((e) => { console.error(e); process.exit(1); });
