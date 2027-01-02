// What does the model see for embedded frames, and does scrolling a long static page count as "stuck"?
const { launch, sleep, agentState } = require("../lib/rig.cjs");
const { script } = require("../lib/agent.cjs");
async function main() {
  const turns = [];
  let brain = script([{ actionType: "FINISH", summary: "Done." }], { onTurn: (t) => turns.push(t) });
  const rig = await launch({ brain: (i) => brain(i) });
  const panel = await rig.openPanel();
  const run = async (prompt, limit = 20000) => {
    await panel.evaluate((p) => chrome.runtime.sendMessage({ type: "START_AGENT_LOOP", prompt: p, history: [] }), prompt);
    const t0 = Date.now(); let st;
    while (Date.now() - t0 < limit) { await sleep(100); st = await agentState(rig.sw); if (["COMPLETED", "ERROR", "PAUSED_FOR_USER", "WAITING_APPROVAL"].includes(st?.status)) break; }
    return { st, ms: Date.now() - t0 };
  };
  for (const [label, host, path] of [["same site", "shop", "/framehost"], ["other site", "shop", `/framehost?cross=1&port=${rig.site.port}`]]) {
    const pg = await rig.openSite(host, path);
    await sleep(500);
    await run("Join the newsletter list as Ana");
    const c = rig.model.calls.filter((x) => x.kind === "agent").at(-1);
    console.log(`\n## frame, ${label}\n` + (c.prompt.match(/type="INTERACTIVE_ELEMENTS">>>\n([\s\S]*?)\n<<<END_/) || [])[1]);
    await pg.close();
  }
  turns.length = 0;
  brain = script(Array.from({ length: 10 }, () => ({ actionType: "SCROLL", value: "down" })).concat([{ actionType: "FINISH", summary: "Read it." }]), { onTurn: (t) => turns.push(t) });
  const pg = await rig.openSite("shop", "/article");
  const { st, ms } = await run("Scroll through the article and tell me the last paragraph number", 30000);
  console.log(`\n## scroll a long static article: ${st.status} after ${turns.length} turns, ${(ms / 1000).toFixed(1)} s; page at ${await pg.evaluate(() => `${Math.round(scrollY)} of ${document.documentElement.scrollHeight - innerHeight}`)}`);
  console.log("  ", st.pendingQuestion?.question || st.pauseReason || st.resultSummary);
  await rig.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
