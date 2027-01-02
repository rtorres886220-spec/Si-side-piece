// Settings: can I switch to a model that thinks for 20 s before it says anything? And does a refused switch say why?
const { launch, sleep, ask, KEY, OUT } = require("../lib/rig.cjs");
const SLOW = /gemini-helium|gemini-4-hydrogen/;
const SAVED = "gemini_sidekick_escalation_model";
async function main() {
  const rig = await launch({ viewport: { width: 380, height: 760 } });
  // Like the real ones: quick when told to think little, slow when nothing is said (they then think at "high")
  rig.model.brain = (c) => ({ ...rig.model.defaultBrain(c), delayMs: SLOW.test(c.call.model) && !/^(MINIMAL|LOW)$/.test(c.call.thinking) && !c.call.url.includes("stream") ? 20000 : 50 });
  const panel = await rig.openPanel();
  await rig.openSite("shop", "/");
  const pick = async (model, key = KEY) => {
    const before = rig.model.calls.length, t = Date.now();
    await panel.evaluate(([m, k]) => {
      if (settingsDrawer.classList.contains("hidden")) settingsBtn.click();
      apiKeyInput.value = k; modelSelect.value = m; modelSelect.dispatchEvent(new Event("input", { bubbles: true })); saveSettingsBtn.click();
    }, [model, key]);
    await panel.waitForFunction(() => !/^(Verifying|Not saved yet)/.test(saveStatus.textContent) && !saveSettingsBtn.disabled, null, { timeout: 40000 });
    const status = await panel.evaluate(() => saveStatus.textContent);
    const saved = await rig.sw.evaluate((k) => chrome.storage.local.get(k).then((r) => r[k] || "(default)"), SAVED);
    console.log(`pick ${model}: ${((Date.now() - t) / 1000).toFixed(1)} s, panel says "${status}", saved model: ${saved}, answers asked of Gemini: ${rig.model.calls.length - before}`);
  };
  await pick("gemini-helium");
  let r = await ask(panel, "what does the rake cost?");
  console.log(`   next question went to ${rig.model.calls.at(-1)?.model}: ${r.text?.slice(0, 60)}`);
  await pick("gemini-4-hydrogen");
  r = await ask(panel, "what does the rake cost?");
  console.log(`   next question went to ${rig.model.calls.at(-1)?.model}: ${r.text?.slice(0, 60)}`);
  await pick("gemini-3.5-flash-lite");

  console.log("-- this key cannot use Helium");
  const gone = { status: 404, body: { error: { code: 404, message: "models/gemini-helium is not found", status: "NOT_FOUND" } } };
  rig.model.lookup = (url) => url.includes("gemini-helium") && gone;
  rig.model.brain = (c) => c.call.model === "gemini-helium" ? gone : rig.model.defaultBrain(c);
  await pick("gemini-helium");
  await panel.evaluate(() => saveStatus.scrollIntoView({ block: "end" })); await panel.screenshot({ path: OUT + "model-switch.png" });
  console.log("-- a key Google refuses");
  const bad = { status: 400, body: { error: { code: 400, message: "API key not valid. Please pass a valid API key.", status: "INVALID_ARGUMENT" } } };
  rig.model.lookup = () => bad; rig.model.brain = () => bad;
  await pick("gemini-4-hydrogen", KEY.replace(/0/g, "1"));
  console.log("   key kept:", await rig.sw.evaluate((k) => chrome.storage.local.get("gemini_sidekick_api_key").then((r) => r.gemini_sidekick_api_key === k), KEY));

  console.log("-- Verify free-tier models");
  rig.model.lookup = null;
  rig.model.brain = (c) => ({ ...rig.model.defaultBrain(c), delayMs: SLOW.test(c.call.model) && !/^(MINIMAL|LOW)$/.test(c.call.thinking) ? 20500 : 50 });
  const t = Date.now();
  await panel.evaluate(() => verifyModelsBtn.click()); await sleep(100);
  await panel.waitForFunction(() => !verifyModelsBtn.disabled, null, { timeout: 60000 });
  console.log(`${((Date.now() - t) / 1000).toFixed(1)} s:`, await panel.evaluate(() => verifyModelsResults.innerText.replace(/\s+/g, " ")));
  console.log("problems", JSON.stringify(rig.problems), JSON.stringify(await rig.swErrors()));
  await rig.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
