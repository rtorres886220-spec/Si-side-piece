// Ask 15 quick questions in a minute. What happens to number 15, and what does the user see meanwhile?
const { launch, ask, sleep, replies } = require("../lib/rig.cjs");
async function main() {
  const rig = await launch();
  const panel = await rig.openPanel();
  await rig.openSite("shop", "/");
  const t0 = Date.now();
  const times = [];
  for (let i = 1; i <= 14; i++) times.push((await ask(panel, `question ${i}`)).ms);
  console.log(`questions 1-14: ${times.join(", ")} ms (all done ${((Date.now() - t0) / 1000).toFixed(1)} s after the first)`);
  const seen = new Set();
  const p = ask(panel, "question 15", { timeout: 75000 });
  const watch = setInterval(async () => { const r = await panel.evaluate(() => [...document.querySelectorAll("#messagesList .message-row.assistant .message-content")].at(-1)?.textContent + " | toast: " + (window.__toasts.at(-1) || "none")).catch(() => ""); seen.add(r); }, 500);
  const r15 = await p; clearInterval(watch);
  console.log(`question 15: answered after ${(r15.ms / 1000).toFixed(1)} s. What the panel showed while waiting: ${JSON.stringify([...seen].slice(0, 3))}`);
  await rig.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
