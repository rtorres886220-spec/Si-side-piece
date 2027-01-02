// Typing and clicking inside an embedded frame, then both kinds of dragging.
const { launch, sleep, agentState } = require("../lib/rig.cjs");
const { script, parseElements } = require("../lib/agent.cjs");
async function main() {
  const rig = await launch();
  const panel = await rig.openPanel();
  let sawEls = [];
  const go = async (prompt, steps) => { await rig.sw.evaluate(() => { geminiClient.pacer.startTimestamps = []; }); rig.model.brain = script(steps, { onTurn: (t) => { sawEls = t.els; } }); await panel.evaluate((p) => chrome.runtime.sendMessage({ type: "START_AGENT_LOOP", prompt: p, history: [] }), prompt); };
  const wait = async (ms) => { const t0 = Date.now(); let st; while (Date.now() - t0 < ms) { await sleep(60); st = await agentState(rig.sw); if (Date.now() - t0 > 400 && ["COMPLETED", "ERROR", "PAUSED_FOR_USER", "WAITING_APPROVAL", "STOPPED"].includes(st?.status)) break; } return st; };
  const stop = async () => { await panel.evaluate(() => chrome.runtime.sendMessage({ type: "STOP_AGENT_LOOP" })); await sleep(300); };
  const fin = { actionType: "FINISH", summary: "Done." };
  for (const [name, path] of [["same site", "/framehost"], ["other site", `/framehost?cross=1&port=${rig.site.port}`]]) {
    const site = await rig.openSite("shop", path);
    await sleep(500);
    const fr = () => site.frames().find((f) => /innerform/.test(f.url()));
    const read = () => fr().evaluate(() => ({ box: document.querySelector("input")?.value, joined: window.joined, focus: document.activeElement?.tagName })).catch((e) => e.message.split("\n")[0]);
    console.log(`\n${name}: frames ${site.frames().map((f) => new URL(f.url()).host + new URL(f.url()).pathname).join(" , ")}`);
    await go("Join the newsletter as Ana", [({ el, els }) => ({ actionType: "TYPE", targetId: el("Newsletter name") || els.find((e) => e.kind === "INPUT")?.id || "", value: "Ana" }), fin]);
    let st = await wait(9000);
    console.log(`   elements the model was given: ${sawEls.map((e) => e.line.slice(0, 110)).join(" || ")}`);
    console.log(`   TYPE Ana: ${JSON.stringify(await read())}, status ${st?.status}: ${(st?.pendingQuestion?.question || st?.pauseReason || st?.error || "").slice(0, 190)}`);
    await stop();
    await go("Press the Join list button", [({ el }) => ({ actionType: "CLICK", targetId: el("Join list") }), fin]);
    st = await wait(9000);
    console.log(`   CLICK Join list: ${JSON.stringify(await read())}, status ${st?.status}`);
    await stop();
    await site.close();
  }
  const site = await rig.openSite("shop", "/drag");
  const steps = [({ el }) => ({ actionType: "DRAG_AND_DROP", targetId: el("Card Fix login"), secondaryTargetId: el("Done column") }), fin];
  await go("Move the card to Done", steps);
  let st = await wait(12000);
  console.log(`\ndrag a card the browser way (Trello, GitHub boards, file lists): moved = ${await site.evaluate(() => window.moved)}, status ${st?.status}`);
  await stop();
  await site.reload();
  await site.evaluate(() => { a.draggable = false; let down = false; a.addEventListener("mousedown", () => { down = true; }); addEventListener("mouseup", (e) => { const r = b.getBoundingClientRect(); if (down && e.clientY > r.top && e.clientY < r.bottom) { window.moved = 1; document.getElementById("out").textContent = "Moved"; } down = false; }); });
  await go("Move the card to Done", steps);
  st = await wait(12000);
  console.log(`drag with plain mouse events (sliders, maps): moved = ${await site.evaluate(() => window.moved)}, status ${st?.status}`);
  await stop();
  await site.reload();
  await site.dragAndDrop("#a", "#b");
  console.log(`control, same browser drag done by Playwright: moved = ${await site.evaluate(() => window.moved)}`);
  await rig.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
