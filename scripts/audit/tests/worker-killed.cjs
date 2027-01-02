// Chrome may stop an extension's background worker at any time. What is left of a running task, and what does the user see?
const { launch, sleep, agentState, replies, OUT } = require("../lib/rig.cjs");
const { script } = require("../lib/agent.cjs");
async function main() {
  const rig = await launch({ viewport: { width: 380, height: 760 } }); const panel = await rig.openPanel(); const site = await rig.openSite("shop", "/slowclicks");
  const s = script([1, 2, 3, 4, 5, 6].map((n) => ({ el }) => ({ actionType: "CLICK", targetId: el(`Step ${n}`) })).concat({ actionType: "FINISH", summary: "Done." }));
  rig.model.brain = (i) => { if (i.kind === "answer") return { text: JSON.stringify({ needsBrowser: true, answer: "" }) }; const r = s(i); return r ? { ...r, delayMs: 900 } : r; };
  await panel.evaluate(() => { const i = document.getElementById("promptInput"); i.value = "press all six steps"; i.closest("form").requestSubmit(); });
  for (let i = 0; i < 80 && (await site.evaluate(() => (window.hits || []).length)) < 2; i++) await sleep(100);
  const before = await site.evaluate(() => window.hits || []);
  const cdp = await rig.ctx.newCDPSession(panel); await cdp.send("ServiceWorker.enable"); await cdp.send("ServiceWorker.stopAllWorkers");
  const look = () => panel.evaluate(() => ({ status: document.querySelector("#agentStatus, .agent-status, #loopStatusText")?.textContent?.trim(), stopBar: Boolean(document.getElementById("emergencyStopBtn")?.offsetParent), resume: [...document.querySelectorAll("button")].filter((b) => b.offsetParent && /resume|continue|retry/i.test(b.textContent)).map((b) => b.textContent.trim()), text: document.getElementById("messagesList").innerText.replace(/\s+/g, " ").slice(-260) }));
  for (const t of [1000, 7000, 25000]) { await sleep(t === 1000 ? 1000 : t === 7000 ? 6000 : 18000); console.log(`${t / 1000} s after the worker was stopped: pressed ${JSON.stringify(await site.evaluate(() => window.hits || []))} (before: ${JSON.stringify(before)})\n   panel: ${JSON.stringify(await look())}`); }
  const st = await panel.evaluate(() => chrome.storage.session.get("sidekickAgentState").then((r) => r.sidekickAgentState)); console.log(`stored status: ${st?.status} ${(st?.pauseReason || st?.error || "").slice(0, 160)}`);
  await panel.screenshot({ path: OUT + "killed.png" });
  await panel.evaluate(() => [...document.querySelectorAll("button")].find((b) => b.offsetParent && /^resume/i.test(b.textContent.trim()))?.click()); await sleep(9000);
  console.log(`after pressing Resume: pressed ${JSON.stringify(await site.evaluate(() => window.hits || []))}, status ${(await panel.evaluate(() => chrome.storage.session.get("sidekickAgentState").then((r) => r.sidekickAgentState)))?.status}, last reply ${JSON.stringify((await replies(panel)).at(-1) || "none")}`);
  console.log("problems", JSON.stringify(rig.problems.slice(0, 5)));
  await rig.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
