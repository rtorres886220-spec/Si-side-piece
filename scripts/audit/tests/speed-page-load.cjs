// What Sidekick adds to every page you open, with and without the extension. Medians of several loads.
const { launch, median, sleep } = require("../lib/rig.cjs");
async function measure(ctx, url, runs, settle = 400) {
  const out = [];
  for (let i = 0; i < runs; i++) {
    const p = await ctx.newPage();
    const cdp = await ctx.newCDPSession(p);
    await cdp.send("Performance.enable");
    await p.goto(url, { waitUntil: "load" });
    await sleep(settle);
    const m = Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map((x) => [x.name, x.value]));
    out.push({ script: m.ScriptDuration * 1000, task: m.TaskDuration * 1000, heap: m.JSHeapUsedSize / 1048576 });
    await p.close();
  }
  return { script: median(out.map((o) => o.script)), task: median(out.map((o) => o.task)), heap: median(out.map((o) => o.heap)) };
}
async function main() {
  const pages = [["small page", "/"], ["page with 10,000 elements", "/big?n=10000"], ["page with 20 embedded frames", "/iframes?n=20"], ["page with 60 embedded frames", "/iframes?n=60"]];
  const off = await launch({ extension: false });
  const on = await launch({ extension: true });
  await measure(off.ctx, off.url("shop", "/"), 2); await measure(on.ctx, on.url("shop", "/"), 2);
  for (const [name, path] of pages) {
    const a = await measure(off.ctx, off.url("shop", path), 7);
    const b = await measure(on.ctx, on.url("shop", path), 7);
    console.log(`${name}: script time ${a.script.toFixed(1)} -> ${b.script.toFixed(1)} ms (+${(b.script - a.script).toFixed(1)}), total work ${a.task.toFixed(0)} -> ${b.task.toFixed(0)} ms (+${(b.task - a.task).toFixed(0)}), memory ${a.heap.toFixed(1)} -> ${b.heap.toFixed(1)} MB (+${(b.heap - a.heap).toFixed(1)})`);
  }
  await off.close(); await on.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
