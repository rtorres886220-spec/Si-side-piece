// Can the "type again" fallback erase parts of an ordinary page? Three everyday widgets.
const { launch, sleep, agentState } = require("../lib/rig.cjs");
const { script } = require("../lib/agent.cjs");
async function main() {
  const rig = await launch();
  const panel = await rig.openPanel();
  for (const [name, path, label, value, part] of [
    ["drop-down with a search box inside (React-Select style)", "/combo", "City picker", "Lis", "#pick"],
    ["box that turns into a tag as you type", "/chip", "Add person", "Dee", "#card"],
    ["phone box that formats as you type", "/mask", "Phone number", "4155550132", "body"]]) {
    await rig.sw.evaluate(() => { geminiClient.pacer.startTimestamps = []; });
    const site = await rig.openSite("shop", path);
    const before = await site.evaluate((p) => document.querySelector(p)?.innerText.replace(/\s+/g, " "), part);
    let els = [];
    rig.model.brain = script([({ el }) => ({ actionType: "TYPE", targetId: el(label), value }), { actionType: "FINISH", summary: "Done." }], { onTurn: (t) => { if (!els.length) els = t.els; } });
    await panel.evaluate((p) => chrome.runtime.sendMessage({ type: "START_AGENT_LOOP", prompt: p, history: [] }), `Type ${value} in ${label}`);
    const t0 = Date.now(); let st;
    while (Date.now() - t0 < 9000) { await sleep(60); st = await agentState(rig.sw); if (Date.now() - t0 > 400 && ["COMPLETED", "ERROR", "PAUSED_FOR_USER"].includes(st?.status)) break; }
    const after = await site.evaluate((p) => ({ text: document.querySelector(p)?.innerText.replace(/\s+/g, " "), html: document.querySelector(p)?.innerHTML.replace(/<script[\s\S]*?<\/script>/g, "").slice(0, 200), boxes: [...document.querySelectorAll("input")].map((i) => i.value) }), part);
    console.log(`\n${name}\n   given to the model: ${els.map((e) => e.line.slice(0, 80)).join(" || ")}\n   before: ${before}\n   after:  ${after.text}\n   html:   ${after.html}\n   boxes:  ${JSON.stringify(after.boxes)}\n   ${st?.status} ${(st?.pendingQuestion?.question || st?.error || "").slice(0, 220)}`);
    await panel.evaluate(() => chrome.runtime.sendMessage({ type: "STOP_AGENT_LOOP" })); await sleep(300);
    await site.close();
  }
  await rig.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
