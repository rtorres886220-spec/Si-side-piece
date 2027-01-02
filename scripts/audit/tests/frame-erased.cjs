// What does the embedded frame look like right after Sidekick typed in it?
const { launch, sleep, agentState, OUT } = require("../lib/rig.cjs");
const { script } = require("../lib/agent.cjs");
async function main() {
  const rig = await launch();
  const panel = await rig.openPanel();
  const site = await rig.openSite("shop", "/framehost"); await sleep(500);
  const look = async (label) => console.log(`${label}: frames ${site.frames().length}, html: ${JSON.stringify(await site.frames()[1]?.evaluate(() => `${location.href} | ${document.readyState} | ${document.documentElement?.outerHTML.slice(0, 260)} … ${document.documentElement?.outerHTML.length}`).catch((e) => e.message.split("\n")[0]))}`);
  await look("before");
  await site.screenshot({ path: OUT + "frame-before.png" });
  rig.model.brain = script([({ el }) => ({ actionType: "TYPE", targetId: el("Newsletter name"), value: "Ana" }), { actionType: "FINISH", summary: "Done." }]);
  const t = []; const iv = setInterval(async () => { const s = await site.frames()[1]?.evaluate(() => `${document.documentElement?.outerHTML.length ?? "gone"}/${document.querySelector("input")?.value ?? "no box"}`).catch((e) => "err"); if (t.at(-1) !== s) t.push(s); }, 15);
  await panel.evaluate(() => chrome.runtime.sendMessage({ type: "START_AGENT_LOOP", prompt: "Type Ana in the newsletter box", history: [] }));
  await sleep(2500); clearInterval(iv);
  await look("after");
  console.log("how the frame changed:", JSON.stringify(t));
  await site.screenshot({ path: OUT + "frame-after.png" });
  await panel.evaluate(() => chrome.runtime.sendMessage({ type: "STOP_AGENT_LOOP" })); await sleep(500);
  await look("after stop");
  console.log("top page still fine:", await site.evaluate(() => document.body.innerText.slice(0, 80)));
  await rig.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
