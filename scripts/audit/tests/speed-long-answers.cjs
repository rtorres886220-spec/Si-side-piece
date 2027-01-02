// Long streamed answers, and what happens when saved chats reach Chrome's 10 MB limit.
const { launch, sleep, ask, savedChats } = require("../lib/rig.cjs");
async function main() {
  const rig = await launch();
  for (const size of [5000, 20000, 60000]) {
    await rig.sw.evaluate(() => chrome.storage.local.get(null).then((all) => chrome.storage.local.remove(Object.keys(all).filter((k) => /^sidekick(Chat|Conversations|Active)/.test(k)))));
    const pieces = Math.round(size / 20);
    rig.model.brain = () => ({ text: "word and ".repeat(size / 9), chunks: pieces, chunkDelayMs: 1 });
    const p = await rig.openPanel();
    const site = await rig.openSite("shop", "/");
    const cdp = await rig.ctx.newCDPSession(p);
    await cdp.send("Performance.enable");
    const m = async () => Object.fromEntries((await cdp.send("Performance.getMetrics")).metrics.map((x) => [x.name, x.value]));
    const a = await m(), t = Date.now();
    await p.evaluate(() => { const i = document.getElementById("promptInput"); i.value = "/verify long"; i.closest("form").requestSubmit(); });
    await p.waitForFunction(() => document.querySelector(".micro-action-btn"), null, { timeout: 30000 });
    const b = await m();
    console.log(`streamed answer, ${size} characters in ${pieces} pieces: ${((Date.now() - t) / 1000).toFixed(1)} s, panel busy ${Math.round((b.TaskDuration - a.TaskDuration) * 1000)} ms of it (layout ${Math.round((b.LayoutDuration - a.LayoutDuration) * 1000)} ms)`);
    await p.close(); await site.close();
  }
  // History near the storage limit
  rig.model.brain = rig.model.defaultBrain;
  const big = Array.from({ length: 30 }, (_, c) => ({ id: `c${c}`, title: `Chat ${c}`, createdAt: 1, updatedAt: c, messages: Array.from({ length: c === 29 ? 20 : 80 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", text: "x".repeat(4300), ts: i, msgId: `m${c}_${i}` })) }));
  const err = await rig.sw.evaluate((d) => chrome.storage.local.set({ sidekickConversations: d, sidekickActiveConversationId: "c29" }).then(() => "saved", (e) => e.message), big);
  const used = await rig.sw.evaluate(() => chrome.storage.local.getBytesInUse(null));
  console.log(`\n${(used / 1048576).toFixed(1)} MB of chats stored (${err})`);
  const p = await rig.openPanel();
  await rig.openSite("shop", "/");
  for (let i = 1; i <= 12; i++) { await rig.sw.evaluate(() => { geminiClient.pacer.startTimestamps = []; }); rig.model.brain = () => ({ text: JSON.stringify({ needsBrowser: false, answer: `NEW ANSWER ${i} ` + "y".repeat(30000), citations: [] }) }); await ask(p, `new question ${i}`); }
  await sleep(500);
  const toast = await p.evaluate(() => window.__toasts.slice());
  const kept = (await savedChats(rig.sw)).flatMap((c) => c.messages).filter((m) => /NEW ANSWER/.test(m.text)).length;
  console.log(`asked 12 more questions near the limit: ${kept} of 12 new answers were really saved, warnings shown: ${JSON.stringify(toast)}, storage ${(await rig.sw.evaluate(() => chrome.storage.local.getBytesInUse(null)) / 1048576).toFixed(1)} MB`);
  const save = await rig.sw.evaluate(() => chrome.storage.local.set({ gemini_sidekick_test: "x".repeat(600000) }).then(() => "ok", (e) => e.message));
  console.log(`saving anything else at that point: ${save}`);
  await rig.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
