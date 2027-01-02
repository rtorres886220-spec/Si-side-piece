// The same five-click task with its tab in front, and with the user looking at another tab.
const { launch, sleep, agentState, median } = require("../lib/rig.cjs");
const { script } = require("../lib/agent.cjs");
async function main() {
  const rig = await launch();
  const panel = await rig.openPanel();
  const steps = () => [1, 2, 3, 4, 5].map((n) => ({ el }) => ({ actionType: "CLICK", targetId: el(`Step ${n}`) })).concat([{ actionType: "FINISH", summary: "All five pressed." }]);
  const site = await rig.openSite("shop", "/slowclicks");
  const other = await rig.openSite("other", "/two");
  const wait = async (ms) => { const t0 = Date.now(); let st; while (Date.now() - t0 < ms) { await sleep(40); st = await agentState(rig.sw).catch(() => null); if (["COMPLETED", "ERROR", "PAUSED_FOR_USER"].includes(st?.status)) break; } return st; };
  for (const mode of ["in front", "behind another tab"]) {
    await rig.sw.evaluate(() => { geminiClient.pacer.startTimestamps = []; });
    await site.bringToFront();
    rig.model.brain = script(steps());
    const n0 = rig.model.calls.length, t0 = Date.now();
    await panel.evaluate(() => chrome.runtime.sendMessage({ type: "START_AGENT_LOOP", prompt: "Press step 1, step 2, step 3, step 4 and step 5", history: [] }));
    await sleep(250);
    if (mode !== "in front") await other.bringToFront();
    const st = await wait(40000);
    const c = rig.model.calls.slice(n0);
    console.log(`tab ${mode}: ${st?.status} in ${((Date.now() - t0) / 1000).toFixed(1)} s, time per step ${median(c.slice(1).map((x, i) => x.t - c[i].end))} ms (all: ${c.slice(1).map((x, i) => x.t - c[i].end).join(", ")}), screenshots sent ${c.filter((x) => x.imageChars).length} of ${c.length}`);
    await panel.evaluate(() => chrome.runtime.sendMessage({ type: "STOP_AGENT_LOOP" })); await sleep(300);
    await site.reload();
  }
  await rig.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
