// Dialogs left open on purpose (Playwright would otherwise close them), embedded frames, and both kinds of drag.
const { launch, sleep, agentState, replies } = require("../lib/rig.cjs");
const { script } = require("../lib/agent.cjs");
async function main() {
  const rig = await launch();
  const panel = await rig.openPanel();
  const go = async (prompt, steps) => { await rig.sw.evaluate(() => { geminiClient.pacer.startTimestamps = []; }); rig.model.brain = script(steps); await panel.evaluate((p) => chrome.runtime.sendMessage({ type: "START_AGENT_LOOP", prompt: p, history: [] }), prompt); };
  const wait = async (ms) => { const t0 = Date.now(); let st; while (Date.now() - t0 < ms) { await sleep(60); st = await agentState(rig.sw); if (Date.now() - t0 > 400 && ["COMPLETED", "ERROR", "PAUSED_FOR_USER", "WAITING_APPROVAL", "STOPPED"].includes(st?.status)) break; } return { st, ms: Date.now() - t0 }; };
  const stop = async () => { await panel.evaluate(() => chrome.runtime.sendMessage({ type: "STOP_AGENT_LOOP" })); await sleep(300); };
  const fin = { actionType: "FINISH", summary: "Done." };

  for (const [name, path, label] of [["alert", "/alert", "Show alert"], ["yes/no dialog", "/confirm", "Leave list"]]) {
    const site = await rig.openSite("shop", path);
    let dlg = null; site.on("dialog", (d) => { dlg = d; });
    await go(`Press ${label}`, [({ el }) => ({ actionType: "CLICK", targetId: el(label) }), fin]);
    const { st, ms } = await wait(20000);
    console.log(`${name}: after ${(ms / 1000).toFixed(1)} s status ${st?.status}; asks: ${st?.pendingQuestion?.question || st?.pauseReason || st?.pendingApproval?.reason || "-"}; dialog waiting ${Boolean(st?.pendingDialog)}; error ${st?.error || "-"}`);
    const box = await panel.evaluate(() => [...document.querySelectorAll("#panel button, button")].filter((b) => b.offsetParent && /accept|dismiss|cancel|ok|approve|reject/i.test(b.textContent)).map((b) => b.textContent.trim()));
    console.log(`   buttons offered: ${JSON.stringify(box)}`);
    const r = await panel.evaluate(() => chrome.runtime.sendMessage({ type: "RESPOND_TO_DIALOG", accept: true }));
    await sleep(1500);
    console.log(`   after accepting: ${JSON.stringify(r).slice(0, 160)}; page answer ${await Promise.race([site.evaluate(() => window.ans), sleep(1000).then(() => "page still blocked")])}; status ${(await agentState(rig.sw))?.status}`);
    await dlg?.dismiss().catch(() => {});
    await stop();
    await Promise.race([site.close(), sleep(2000)]);
  }

  for (const [name, path] of [["same site", "/framehost"], ["other site", `/framehost?cross=1&port=${rig.site.port}`]]) {
    const site = await rig.openSite("shop", path);
    const fr = site.frames().find((f) => /innerform/.test(f.url()));
    await go("Join the newsletter as Ana", [({ el }) => ({ actionType: "TYPE", targetId: el("Newsletter name") || el("", "INPUT"), value: "Ana" }), fin]);
    const { st } = await wait(9000);
    console.log(`typing in an embedded frame (${name}): box now holds "${await fr.evaluate(() => document.getElementById("w")?.value ?? "NOTHING: the box is gone")}", status ${st?.status}: ${(st?.pendingQuestion?.question || st?.pauseReason || st?.error || "").slice(0, 170)}`);
    await stop();
    await fr.evaluate(() => { const b = document.getElementById("w"); if (b) b.value = "Bo"; });
    await go("Press the Join list button", [({ el }) => ({ actionType: "CLICK", targetId: el("Join list") }), fin]);
    const r2 = await wait(9000);
    console.log(`   clicking in it: joined = ${await fr.evaluate(() => window.joined)}, status ${r2.st?.status}`);
    await stop();
    await site.close();
  }

  // Drag: the browser's own drag (boards, file lists) and plain mouse dragging (sliders, maps)
  const site = await rig.openSite("shop", "/drag");
  await go("Move the card to Done", [({ el }) => ({ actionType: "DRAG_AND_DROP", targetId: el("Card Fix login"), secondaryTargetId: el("Done column") }), fin]);
  let w = await wait(12000);
  console.log(`drag a card (browser drag and drop): moved = ${await site.evaluate(() => window.moved)}, status ${w.st?.status} "${w.st?.result || ""}"`);
  await stop();
  await site.evaluate(() => { a.draggable = false; window.moved = undefined; let down = false; a.addEventListener("mousedown", () => { down = true; }); addEventListener("mouseup", (e) => { const r = b.getBoundingClientRect(); if (down && e.clientY > r.top && e.clientY < r.bottom) window.moved = 1; down = false; }); });
  await go("Move the card to Done", [({ el }) => ({ actionType: "DRAG_AND_DROP", targetId: el("Card Fix login"), secondaryTargetId: el("Done column") }), fin]);
  w = await wait(12000);
  console.log(`drag with plain mouse events: moved = ${await site.evaluate(() => window.moved)}, status ${w.st?.status}`);
  await stop();
  // The same browser drag done by a human-like tool, to prove the page itself works
  await site.evaluate(() => { a.draggable = true; window.moved = undefined; });
  await site.dragAndDrop("#a", "#b");
  console.log(`control: the same drag done by Playwright: moved = ${await site.evaluate(() => window.moved)}`);
  console.log("problems", JSON.stringify(rig.problems.slice(0, 5)), JSON.stringify(await rig.swErrors()));
  await rig.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
