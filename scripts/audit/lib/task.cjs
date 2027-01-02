// Runs click-agent tasks with a scripted model that always makes the right choice, so every failure is Sidekick's own.
const { launch, sleep, agentState } = require("./rig.cjs");
const { script } = require("./agent.cjs");

async function runTasks(tasks, opts = {}) {
  let brain = () => null;
  const rig = await launch({ brain: (i) => brain(i), ...opts });
  const panel = await rig.openPanel();
  for (const t of tasks) {
    const turns = [];
    brain = script(t.steps, { onTurn: (x) => turns.push(x) });
    const site = await rig.openSite(t.host || "shop", t.page);
    if (t.before) await t.before({ rig, site, panel });
    await site.bringToFront();
    const calls0 = rig.model.calls.length;
    const t0 = Date.now();
    await panel.evaluate((p) => chrome.runtime.sendMessage({ type: "START_AGENT_LOOP", prompt: p, history: [] }), t.prompt);
    let approvals = 0, st = null, questions = [];
    const limit = t.timeout || 40000;
    while (Date.now() - t0 < limit) {
      await sleep(60);
      st = await agentState(rig.sw).catch(() => null);
      if (!st) continue;
      if (st.status === "WAITING_APPROVAL" && st.pendingApproval) {
        approvals += 1;
        await panel.evaluate(() => chrome.runtime.sendMessage({ type: "APPROVE_CONSEQUENTIAL_ACTION" }));
        await sleep(150);
        continue;
      }
      if (st.status === "PAUSED_FOR_USER") {
        questions.push(st.pendingQuestion?.question || st.pauseReason || "?");
        if (st.pendingDialog && t.answerDialog) {
          await panel.evaluate((accept) => chrome.runtime.sendMessage({ type: "RESPOND_TO_DIALOG", accept }), t.answerDialog === "accept");
          await sleep(300);
          continue;
        }
        break;
      }
      if (["COMPLETED", "ERROR", "STOPPED"].includes(st.status)) break;
    }
    const took = Date.now() - t0;
    const calls = rig.model.calls.slice(calls0);
    const gaps = calls.slice(1).map((c, i) => c.t - (calls[i].end || calls[i].t));
    const result = t.check ? await Promise.race([t.check({ rig, site, panel, st, turns }), sleep(4000).then(() => "check timed out")]).catch((e) => `check failed: ${e.message.split("\n")[0]}`) : "";
    const needed = t.steps.length;
    console.log(`\n### ${t.name}`);
    console.log(`  result: ${result}`);
    console.log(`  status: ${st?.status}${st?.error ? " | " + st.error.slice(0, 200) : ""} | ${(took / 1000).toFixed(1)} s | model calls ${calls.length} (right answer needs ${needed}) | approvals ${approvals} | Sidekick's own time between calls: ${gaps.join(", ")} ms`);
    const fails = turns.map((x) => x.failure).filter(Boolean);
    if (fails.length) console.log(`  told the model: ${fails.map((f) => f.slice(0, 230)).join("\n                  ")}`);
    if (questions.length) console.log(`  asked the user: ${questions.map((q) => q.slice(0, 200)).join(" || ")}`);
    if (t.verbose) console.log(turns.map((x) => `    ${x.d.actionType} ${x.d.targetId || ""} ${x.d.value || ""}`).join("\n"));
    await panel.evaluate(() => chrome.runtime.sendMessage({ type: "STOP_AGENT_LOOP" }));
    await sleep(200);
    await Promise.race([site.close(), sleep(3000)]);
  }
  console.log("\nproblems", JSON.stringify(rig.problems.slice(0, 6)), JSON.stringify(await rig.swErrors()));
  await rig.close();
}
const finish = (summary = "Done.") => ({ actionType: "FINISH", summary });
module.exports = { runTasks, finish };
