// Side panel speed: opening, long history, each new message, worker start-up. (Long answers: speed-long-answers.)
const { launch, median, sleep } = require("../lib/rig.cjs");
const convs = (n, m, chars) => Array.from({ length: n }, (_, c) => ({ id: `c${c}`, title: `Chat ${c}`, createdAt: 1, updatedAt: c, messages: Array.from({ length: m }, (_, i) => ({ role: i % 2 ? "assistant" : "user", text: `Message ${i} ` + "lorem ipsum dolor sit amet ".repeat(chars / 27), ts: i, msgId: `m${c}_${i}` })) }));
async function open(rig, chats) {
  const p = await rig.ctx.newPage();
  const t = Date.now();
  await p.goto(`chrome-extension://${rig.id}/sidepanel.html`, { waitUntil: "load" });
  const loaded = Date.now() - t;
  await p.waitForFunction((n) => document.getElementById("promptInput") && (!n || document.querySelectorAll(".message-row").length > 0), chats);
  const ready = Date.now() - t;
  const m = await p.evaluate(() => ({ nodes: document.querySelectorAll("*").length, rows: document.querySelectorAll(".message-row").length, heap: Math.round(performance.memory.usedJSHeapSize / 1048576) }));
  return { p, loaded, ready, ...m };
}
async function main() {
  const rig = await launch();
  for (const [label, data] of [["empty history", null], ["30 chats of 80 messages (2,000 characters each)", convs(30, 80, 2000)]]) {
    if (data) await rig.sw.evaluate((d) => chrome.storage.local.set({ sidekickConversations: d, sidekickActiveConversationId: "c29" }), data);
    const runs = [];
    for (let i = 0; i < 5; i++) { const o = await open(rig, data ? data.length : 0); runs.push(o); if (i < 4) await o.p.close(); }
    const o = runs.at(-1);
    console.log(`open panel, ${label}: page loaded ${median(runs.map((r) => r.loaded))} ms, usable ${median(runs.map((r) => r.ready))} ms, ${o.rows} messages shown, ${o.nodes} nodes, ${o.heap} MB`);
    await rig.openSite("shop", "/");
    // Cost of adding one message: how long the panel is frozen, how much is written to disk
    const cost = await o.p.evaluate(async () => {
      const real = chrome.storage.local.set.bind(chrome.storage.local);
      const w = [];
      chrome.storage.local.set = (x, ...r) => { const t = performance.now(); w.push({ kb: Math.round(JSON.stringify(x).length / 1024) }); return real(x, ...r); };
      const i = document.getElementById("promptInput");
      const t = performance.now();
      i.value = "what does the rake cost?"; i.closest("form").requestSubmit();
      const sync = performance.now() - t;
      await new Promise((r) => setTimeout(r, 1500));
      return { sync: Math.round(sync), writes: w.length, kb: w.reduce((a, b) => a + b.kb, 0) };
    });
    console.log(`   one question + answer: panel frozen ${cost.sync} ms on Send, ${cost.writes} saves totalling ${cost.kb} KB`);
    await o.p.close();
  }
  // Worker start-up after Chrome put it to sleep
  rig.model.brain = rig.model.defaultBrain;
  const p = await rig.openPanel();
  const cdp = await rig.ctx.newCDPSession(p);
  await cdp.send("ServiceWorker.enable");
  const cold = [], warm = [];
  const ping = () => p.evaluate(async () => { const t = performance.now(); await chrome.runtime.sendMessage({ type: "IS_DEBUGGER_BUSY" }); return performance.now() - t; });
  for (let i = 0; i < 6; i++) { await cdp.send("ServiceWorker.stopAllWorkers"); await sleep(250); cold.push(await ping()); warm.push(await ping()); await sleep(100); }
  console.log(`worker asleep: first reply ${median(cold).toFixed(0)} ms; awake: ${median(warm).toFixed(1)} ms`);
  console.log("problems", JSON.stringify(rig.problems.slice(0, 4)));
  await rig.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
