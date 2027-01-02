// Approve, deny, answer a question, skip, resume: all through the real buttons in the panel.
const { launch, sleep, agentState, replies, OUT } = require("../lib/rig.cjs");
const { script } = require("../lib/agent.cjs");
async function main() {
  const rig = await launch({ viewport: { width: 380, height: 760 } });
  const panel = await rig.openPanel();
  const say = async (t) => { await rig.sw.evaluate(() => { geminiClient.pacer.startTimestamps = []; }); await panel.evaluate((x) => { const i = document.getElementById("promptInput"); i.value = x; i.closest("form").requestSubmit(); }, t); };
  const wait = async (list, ms = 9000) => { const t0 = Date.now(); let st; while (Date.now() - t0 < ms) { await sleep(60); st = await agentState(rig.sw); if (Date.now() - t0 > 500 && list.includes(st?.status)) break; } return st; };
  const vis = (id) => panel.evaluate((i) => Boolean(document.getElementById(i)?.offsetParent), id);
  const press = async (id) => { await panel.evaluate((i) => document.getElementById(i).click(), id); await sleep(150); };
  const route = (brain) => (i) => (i.kind === "answer" ? { text: JSON.stringify({ needsBrowser: true, answer: "" }) } : brain(i));
  const stop = async () => { await panel.evaluate(() => chrome.runtime.sendMessage({ type: "STOP_AGENT_LOOP" })); await sleep(300); };
  const fin = { actionType: "FINISH", summary: "Done." };
  let prompts = [];

  let site = await rig.openSite("shop", "/checkout");
  rig.model.brain = route(script([({ el }) => ({ actionType: "CLICK", targetId: el("Place order") }), fin], { onTurn: (t) => prompts.push(t) }));
  await say("place the order"); let st = await wait(["WAITING_APPROVAL", "COMPLETED", "ERROR", "PAUSED_FOR_USER"]);
  console.log(`approve: status ${st?.status}, Approve button visible ${await vis("approveActionBtn")}, text: ${(await panel.evaluate(() => document.getElementById("safetyModal").innerText.replace(/\s+/g, " "))).slice(0, 230)}`);
  await panel.screenshot({ path: OUT + "approve.png" });
  await press("approveActionBtn"); st = await wait(["COMPLETED", "ERROR", "PAUSED_FOR_USER"]);
  console.log(`   after Approve: ${st?.status}, order placed ${await site.evaluate(() => window.paid)}`);
  await stop(); await site.reload(); prompts = [];
  rig.model.brain = route(script([({ el }) => ({ actionType: "CLICK", targetId: el("Place order") }), fin], { onTurn: (t) => prompts.push(t) }));
  await say("place the order"); await wait(["WAITING_APPROVAL"]); await press("denyActionBtn"); st = await wait(["COMPLETED", "ERROR", "PAUSED_FOR_USER", "STOPPED", "WAITING_APPROVAL"], 5000);
  console.log(`deny: ${st?.status}, order placed ${await site.evaluate(() => window.paid)}, last message: ${(await replies(panel)).at(-1)?.slice(0, 160)}`);
  await stop(); await site.close();

  // The model asks the user something; the user answers in the normal box
  site = await rig.openSite("shop", "/form"); prompts = [];
  rig.model.brain = route(script([{ actionType: "ASK_USER", value: "Which city should I use?", summary: "Which city should I use?" }, ({ els }) => ({ actionType: "TYPE", targetId: els.filter((e) => e.kind === "INPUT")[1]?.id, value: "Porto" }), fin], { onTurn: (t) => prompts.push(t) }));
  await say("fill in my city"); st = await wait(["PAUSED_FOR_USER", "COMPLETED", "ERROR"]);
  console.log(`\nmodel asks a question: ${st?.status}; shown: ${(await panel.evaluate(() => document.body.innerText.match(/Which city[^\n]*/)?.[0])) || "NOT SHOWN"}; Resume visible ${await vis("resumePausedBtn")}, Skip visible ${await vis("skipPausedStepBtn")}`);
  await panel.screenshot({ path: OUT + "asks.png" });
  await say("Use Porto"); await sleep(600); st = await wait(["PAUSED_FOR_USER", "COMPLETED", "ERROR", "STOPPED"]);
  console.log(`   user types "Use Porto": ${st?.status}; the model is told the answer: ${prompts.slice(1).some((p) => /Use Porto/.test(p.prompt))}; city box: ${await site.evaluate(() => document.getElementById("city").value)}`);
  await stop();
  // Pause, then Resume and Skip
  for (const b of ["resumePausedBtn", "skipPausedStepBtn"]) {
    await site.reload(); prompts = [];
    rig.model.brain = route(script([{ actionType: "ASK_USER", value: "Ready?", summary: "Ready?" }, fin], { onTurn: (t) => prompts.push(t) }));
    await say("fill in my city"); await wait(["PAUSED_FOR_USER"]); const v = await vis(b); if (v) await press(b); await sleep(300); st = await wait(["PAUSED_FOR_USER", "COMPLETED", "ERROR", "STOPPED"]);
    console.log(`${b}: visible ${v}, afterwards ${st?.status} ${(st?.pendingQuestion?.question || st?.error || "").slice(0, 120)}, model calls ${prompts.length}`);
    await stop();
  }
  await site.close();

  // The run ends: what does the user read?
  site = await rig.openSite("shop", "/slowclicks");
  rig.model.brain = route(script([({ el }) => ({ actionType: "CLICK", targetId: el("Step 1") }), { actionType: "FINISH", summary: "I pressed step 1." }]));
  await say("press step 1"); st = await wait(["COMPLETED", "ERROR", "PAUSED_FOR_USER"]); await sleep(300);
  console.log(`\nfinished run reads: ${(await replies(panel)).at(-1)?.slice(0, 200)}`);
  // Chrome's own "Cancel" on the yellow debugging bar
  rig.model.brain = route((i) => { const r = script([({ el }) => ({ actionType: "CLICK", targetId: el("Step 2") })])(i); return r ? { ...r, delayMs: 1500 } : r; });
  await say("press step 2"); await sleep(1000);
  await rig.sw.evaluate(() => chrome.debugger.detach({ tabId: activeDebuggerTabId }).catch((e) => e.message)); st = await wait(["COMPLETED", "ERROR", "PAUSED_FOR_USER", "STOPPED"], 7000);
  console.log(`debugger taken away mid-run: ${st?.status} ${(st?.error || st?.pauseReason || "").slice(0, 140)}`);
  await stop();
  console.log("problems", JSON.stringify(rig.problems.slice(0, 5)), JSON.stringify(await rig.swErrors()));
  await rig.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
