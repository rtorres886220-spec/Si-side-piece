// Why does replaying a macro on the very page it was recorded on do nothing? Shows the message box and the match scores.
const { launch, sleep, agentState } = require("../lib/rig.cjs");
const { script } = require("../lib/agent.cjs");
async function main() {
  const rig = await launch({ viewport: { width: 420, height: 800 } });
  const panel = await rig.openPanel();
  const toasts = () => panel.evaluate(() => window.__toasts.splice(0).join(" / "));
  const lab = () => panel.evaluate(() => { document.getElementById("workflowsDrawer").classList.contains("hidden") && document.getElementById("workflowsBtn").click(); document.querySelector('[data-wf-tab="lab"]').click(); document.querySelectorAll("#workflowsDrawer details").forEach((d) => { d.open = true; }); });
  const wait = async (ms = 12000) => { const t0 = Date.now(); let st; while (Date.now() - t0 < ms) { await sleep(60); st = await agentState(rig.sw); if (["COMPLETED", "ERROR", "PAUSED_FOR_USER", "WAITING_APPROVAL"].includes(st?.status) && Date.now() - t0 > 500) break; } return st; };
  const reset = () => rig.sw.evaluate(() => { geminiClient.pacer.startTimestamps = []; });
  const record = async (path, steps, prompt) => {
    const site = await rig.openSite("shop", path); await reset();
    rig.model.brain = script([...steps, { actionType: "FINISH", summary: "Done." }]);
    await panel.evaluate((p) => chrome.runtime.sendMessage({ type: "START_AGENT_LOOP", prompt: p, history: [] }), prompt);
    const st = await wait(); await toasts(); await lab();
    await panel.evaluate((n) => { labMacroNameInput.value = n; labCompileMacroBtn.click(); }, prompt.slice(0, 12)); await sleep(500);
    console.log(`\n### ${path}: run ${st?.status}; ${await toasts()}`);
    return site;
  };
  const box = () => panel.evaluate(() => { const b = document.getElementById("labMacroPatchBox"); return b.classList.contains("hidden") ? "" : b.textContent.replace(/\s+/g, " "); });
  const scores = async (site) => rig.sw.evaluate(async () => {
    const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true }); const t = tab?.url?.startsWith("http") ? tab : (await chrome.tabs.query({})).find((x) => /^http/.test(x.url || ""));
    const m = (await chrome.storage.local.get("sidekickLabMacros")).sidekickLabMacros[0];
    const r = await chrome.tabs.sendMessage(t.id, { action: "CAPTURE_FINGERPRINTS", maxItems: 180 }, { frameId: 0 });
    return m.steps.map((s) => { const all = r.candidates.map((c) => ({ c, r: Lab.findBestFingerprintMatch([c], s.fingerprint, 0) })); all.sort((a, b) => b.r.score - a.r.score); return { action: s.action, url: s.url, fp: s.fingerprint, best: all[0]?.r.score, bestFp: all[0]?.c.fingerprint, need: Lab.DEFAULT_MATCH_CONFIDENCE }; });
  });
  const replay = async (label, btn, site, read) => {
    await reset(); const n = rig.model.calls.length, t = Date.now(); await lab(); await toasts();
    await panel.evaluate((b) => document.querySelector(b)?.click(), btn);
    let said = "", b = ""; while (Date.now() - t < 9000) { await sleep(80); said += " " + await toasts(); b = await box(); if (b || /finished|error|healed/i.test(said)) break; }
    console.log(`${label}: page now ${JSON.stringify(await site.evaluate(read))}, ${((Date.now() - t) / 1000).toFixed(1)} s, model calls ${rig.model.calls.length - n}\n   toast: ${said.trim().slice(0, 200)}\n   box: ${b.slice(0, 330)}`);
  };
  const type = (n, v) => ({ els }) => ({ actionType: "TYPE", targetId: els.filter((e) => e.kind === "INPUT")[n]?.id, value: v });
  const readForm = () => ({ name: fullname.value, plan: document.querySelector("[name=plan]:checked")?.value || "", country: country.value });
  let site = await record("/form", [type(0, "Ana Silva"), ({ el }) => ({ actionType: "CLICK", targetId: el("Pro", "RADIO") }), ({ els }) => ({ actionType: "SELECT", targetId: els.find((e) => e.kind === "SELECT")?.id, value: "Portugal" })], "Fill the form");
  await site.reload(); await sleep(300);
  for (const s of await scores(site)) console.log(`   step ${s.action}: best match ${s.best?.toFixed(2)} (needs ${s.need})\n      recorded ${JSON.stringify(s.fp).slice(0, 420)}\n      on page  ${JSON.stringify(s.bestFp).slice(0, 420)}`);
  await replay("replay, same page", ".run-m", site, readForm);
  await site.reload(); await replay("preview, same page", ".dry-m", site, readForm);
  await site.close();
  site = await record("/buttons", [({ els }) => ({ actionType: "CLICK", targetId: els.find((e) => /Next/i.test(e.text || e.label || e.raw || ""))?.id || els[0]?.id })], "Press a button");
  await site.reload(); await sleep(300);
  for (const s of await scores(site)) console.log(`   step ${s.action}: best match ${s.best?.toFixed(2)} (needs ${s.need})\n      recorded ${JSON.stringify(s.fp).slice(0, 420)}\n      on page  ${JSON.stringify(s.bestFp).slice(0, 420)}`);
  await replay("replay, buttons page", ".run-m", site, () => document.title);
  console.log("problems", JSON.stringify(rig.problems.slice(0, 5)), JSON.stringify(await rig.swErrors()));
  await rig.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
