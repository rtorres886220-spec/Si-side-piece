// Selected text: how long does Sidekick keep sending it?
const { launch, ask, sleep } = require("../lib/rig.cjs");
async function main() {
  const rig = await launch({ viewport: { width: 420, height: 800 } });
  const panel = await rig.openPanel();
  const quote = () => panel.evaluate(() => { const b = document.getElementById("selectionQuoteText"); return b?.offsetParent ? b.textContent : ""; });
  const sel = (c) => (/TEXT THE USER SELECTED ON THE PAGE:[\s\S]{0,400}?\n([^\n<]*(?:Lisbon|Current price)[^\n]*)/.exec(c?.prompt || "") || [])[1] || "";
  const go = async (q) => { await rig.sw.evaluate(() => { geminiClient.pacer.startTimestamps = []; }); const n = rig.model.calls.length; const r = await ask(panel, q, { timeout: 8000 }); const c = rig.model.calls.slice(n).find((x) => x.kind === "answer"); return { title: (/(Flight to Lisbon|Honey bees|Garden tools)/.exec((c?.prompt || "").replace(/TEXT THE USER SELECTED[\s\S]*?\n\n/, "")) || [])[1], has: /TEXT THE USER SELECTED/.test(c?.prompt || ""), text: sel(c), reply: r.text }; };
  const a = await rig.openSite("shop", "/price");
  const select = (pg, s) => pg.evaluate((q) => { const r = document.createRange(); r.selectNodeContents(document.querySelector(q)); getSelection().removeAllRanges(); getSelection().addRange(r); }, s);
  await select(a, "h1"); await panel.evaluate(() => document.getElementById("promptInput").dispatchEvent(new Event("focus"))); await sleep(400);
  console.log(`selected the heading. Panel shows: ${await quote()}`);
  let r = await go("what does this mean?"); console.log(`1. first question: selected text sent ${r.has} ${JSON.stringify(r.text)}; panel afterwards shows ${JSON.stringify(await quote())}`);
  await a.evaluate(() => getSelection().removeAllRanges()); await panel.evaluate(() => document.getElementById("promptInput").dispatchEvent(new Event("focus"))); await sleep(400);
  r = await go("what is the price?"); console.log(`2. I click elsewhere on the page so nothing is selected, next question: still sent ${r.has} ${JSON.stringify(r.text)}`);
  // Select, then walk away without asking
  await select(a, "h1"); await panel.evaluate(() => document.getElementById("promptInput").dispatchEvent(new Event("focus"))); await sleep(400);
  await a.evaluate(() => getSelection().removeAllRanges()); await panel.evaluate(() => document.getElementById("promptInput").dispatchEvent(new Event("focus"))); await sleep(400);
  r = await go("is this cheap?"); console.log(`3. select, un-select, then ask: still sent ${r.has} ${JSON.stringify(r.text)}`);
  await select(a, "h1"); await panel.evaluate(() => document.getElementById("promptInput").dispatchEvent(new Event("focus"))); await sleep(400);
  const b = await rig.openSite("news", "/article"); await sleep(600);
  r = await go("what is this about?"); console.log(`4. select on the flight tab, switch to the article tab, ask: page sent ${r.title}, selected text from the other tab sent ${r.has} ${JSON.stringify(r.text)}`);
  await b.close(); await a.bringToFront(); await sleep(300);
  await select(a, "h1"); await panel.evaluate(() => document.getElementById("promptInput").dispatchEvent(new Event("focus"))); await sleep(400);
  await a.goto(rig.url("shop", "/")); await sleep(700);
  r = await go("what do they sell?"); console.log(`5. select, follow a link to another page in the same tab, ask: page sent ${r.title}, old selected text sent ${r.has} ${JSON.stringify(r.text)}`);
  console.log("problems", JSON.stringify(rig.problems.slice(0, 4)), JSON.stringify(await rig.swErrors()));
  await rig.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
