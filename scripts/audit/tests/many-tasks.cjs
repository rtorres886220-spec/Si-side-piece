// Repeats short tasks in one browser session and looks for runs that never end.
const { launch, sleep, agentState } = require("../lib/rig.cjs");
const { script } = require("../lib/agent.cjs");
async function main() {
  let brain = () => null;
  const rig = await launch({ brain: (i) => brain(i) });
  const panel = await rig.openPanel();
  const fin = { actionType: "FINISH", summary: "Done." };
  const kinds = [
    ["/form", "Fill the name", [({ els }) => ({ actionType: "TYPE", targetId: els[0].id, value: "Ana" }), fin]],
    ["/search", "Search the catalog for blue kettle", [({ el }) => ({ actionType: "TYPE", targetId: el("Search", "INPUT"), value: "blue kettle", pressEnter: true }), fin]],
    ["/modal", "Accept the cookies", [({ el }) => ({ actionType: "CLICK", targetId: el("Accept cookies") }), fin]]
  ];
  let hung = 0;
  for (let i = 0; i < 14; i++) {
    const [page, prompt, steps] = kinds[i % kinds.length];
    brain = script(steps);
    const site = await rig.openSite("shop", page);
    const calls0 = rig.model.calls.length;
    const t0 = Date.now();
    await panel.evaluate((p) => chrome.runtime.sendMessage({ type: "START_AGENT_LOOP", prompt: p, history: [] }), prompt);
    let st;
    while (Date.now() - t0 < 6000) { await sleep(60); st = await agentState(rig.sw); if (["COMPLETED", "ERROR", "PAUSED_FOR_USER", "WAITING_APPROVAL"].includes(st?.status) && st.startTime >= t0 - 50) break; }
    const mem = await rig.sw.evaluate(() => ({ status: activeAgentEngine.state.status, nav: activeAgentEngine.isNavigating, step: activeAgentEngine.state.currentStep, inFlight: activeAgentEngine.actionInFlight, dbg: activeDebuggerTabId, tab: activeAgentEngine.tabId }));
    const isHung = !["COMPLETED", "WAITING_APPROVAL"].includes(mem.status);
    hung += isHung;
    console.log(`${i + 1}. ${page}: stored ${st?.status}, in memory ${mem.status}, ${((Date.now() - t0) / 1000).toFixed(1)} s, calls ${rig.model.calls.length - calls0}${isHung || st?.status !== mem.status ? " <<< " + JSON.stringify(mem) + " last log: " + st?.logs?.at(-1)?.text : ""}`);
    if (isHung) await panel.evaluate(() => chrome.runtime.sendMessage({ type: "STOP_AGENT_LOOP" }));
    await sleep(100);
    await Promise.race([site.close(), sleep(1500)]);
  }
  console.log("hung runs:", hung);
  console.log("problems", rig.problems, await rig.swErrors());
  await rig.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
