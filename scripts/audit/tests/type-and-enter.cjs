// Does "type and press Enter" submit a normal search form? Which key events does the page get?
const { launch, sleep, agentState } = require("../lib/rig.cjs");
const { script } = require("../lib/agent.cjs");
async function main() {
  const fin = { actionType: "FINISH", summary: "Done." };
  let brain = () => null;
  const rig = await launch({ brain: (i) => brain(i) });
  const panel = await rig.openPanel();
  const run = async (label, steps, prep) => {
    brain = script(steps);
    const site = await rig.openSite("shop", "/search");
    await site.evaluate(() => { window.ev = []; for (const t of ["keydown", "keypress", "keyup", "submit", "beforeinput"]) addEventListener(t, (e) => { window.ev.push(t + (e.key ? ":" + e.key : "")); sessionStorage.ev = window.ev.join(" "); }, true); });
    if (prep) await prep(site);
    await panel.evaluate((p) => chrome.runtime.sendMessage({ type: "START_AGENT_LOOP", prompt: p, history: [] }), "Search the catalog for blue kettle");
    const t0 = Date.now(); let st;
    while (Date.now() - t0 < 12000) { await sleep(60); st = await agentState(rig.sw); if (["COMPLETED", "ERROR", "PAUSED_FOR_USER"].includes(st?.status) && st.startTime >= t0 - 100) break; }
    await sleep(1500);
    console.log(`${label}: ${st?.status}, page ${site.url().replace(/http:\/\/[^/]+/, "")}, events: ${await site.evaluate(() => sessionStorage.ev)}`);
    await site.close();
  };
  const clear = (s) => s.evaluate(() => { document.getElementById("q").value = ""; });
  await run("TYPE with pressEnter, empty box", [({ el }) => ({ actionType: "TYPE", targetId: el("Search", "INPUT"), value: "blue kettle", pressEnter: true }), fin], clear);
  await run("TYPE, then KEY_PRESS Enter", [({ el }) => ({ actionType: "TYPE", targetId: el("Search", "INPUT"), value: "blue kettle" }), { actionType: "KEY_PRESS", value: "Enter" }, fin], clear);
  // The same thing by a real keyboard, for comparison
  const site = await rig.openSite("shop", "/search");
  await site.fill("#q", "blue kettle"); await site.press("#q", "Enter"); await sleep(500);
  console.log("real keyboard:", site.url().replace(/http:\/\/[^/]+/, ""));
  await rig.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
