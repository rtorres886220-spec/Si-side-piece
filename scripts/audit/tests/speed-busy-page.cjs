// A page that never stops changing, memory after heavy use, and the cost of the 10-second change watcher.
const { launch, sleep, ask, median } = require("../lib/rig.cjs");
async function main() {
  const rig = await launch();
  const panel = await rig.openPanel();
  const site = await rig.openSite("shop", "/ticker?rate=50");
  const cdp = await rig.ctx.newCDPSession(site); await cdp.send("Performance.enable");
  const m = async () => Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map((x) => [x.name, x.value]));
  const busy = async (sec) => { const a = await m(), t0 = await site.evaluate(() => window.ticks); await sleep(sec * 1000); const b = await m(); return { pct: ((b.TaskDuration - a.TaskDuration) / sec * 100).toFixed(1), script: ((b.ScriptDuration - a.ScriptDuration) / sec * 100).toFixed(1), ticks: Math.round((await site.evaluate(() => window.ticks) - t0) / sec) }; };
  const q = await busy(4);
  const r1 = await ask(panel, "what is moving?");
  const w = await busy(4);
  await sleep(8000);
  const e = await busy(4);
  console.log(`page changing 50 cells, 60 times a second. Processor use: before Sidekick ${q.pct}%, in the 10 s after a question ${w.pct}%, later ${e.pct}%. Page updates a second: ${q.ticks}, ${w.ticks}, ${e.ticks}. Answer took ${r1.ms} ms`);
  await site.close();

  // Memory after many questions on one page
  const pg = await rig.openSite("shop", "/big?n=5000");
  const c2 = await rig.ctx.newCDPSession(pg); await c2.send("Performance.enable"); await c2.send("HeapProfiler.enable");
  const c3 = await rig.ctx.newCDPSession(panel); await c3.send("Performance.enable"); await c3.send("HeapProfiler.enable");
  const heap = async (c) => { await c.send("HeapProfiler.collectGarbage"); return Object.fromEntries((await c.send("Performance.getMetrics")).metrics.map((x) => [x.name, x.value])); };
  const sw = () => rig.sw.evaluate(() => Math.round((performance.memory?.usedJSHeapSize || 0) / 1048576));
  const a1 = await heap(c2), p1 = await heap(c3), s1 = await sw();
  const times = [];
  for (let i = 0; i < 60; i++) { await rig.sw.evaluate(() => { geminiClient.pacer.startTimestamps = []; geminiClient.pacer.lastStart = 0; }); times.push((await ask(panel, `question number ${i}`)).ms); }
  const a2 = await heap(c2), p2 = await heap(c3), s2 = await sw();
  const mb = (x) => (x.JSHeapUsedSize / 1048576).toFixed(1);
  console.log(`\n60 questions on a 5,000-element page: first five ${median(times.slice(0, 5))} ms, last five ${median(times.slice(-5))} ms`);
  console.log(`   memory: page ${mb(a1)} -> ${mb(a2)} MB, panel ${mb(p1)} -> ${mb(p2)} MB, worker ${s1} -> ${s2} MB; panel nodes ${p1.Nodes} -> ${p2.Nodes}, listeners ${p1.JSEventListeners} -> ${p2.JSEventListeners}`);
  const last = rig.model.calls.at(-1), first = rig.model.calls.find((c) => /question number 0/.test(c.prompt));
  console.log(`   size of what is sent: question 1 ${Math.round(first.bytes / 1024)} KB, question 60 ${Math.round(last.bytes / 1024)} KB (${last.turns} turns)`);
  console.log(`   messages kept: ${await rig.sw.evaluate(() => chrome.storage.local.get("sidekickConversations").then((r) => r.sidekickConversations.at(-1).messages.length))} of 120`);
  await rig.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
