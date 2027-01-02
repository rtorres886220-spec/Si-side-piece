// Mic, live voice and read-aloud with a normal setup (a Gemini key, no server), then keyboard shortcuts and the address bar keyword.
const { launch, sleep, ask, replies } = require("../lib/rig.cjs");
async function main() {
  const rig = await launch({ viewport: { width: 380, height: 760 }, args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] });
  const panel = await rig.openPanel();
  await rig.openSite("shop", "/");
  const outside = []; panel.on("requestfailed", (r) => outside.push(r.url().slice(0, 60))); panel.on("websocket", (w) => outside.push(w.url().slice(0, 60)));
  const toasts = () => panel.evaluate(() => window.__toasts.splice(0).join(" / "));
  const bar = () => panel.evaluate(() => [...document.querySelectorAll("[id*='live' i],[id*='voice' i],[id*='speech' i],[id*='mic' i]")].filter((e) => e.offsetParent && e.children.length === 0 && e.textContent.trim()).map((e) => e.textContent.trim()).join(" | ").slice(0, 200));
  const press = (id) => panel.evaluate((i) => document.getElementById(i).click(), id);
  await press("micBtn"); await sleep(2000); const rec = await bar(); await press("micBtn"); await sleep(2500);
  console.log(`microphone button: while recording "${rec}"; after stopping: toast "${await toasts()}", box "${await panel.evaluate(() => promptInput.value)}", tried ${JSON.stringify(outside.splice(0))}, calls to Gemini ${rig.model.calls.length}`);
  await press("liveVoiceBtn"); await sleep(3500);
  console.log(`live voice button: toast "${await toasts()}", bar "${await bar()}", tried ${JSON.stringify(outside.splice(0))}`);
  await ask(panel, "what does the spade cost?");
  await panel.evaluate(() => [...document.querySelectorAll(".micro-action-btn")].find((b) => b.textContent === "Listen")?.click()); await sleep(2000);
  console.log(`Listen button: toast "${await toasts()}", bar "${await bar()}", tried ${JSON.stringify(outside.splice(0))}`);
  await panel.evaluate(() => document.getElementById("stopSpeechBtn")?.click());

  // Shortcuts and address bar, delivered the way Chrome delivers them
  const fire = (ev, ...a) => rig.sw.evaluate(async ([e, args]) => { const o = e.split(".").reduce((x, k) => x[k], chrome); if (typeof o.dispatch !== "function") return "cannot simulate"; o.dispatch(...args); return "sent"; }, [ev, a]);
  const tab = await rig.sw.evaluate(() => chrome.tabs.query({ active: true, currentWindow: true }).then((t) => t[0]));
  let n = rig.model.calls.length, b = (await replies(panel)).length;
  let r = await fire("commands.onCommand", "quick-summarize", tab); await sleep(2500);
  console.log(`\nAlt+Shift+S (${r}): calls ${rig.model.calls.slice(n).map((c) => c.kind)}, new replies ${(await replies(panel)).length - b}, last ${(await replies(panel)).at(-1)?.slice(0, 90)}`);
  n = rig.model.calls.length; b = (await replies(panel)).length;
  r = await fire("omnibox.onInputEntered", "what does the rake cost", "currentTab"); await sleep(2500);
  console.log(`address bar "si what does the rake cost" (${r}): calls ${rig.model.calls.slice(n).map((c) => c.kind)}, new replies ${(await replies(panel)).length - b}, last ${(await replies(panel)).at(-1)?.slice(0, 90)}`);
  console.log("left over in session storage:", JSON.stringify(await rig.sw.evaluate(() => chrome.storage.session.get(null).then((s) => Object.keys(s)))));
  console.log("problems", JSON.stringify(rig.problems.slice(0, 6)), JSON.stringify(await rig.swErrors()));
  await rig.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
