// Does Sidekick answer from what the page shows now?
const { launch, ask, sleep } = require("../lib/rig.cjs");

async function main() {
  const rig = await launch();
  const panel = await rig.openPanel();
  const saw = async (q) => {
    const r = await ask(panel, q);
    const m = /Title seen: (.*)\. Price seen: (.*)\.$/.exec(r.text || "");
    return m ? { title: m[1], price: m[2], ms: r.ms } : { title: String(r.text), price: "?" };
  };
  const row = (name, want, got) => {
    const ok = String(got.price) === String(want.price) && (!want.title || got.title === want.title);
    console.log(`${ok ? "OK   " : "WRONG"} ${name}: page shows "${want.title || ""}" $${want.price}, Sidekick read "${got.title}" $${got.price}`);
  };

  let site = await rig.openSite("shop", "/price");
  row("first question", { price: 310 }, await saw("price?"));
  await site.evaluate(() => window.setPrice(999));
  row("changed, asked at once", { price: 999 }, await saw("price now?"));
  await sleep(10800);
  await site.evaluate(() => window.setPrice(777));
  row("changed after 11 s of quiet", { price: 777 }, await saw("price now please?"));
  await sleep(300);
  row("asked again", { price: 777 }, await saw("are you sure about the price?"));
  await sleep(10800);
  await site.evaluate(() => window.goView("oslo", "Flight to Oslo"));
  row("moved to another view without a reload, after 11 s", { price: 904, title: "Flight to Oslo" }, await saw("what is this page?"));
  await site.close();

  site = await rig.openSite("shop", "/price");
  await saw("price?");
  await site.evaluate(() => window.swapBody(222));
  row("site swapped the page body (Turbo style), asked at once", { price: 222, title: "Hotel in Porto" }, await saw("price now?"));
  await site.close();

  site = await rig.openSite("shop", "/shadowprice");
  await saw("price?");
  await site.evaluate(() => window.setShadow(66));
  row("price inside a web component changed, asked at once", { price: 66 }, await saw("price now?"));
  await site.close();

  site = await rig.openSite("shop", "/form");
  await saw("what is this form?");
  await site.fill("#fullname", "Ana Silva");
  await saw("what did I type in the name field?");
  console.log(`typed text reaches the model: ${/Ana Silva/.test(rig.model.calls.at(-1).prompt) ? "yes" : "no"}`);
  console.log("problems", rig.problems, await rig.swErrors());
  await rig.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
