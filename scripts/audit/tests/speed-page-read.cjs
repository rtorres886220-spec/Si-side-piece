// How long the page freezes while Sidekick reads it, and which function is to blame.
const { launch, median, sleep } = require("../lib/rig.cjs");
async function main() {
  const rig = await launch();
  const time = (tabId, msg) => rig.sw.evaluate(async ({ tabId, msg }) => {
    const t = performance.now();
    const r = await chrome.tabs.sendMessage(tabId, msg, { frameId: 0 });
    return { ms: performance.now() - t, bytes: JSON.stringify(r || {}).length };
  }, { tabId, msg });
  const active = () => rig.sw.evaluate(() => chrome.tabs.query({ active: true, currentWindow: true }).then((t) => t[0].id));
  for (const n of [1000, 5000, 10000, 25000, 50000]) {
    const pg = await rig.openSite("shop", `/big?n=${n}`);
    const real = await pg.evaluate(() => document.querySelectorAll("*").length);
    const id = await active();
    const res = {};
    for (const [k, msg] of [["question", { action: "extractContext" }], ["agent step", { action: "EXTRACT_STRIPPED_DOM" }], ["hidden-text scan", { action: "SCAN_TAINT_BLOCKS" }]]) {
      const ts = [];
      for (let i = 0; i < 3; i++) { await pg.evaluate(() => { document.body.appendChild(document.createElement("i")); }); await sleep(30); const r = await time(id, msg); ts.push(r.ms); res[k + " KB"] = Math.round(r.bytes / 1024); }
      res[k] = Math.round(median(ts));
    }
    console.log(`${real} elements: read for a question ${res["question"]} ms (${res["question KB"]} KB), read for an agent step ${res["agent step"]} ms (${res["agent step KB"]} KB), hidden-text scan ${res["hidden-text scan"]} ms`);
    if (n === 25000) {
      const cdp = await rig.ctx.newCDPSession(pg);
      await cdp.send("Profiler.enable");
      for (const [k, msg] of [["question", { action: "extractContext" }], ["agent step", { action: "EXTRACT_STRIPPED_DOM" }]]) {
        await pg.evaluate(() => { document.body.appendChild(document.createElement("i")); });
        await cdp.send("Profiler.start");
        await time(id, msg);
        const { profile } = await cdp.send("Profiler.stop");
        const nodes = new Map(profile.nodes.map((x) => [x.id, x]));
        const self = new Map();
        profile.samples.forEach((s, i) => self.set(s, (self.get(s) || 0) + (profile.timeDeltas[i] || 0) / 1000));
        const total = (x) => (self.get(x.id) || 0) + (x.children || []).reduce((a, c) => a + total(nodes.get(c)), 0);
        const byName = new Map();
        const walk = (x, stack) => { const nm = x.callFrame.functionName || "(anonymous)"; if (!stack.includes(nm)) byName.set(nm, (byName.get(nm) || 0) + total(x)); (x.children || []).forEach((c) => walk(nodes.get(c), [...stack, nm])); };
        walk(profile.nodes[0], []);
        const top = [...byName.entries()].filter(([nm]) => !/^\(|messageHandler/.test(nm)).sort((a, b) => b[1] - a[1]).slice(0, 9).map(([nm, v]) => `${nm} ${v.toFixed(0)}`);
        console.log(`   where the time goes (${k}, ms incl. callees): ${top.join(", ")}`);
      }
    }
    await pg.close();
  }
  await rig.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
