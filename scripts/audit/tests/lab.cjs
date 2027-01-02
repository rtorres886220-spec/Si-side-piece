// Lab drawer: test batch, save and rewind a checkpoint, and /paginate over three pages.
const { launch, sleep } = require("../lib/rig.cjs");
async function main() {
  const rig = await launch({ viewport: { width: 420, height: 800 } });
  const panel = await rig.openPanel(); const site = await rig.openSite("shop", "/form");
  const toasts = () => panel.evaluate(() => window.__toasts.splice(0).join(" / "));
  const lab = () => panel.evaluate(() => { if (document.getElementById("workflowsDrawer").classList.contains("hidden")) document.getElementById("workflowsBtn").click(); document.querySelector('[data-wf-tab="lab"]').click(); });
  rig.model.brain = () => ({ text: JSON.stringify({ needsBrowser: false, answer: "The capital is Paris.", citations: [] }) });
  await lab(); await panel.evaluate(() => { labEvalNameInput.value = "capital"; labEvalPromptInput.value = "Capital of France?"; labEvalAssertInput.value = "Paris"; labEvalSaveBtn.click(); }); await sleep(500);
  await panel.evaluate(() => labEvalRunBtn.click()); let s = ""; for (let i = 0; i < 60 && !/Done|fail|error/i.test(s); i++) { await sleep(200); s = await panel.evaluate(() => document.getElementById("labEvalStatus").textContent); }
  console.log(`test batch: ${s}`);
  await site.fill("#fullname", "Before"); await lab(); await panel.evaluate(() => labSaveCheckpointBtn.click()); await sleep(600);
  await site.fill("#fullname", "After"); await panel.evaluate(() => document.querySelector(".rw-cp")?.click()); await sleep(1500);
  console.log(`checkpoint rewind: name box ${JSON.stringify(await site.evaluate(() => fullname.value))} (wanted "Before"), ${await toasts()}`);
  const table = await rig.openSite("shop", "/table"); const files = []; panel.on("download", (d) => files.push(d.suggestedFilename()));
  await panel.evaluate(() => { document.getElementById("workflowsDrawer").classList.add("hidden"); window.__toasts.length = 0; const i = document.getElementById("promptInput"); i.value = "/paginate 3"; i.closest("form").requestSubmit(); });
  const t = Date.now(); while (Date.now() - t < 15000 && !files.length) await sleep(100);
  console.log(`/paginate 3: ${files.length ? "file saved" : "NO FILE"} after ${((Date.now() - t) / 1000).toFixed(1)} s, messages ${await toasts()}, page now ${new URL(table.url()).search}`);
  console.log("problems", JSON.stringify(rig.problems), JSON.stringify(await rig.swErrors()));
  await rig.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
