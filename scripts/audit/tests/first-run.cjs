// First run with no key: what a new user sees and whether setup works. Then saved recipes and page watchers.
const { launch, sleep, ask, replies, KEY, OUT } = require("../lib/rig.cjs");
async function main() {
  const rig = await launch({ key: null, viewport: { width: 380, height: 760 } });
  const panel = await rig.openPanel();
  await rig.openSite("shop", "/");
  await sleep(500);
  await panel.screenshot({ path: OUT + "first-run.png" });
  console.log("first screen:", await panel.evaluate(() => document.body.innerText.replace(/\s+/g, " ").slice(0, 420)));
  let r = await ask(panel, "what is this page?", { timeout: 5000 });
  console.log("question with no key:", r.text?.slice(0, 260));
  const save = async (k) => { await panel.evaluate((v) => { const i = document.getElementById("onboardingKeyInput"); i.value = v; document.getElementById("onboardingSaveBtn").click(); }, k); await sleep(1500); return panel.evaluate(() => ({ toast: window.__toasts.splice(0).join(" / "), card: Boolean(document.getElementById("onboardingKeyInput")?.offsetParent) })); };
  console.log("paste nonsense:", JSON.stringify(await save("hello")));
  rig.model.lookup = rig.model.brain = () => ({ status: 400, body: { error: { code: 400, message: "API key not valid. Please pass a valid API key.", status: "INVALID_ARGUMENT" } } });
  console.log("paste a key Google refuses:", JSON.stringify(await save(["AI", "zaWRONGWRONGWRONGWRONGWRONGWRONGWRONG"].join(""))));
  rig.model.lookup = null;
  rig.model.brain = rig.model.defaultBrain;
  console.log("paste a good key:", JSON.stringify(await save(KEY)));
  r = await ask(panel, "what is this page?", { timeout: 6000 });
  console.log("question after setup:", r.text?.slice(0, 120));

  // Recipes with a variable
  const wf = (tab) => panel.evaluate((t) => { document.getElementById("workflowsDrawer").classList.contains("hidden") && document.getElementById("workflowsBtn").click(); document.querySelector(`[data-wf-tab="${t}"]`).click(); }, tab);
  await wf("recipes");
  await panel.evaluate(() => { recipeNameInput.value = "Price check"; recipePromptInput.value = "What does the {{target}} cost?"; saveRecipeBtn.click(); }); await sleep(400);
  const n0 = rig.model.calls.length;
  panel.on("dialog", (d) => d.accept("spade").catch(() => {}));
  await panel.evaluate(() => document.querySelector(".run-rec")?.click()); await sleep(1500);
  console.log("run a recipe with {{target}}:", rig.model.calls.slice(n0).map((c) => `${c.kind}: ${(c.prompt.split("\nUSER: ").pop() || "").slice(0, 90)}`), "| box:", await panel.evaluate(() => promptInput.value), "| toast:", await panel.evaluate(() => window.__toasts.splice(0).join(" / ")));

  // Watchers: a page with a clock on it, and a page drawn by script
  rig.site.state.watched = "sold out";
  const check = async (path, label) => {
    await wf("watchers");
    await panel.evaluate(([u, l]) => { watcherLabelInput.value = l; watcherUrlInput.value = u; watcherIntervalInput.value = "5"; saveWatcherBtn.click(); }, [rig.url("shop", path), label]);
    const settled = () => rig.sw.evaluate(async (l) => { for (let i = 0; i < 200; i++) { const w = (await chrome.storage.local.get("sidekickWatchers")).sidekickWatchers?.find((x) => x.label === l); if (w?.lastTriedAt && w.lastTriedAt > (globalThis.__seenAt || 0)) { globalThis.__seenAt = w.lastTriedAt; return; } await new Promise((r) => setTimeout(r, 100)); } }, label);
    await settled();
    const run = async () => { const t = Date.now(); await panel.evaluate((l) => { const row = [...document.querySelectorAll(".wf-item")].find((e) => e.textContent.includes(l)); row?.querySelector(".run-w")?.click(); }, label); await settled(); await sleep(400); return panel.evaluate((l) => [...document.querySelectorAll(".wf-item")].find((e) => e.textContent.includes(l))?.innerText.replace(/\s+/g, " ").slice(0, 170) + " | toast: " + window.__toasts.splice(0).join(" / "), label); };
    console.log(`watch ${label}: nothing changed on purpose -> ${await run()}`);
    rig.site.state.watched = "TICKETS AVAILABLE";
    console.log(`   after "sold out" became "TICKETS AVAILABLE" -> ${await run()}`);
    rig.site.state.watched = "sold out";
  };
  await check("/watched", "clock page"); await check("/jsonly", "script page");
  const notes = await rig.sw.evaluate(() => new Promise((r) => chrome.notifications.getAll((n) => r(Object.keys(n).length))));
  console.log("desktop notifications showing:", notes);
  console.log("problems", JSON.stringify(rig.problems.slice(0, 6)), JSON.stringify(await rig.swErrors()));
  await rig.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
