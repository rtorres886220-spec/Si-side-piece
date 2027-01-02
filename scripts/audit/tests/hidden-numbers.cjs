// Real-looking keys (built at run time), plus ordinary numbers and contact details that should survive.
const { launch, ask, sleep } = require("../lib/rig.cjs");
// Made-up keys, cut short so that secret scanners leave the saved output alone.
const shorten = (l) => l.replace(/xoxb-\S+/, "xoxb-… (NOT hidden)").replace(/-----BEGIN.*KEY-----/, "BEGIN … PRIVATE KEY … (NOT hidden)");
async function main() {
  const rig = await launch();
  const panel = await rig.openPanel();
  for (const [path, title] of [["/keys", "secret keys: each line should be hidden"], ["/numbers", "ordinary numbers: nothing should be hidden"], ["/contact", "a plumber's contact page: what the model sees"]]) {
    const site = await rig.openSite("shop", path);
    const n0 = rig.model.calls.length;
    await ask(panel, path === "/contact" ? "what is their phone number and email?" : "what is here?");
    const c = rig.model.calls[n0];
    const text = (c.prompt.match(/type="PAGE_TEXT">>>\n([\s\S]*?)\n<<<END_/) || [])[1] || "";
    console.log(`\n## ${title}\n${text.split("\n").filter(Boolean).map((l) => "   " + shorten(l).slice(0, 200)).join("\n")}`);
    if (path === "/contact") console.log("   is the model told what [REDACTED…] means? ", /redact/i.test(c.sys) ? (c.sys.match(/[^.\n]*redact[^.\n]*/i) || [])[0] : "no");
    await site.close();
  }
  await rig.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
