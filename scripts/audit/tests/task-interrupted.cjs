// Things that happen while a click task is running: tab switch, tab closed, page reloaded, worker killed, stop button, a question.
const { launch, sleep, agentState, ask, replies } = require("../lib/rig.cjs");
const { script } = require("../lib/agent.cjs");
async function main() {
  const rig = await launch();
  const panel = await rig.openPanel();
  const steps = () => [1, 2, 3, 4, 5].map((n) => ({ el }) => ({ actionType: "CLICK", targetId: el(`Step ${n}`) })).concat([{ actionType: "FINISH", summary: "All five pressed." }]);
  const wrap = (b, ms) => (i) => { const r = b(i); return r ? { ...r, delayMs: ms } : r; };
  const start = async (ms = 400) => { await rig.sw.evaluate(() => { geminiClient.pacer.startTimestamps = []; }); rig.model.brain = wrap(script(steps()), ms); await panel.evaluate(() => chrome.runtime.sendMessage({ type: "START_AGENT_LOOP", prompt: "Press step 1, step 2, step 3, step 4 and step 5", history: [] })); };
  const wait = async (ms) => { const t0 = Date.now(); let st; while (Date.now() - t0 < ms) { await sleep(60); st = await agentState(rig.sw).catch(() => null); if (["COMPLETED", "ERROR", "PAUSED_FOR_USER", "WAITING_APPROVAL", "STOPPED"].includes(st?.status)) break; } return { st, ms: Date.now() - t0 }; };
  const stop = async () => { await panel.evaluate(() => chrome.runtime.sendMessage({ type: "STOP_AGENT_LOOP" })); await sleep(300); };
  const say = (st) => `${st?.status} ${(st?.pendingQuestion?.question || st?.pauseReason || st?.error || "").slice(0, 190)}`;

  // 1. The user looks at another tab
  let site = await rig.openSite("shop", "/slowclicks");
  const other = await rig.openSite("other", "/two");
  await site.bringToFront();
  await start(); await sleep(1200);
  await other.bringToFront();
  let r = await wait(15000);
  console.log(`user switches to another tab: ${say(r.st)} after ${(r.ms / 1000).toFixed(1)} s; last step pressed: ${await site.evaluate(() => window.n)}; other tab brought back or changed: ${await other.evaluate(() => document.visibilityState + " " + location.pathname)}`);
  await stop();

  // 2. The user closes the tab
  await site.bringToFront(); await start(); await sleep(1200); await site.close();
  r = await wait(12000);
  console.log(`user closes the tab: ${say(r.st)} after ${(r.ms / 1000).toFixed(1)} s; model calls after closing: ${rig.model.calls.filter((c) => c.t > Date.now() - r.ms).length}`);
  await stop();

  // 3. The page reloads
  site = await rig.openSite("shop", "/slowclicks"); await start(); await sleep(1200); await site.reload();
  r = await wait(15000);
  console.log(`page reloads: ${say(r.st)}; last step pressed after reload: ${await site.evaluate(() => window.n)}`);
  await stop(); await site.close();

  // 4. Stop button while the model is thinking
  site = await rig.openSite("shop", "/slowclicks"); await start(3000); await sleep(1200);
  const n0 = rig.model.calls.length, t0 = Date.now();
  await panel.evaluate(() => document.getElementById("emergencyStopBtn").click());
  r = await wait(6000);
  await sleep(3500);
  console.log(`stop button: ${say(r.st)} after ${Date.now() - t0 - 3500} ms, calls after stop ${rig.model.calls.length - n0}, pressed since: ${await site.evaluate(() => window.n)}, panel: ${JSON.stringify((await replies(panel)).slice(-1))}`);

  // 5. A question while a task is running
  await start(900); await sleep(1200);
  const q = await ask(panel, "what is on this page?", { timeout: 8000 });
  const st5 = await agentState(rig.sw);
  console.log(`question during a task: ${q.text?.slice(0, 120)} (${(q.ms / 1000).toFixed(1)} s); task is now ${st5?.status}; box holds "${await panel.evaluate(() => document.getElementById("promptInput").value)}"`);
  await stop();

  // 6. Chrome kills the worker in the middle of a task
  await site.reload(); await start(); await sleep(1300);
  const cdp = await rig.ctx.newCDPSession(panel);
  await cdp.send("ServiceWorker.enable");
  const pressed = await site.evaluate(() => window.n);
  await cdp.send("ServiceWorker.stopAllWorkers");
  await sleep(6000);
  const st6 = await panel.evaluate(() => chrome.storage.session.get("sidekickAgentState").then((x) => x.sidekickAgentState));
  console.log(`worker killed mid-task: stored status ${say(st6)}; steps pressed before ${pressed}, after ${await site.evaluate(() => window.n)}; panel says ${JSON.stringify((await replies(panel)).slice(-1)).slice(0, 200)}; stop bar visible ${await panel.evaluate(() => Boolean(document.getElementById("emergencyStopBtn")?.offsetParent))}`);
  await rig.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
