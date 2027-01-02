// Double Enter, asking during an answer, slow compare blocking a question, two panels, worker killed.
const { launch, ask, sleep, replies, waiting, agentState } = require("../lib/rig.cjs");
const { script } = require("../lib/agent.cjs");
async function main() {
  let brain = ({ kind }) => (kind === "answer" ? { delayMs: 1500, text: JSON.stringify({ needsBrowser: false, answer: "GOOD ANSWER", citations: [] }) } : null);
  const rig = await launch({ brain: (i) => brain(i) });
  const panel = await rig.openPanel();
  await rig.openSite("other", "/two");
  const site = await rig.openSite("shop", "/");
  const last = async () => JSON.stringify((await replies(panel)).slice(-1));
  const users = () => panel.evaluate(() => document.querySelectorAll(".message-row.user").length);

  // 1. Enter pressed twice
  await panel.evaluate(() => { const i = document.getElementById("promptInput"); i.value = "what does the rake cost?"; i.closest("form").requestSubmit(); setTimeout(() => i.closest("form").requestSubmit(), 120); });
  await sleep(4000);
  console.log(`Enter pressed twice (120 ms apart): reply ${await last()}, cancelled calls ${rig.model.calls.filter((c) => c.aborted).length} of ${rig.model.calls.length}, toast ${await panel.evaluate(() => window.__toasts.at(-1))}`);

  // 2. Second question while the first is being answered
  const n0 = rig.model.calls.length, u0 = await users();
  await panel.evaluate(() => { const i = document.getElementById("promptInput"); i.value = "first question"; i.closest("form").requestSubmit(); setTimeout(() => { i.value = "second question"; i.closest("form").requestSubmit(); }, 500); });
  await sleep(5000);
  console.log(`second question sent during the first: calls ${rig.model.calls.length - n0}, questions shown ${await users() - u0}, box still holds "${await panel.evaluate(() => document.getElementById("promptInput").value)}", last reply ${await last()}`);
  await panel.evaluate(() => { document.getElementById("promptInput").value = ""; });

  // 3. /compare-tabs takes 8 s: what shows, and can the user ask something meanwhile?
  brain = ({ kind }) => kind === "compare" ? { delayMs: 8000, text: "| A | B |\n|---|---|\n| $42.50 | $39.00 |\n\n**Cheaper:** Second shop" } : { text: JSON.stringify({ needsBrowser: false, answer: "GOOD ANSWER", citations: [] }) };
  await panel.evaluate(() => { const i = document.getElementById("promptInput"); i.value = "/compare-tabs"; i.closest("form").requestSubmit(); });
  await sleep(700);
  console.log(`compare running: panel shows "${await waiting(panel)}", busy ${await panel.evaluate(() => document.querySelector("[data-busy]")?.dataset.busy)}`);
  const r = await ask(panel, "quick question", { timeout: 15000 });
  console.log(`question asked during compare: first new reply after ${(r.ms / 1000).toFixed(1)} s: ${r.text?.slice(0, 90)}`);
  await sleep(1500);
  console.log("compare result as shown:", JSON.stringify((await replies(panel)).slice(-2)));

  // 4. Two windows, two panels: one finishing stops the other
  brain = ({ kind, prompt }) => ({ text: /SLOW/.test(prompt) ? "Slow streamed answer that takes a while to arrive." : "Quick.", chunks: /SLOW/.test(prompt) ? 12 : 1, chunkDelayMs: 300 });
  const panel2 = await rig.openPanel();
  await site.bringToFront();
  await panel.evaluate(() => { const i = document.getElementById("promptInput"); i.value = "/verify SLOW claim"; i.closest("form").requestSubmit(); });
  await sleep(700);
  await panel2.evaluate(() => { const i = document.getElementById("promptInput"); i.value = "/verify quick claim"; i.closest("form").requestSubmit(); });
  await sleep(6000);
  console.log(`two panels: the slow one shows ${JSON.stringify((await replies(panel)).slice(-2))}; busy ${await panel.evaluate(() => document.querySelector("[data-busy]")?.dataset.busy)}`);
  await panel2.close();

  // 5. Worker killed during an answer, then during a task
  const cdp = await rig.ctx.newCDPSession(panel);
  await cdp.send("ServiceWorker.enable");
  brain = () => ({ delayMs: 6000, text: JSON.stringify({ needsBrowser: false, answer: "GOOD ANSWER", citations: [] }) });
  const before = (await replies(panel)).length;
  await panel.evaluate(() => { const i = document.getElementById("promptInput"); i.value = "slow one"; i.closest("form").requestSubmit(); });
  await sleep(800);
  await cdp.send("ServiceWorker.stopAllWorkers");
  const t = Date.now();
  while (Date.now() - t < 9000 && (/Thinking/.test((await replies(panel)).at(-1)) || (await replies(panel)).length === before)) await sleep(100);
  console.log(`worker killed during an answer: after ${((Date.now() - t) / 1000).toFixed(1)} s the panel shows ${await last()}`);
  await rig.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
