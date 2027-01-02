// Runs panel commands one by one and reports everything the user would notice.
const { launch, sleep, replies, agentState, waitAgent } = require("./rig.cjs");
const { script } = require("./agent.cjs");

async function runCommands(name, list, opts = {}) {
  const brain = script([{ actionType: "FINISH", summary: "Done." }]);
  const rig = await launch({ brain: (i) => brain(i), ...opts });
  const panel = await rig.openPanel();
  const downloads = [];
  panel.on("download", (d) => downloads.push(d.suggestedFilename()));
  let site = null;
  for (const c of list) {
    if (c.page) { if (site) await site.close(); site = await rig.openSite("shop", c.page); }
    if (c.before) await c.before({ rig, panel, site });
    if (c.steps) brain.reset(c.steps); else brain.reset([{ actionType: "FINISH", summary: "Done." }]);
    const before = await replies(panel);
    const calls0 = rig.model.calls.length;
    downloads.length = 0;
    await panel.evaluate(() => { window.__toasts.length = 0; });
    const t0 = Date.now();
    await panel.evaluate((t) => { const i = document.getElementById("promptInput"); i.value = t; i.closest("form").requestSubmit(); }, c.cmd);
    // Done when nothing has changed for a second and nothing is running
    let last = "", stable = Date.now(), firstSign = 0;
    while (Date.now() - t0 < (c.timeout || 9000)) {
      await sleep(60);
      const snap = await panel.evaluate(() => JSON.stringify([document.querySelectorAll("#messagesList > *").length, document.getElementById("messagesList").innerText.length, window.__toasts.length, document.getElementById("panel")?.dataset.busy || document.querySelector("[data-busy]")?.dataset.busy]));
      if (snap !== last) { if (last && !firstSign) firstSign = Date.now() - t0; last = snap; stable = Date.now(); }
      const st = await agentState(rig.sw).catch(() => null);
      if (Date.now() - stable > 1000 && !/"true"\]$/.test(snap) && !["RUNNING", "PAUSED_429"].includes(st?.status)) break;
    }
    const after = await replies(panel);
    const st = await agentState(rig.sw).catch(() => null);
    const open = await panel.evaluate(() => [...document.querySelectorAll('[id$="Drawer"], [id$="Modal"]')].filter((e) => !e.classList.contains("hidden") && e.offsetParent !== null || (!e.classList.contains("hidden") && getComputedStyle(e).position === "fixed")).map((e) => e.id));
    const check = c.check ? await c.check({ rig, panel, site }) : "";
    console.log(JSON.stringify({
      cmd: c.cmd, page: c.page || "", secs: +((stable - t0) / 1000).toFixed(1), calls: rig.model.calls.slice(calls0).map((x) => x.kind).join(","),
      newReplies: after.slice(before.length).map((r) => r.slice(0, 220)), toasts: await panel.evaluate(() => window.__toasts.slice()), downloads: [...downloads],
      open, agent: st?.status && st.status !== "IDLE" ? `${st.status}${st.error ? ": " + st.error.slice(0, 120) : ""}` : "", check
    }));
    await panel.evaluate(() => document.querySelectorAll('[id$="Drawer"], [id$="Modal"]').forEach((e) => e.classList.add("hidden")));
  }
  console.log("PROBLEMS", name, JSON.stringify(rig.problems), JSON.stringify(await rig.swErrors()));
  await rig.close();
}
module.exports = { runCommands };
