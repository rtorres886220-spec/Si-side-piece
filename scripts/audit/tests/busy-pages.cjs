// Pages that cannot answer: busy, showing an alert, restricted. Plus double Enter, and asking while it is thinking.
const { launch, ask, sleep, replies } = require("../lib/rig.cjs");
async function main() {
  const rig = await launch();
  const panel = await rig.openPanel();

  let site = await rig.openSite("shop", "/frozen");
  await ask(panel, "warm up");
  await site.evaluate(() => window.freeze(15000));
  await sleep(200);
  let r = await ask(panel, "what is on this page?", { timeout: 25000 });
  console.log(`page busy for 15 s: answer after ${(r.ms / 1000).toFixed(1)} s`);
  await site.close();

  site = await rig.openSite("shop", "/alert");
  await ask(panel, "warm up 2");
  site.on("dialog", () => {});
  site.evaluate(() => setTimeout(() => alert("Your session will expire"), 10)).catch(() => {});
  await sleep(500);
  r = await ask(panel, "what is the code on this page?", { timeout: 20000 });
  console.log(`page showing an alert: ${r.text ? `answer after ${(r.ms / 1000).toFixed(1)} s: ${r.text.slice(0, 90)}` : "no answer and no message after 20 s, still Thinking…"}`);
  await panel.evaluate(() => document.getElementById("emergencyStopBtn")?.click());
  await sleep(300);
  console.log("   after pressing stop:", JSON.stringify((await replies(panel)).slice(-1)), "busy:", await panel.evaluate(() => document.querySelector("[data-busy]")?.dataset.busy));

  for (const [name, url] of [["new tab page", "chrome://newtab/"], ["extensions page", "chrome://extensions/"], ["blank page", "about:blank"]]) {
    const p = await rig.ctx.newPage();
    await p.goto(url).catch(() => {});
    await p.bringToFront();
    const n = rig.model.calls.length;
    r = await ask(panel, "what is the capital of France?", { timeout: 6000 });
    console.log(`${name}: question -> ${r.text?.slice(0, 120)} (calls ${rig.model.calls.length - n})`);
    r = await ask(panel, "click the sign in button", { timeout: 6000 });
    console.log(`   task -> ${r.text?.slice(0, 200)}`);
    await p.close();
  }
  await rig.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
