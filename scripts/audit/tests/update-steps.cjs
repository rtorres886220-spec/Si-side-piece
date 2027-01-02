// The update steps: replace the files, press reload on chrome://extensions. Do tabs that were already open still work?
const { launch, ask, sleep } = require("../lib/rig.cjs");
async function main() {
  const rig = await launch(); let panel = await rig.openPanel();
  let n, r;
  const a = await rig.openSite("shop", "/price"), b = await rig.openSite("shop", "/slowclicks"); await sleep(300);
  await panel.close();
  const ext = await rig.ctx.newPage(); await ext.goto("chrome://extensions/"); await sleep(600);
  await ext.evaluate(() => new Promise((ok) => chrome.developerPrivate.updateProfileConfiguration({ inDeveloperMode: true }, ok))); await sleep(400);
  const back = rig.ctx.waitForEvent("serviceworker", { timeout: 12000 }).catch(() => null);
  const how = await ext.evaluate((id) => new Promise((ok) => chrome.developerPrivate.reload(id, { failQuietly: true }, () => ok(chrome.runtime.lastError?.message || "reloaded"))), rig.id).catch((e) => "could not: " + e.message.slice(0, 100));
  await back; await sleep(1200); const info = await ext.evaluate((id) => new Promise((ok) => chrome.developerPrivate.getExtensionInfo(id, (i) => ok(`${i.state}, errors ${i.manifestErrors?.length || 0}/${i.runtimeErrors?.length || 0}`))), rig.id).catch((e) => e.message.slice(0, 100)); await ext.close();
  console.log(`reload button on chrome://extensions: ${how}; extension is ${info}`);
  rig.sw = rig.ctx.serviceWorkers().filter((w) => w.url().includes(rig.id)).at(-1); console.log("settings kept after the reload:", await rig.sw.evaluate(() => chrome.storage.local.get("gemini_sidekick_api_key").then((q) => Boolean(q.gemini_sidekick_api_key))));
  await rig.sw.evaluate(() => { self.__errs = []; }); panel = await rig.openPanel();
  await a.bringToFront(); await sleep(400); n = rig.model.calls.length; r = await ask(panel, "what does it cost?", { timeout: 12000 });
  console.log(`question about a tab that was open before: price reaches Gemini ${/310/.test(rig.model.calls[n]?.prompt || "")}, ${r.ms} ms`);
  const { script } = require("../lib/agent.cjs"); rig.model.brain = (() => { const s = script([({ el }) => ({ actionType: "CLICK", targetId: el("Step 1") }), { actionType: "FINISH", summary: "Pressed." }]); return (i) => (i.kind === "answer" ? { text: JSON.stringify({ needsBrowser: true, answer: "" }) } : s(i)); })();
  await b.bringToFront(); await sleep(300); await rig.sw.evaluate(() => { geminiClient.pacer.startTimestamps = []; }); r = await ask(panel, "press step 1", { timeout: 15000 });
  console.log(`task on another tab that was open before: pressed ${JSON.stringify(await b.evaluate(() => window.hits || []))}, reply ${JSON.stringify((r.text || "nothing").slice(0, 120))}`);
  console.log("problems", JSON.stringify(rig.problems.slice(0, 5)), JSON.stringify(await rig.swErrors()));
  await rig.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
