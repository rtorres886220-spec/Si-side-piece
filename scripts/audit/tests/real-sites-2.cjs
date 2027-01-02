// Real websites: does the hidden-text guard get in the way of normal use? What does each command show?
const { launch, ask, sleep } = require("../lib/rig.cjs");
const urls = process.argv[2] ? process.argv[2].split(",") : ["https://github.com/facebook/react", "https://nodejs.org/api/fs.html", "https://promptworkstudio.com/", "https://pypi.org/project/requests/"];
async function main() {
  const rig = await launch({ realWeb: true });
  const panel = await rig.openPanel();
  for (const url of urls) {
    const pg = await rig.ctx.newPage();
    await pg.goto(url, { waitUntil: "load", timeout: 25000 }).catch(() => {});
    await sleep(1200);
    await pg.bringToFront();
    console.log(`\n## ${url}`);
    for (const c of ["what is this page about?", "/summarize", "/verify the version"]) {
      await rig.sw.evaluate(() => { geminiClient.pacer.startTimestamps = []; });
      const n0 = rig.model.calls.length;
      const r = await ask(panel, c, { timeout: 9000 });
      await sleep(200);
      console.log(`${c}: ${(r.ms / 1000).toFixed(1)} s, calls ${rig.model.calls.slice(n0).map((x) => `${x.kind} ${Math.round(x.textChars / 1000)}k chars`).join(", ") || "NONE"} -> ${r.text?.slice(0, 200)}`);
    }
    const bl = await rig.sw.evaluate(async () => { const [t] = await chrome.tabs.query({ active: true, currentWindow: true }); const r = await chrome.tabs.sendMessage(t.id, { action: "SCAN_TAINT_BLOCKS" }, { frameId: 0 }).catch((e) => ({ blocks: [], e: e.message })); return (r.blocks || []).slice(0, 4).map((b) => [b.reasonCode, b.severity, String(b.text || b.snippet || b.preview || "").replace(/\s+/g, " ").slice(0, 80)]); });
    console.log("   first hidden blocks found:", JSON.stringify(bl));
    await pg.close();
  }
  await rig.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
