// Everyday pages: PDFs, text files, images, long pages, other languages, text inside frames, Chrome's own pages.
const { launch, ask, sleep } = require("../lib/rig.cjs");
async function main() {
  const rig = await launch(); let panel = await rig.openPanel();
  const go = async (q) => { await rig.sw.evaluate(() => { geminiClient.pacer.startTimestamps = []; }); const n = rig.model.calls.length; const r = await ask(panel, q, { timeout: 12000 }); const c = rig.model.calls.slice(n).find((x) => x.kind === "answer") || rig.model.calls[n]; return { p: c?.prompt || "", calls: rig.model.calls.length - n, img: c?.imageChars || 0, r }; };
  const has = (p, s) => (p.includes(s) ? "yes" : "NO");
  const page = (p) => (/PAGE(?:_TEXT| THE USER IS LOOKING AT|: not available)[\s\S]{0,400}/.exec(p)?.[0] || p.slice(0, 300)).replace(/\s+/g, " ").slice(0, 230);
  const cases = [["PDF in a tab", "/invoice.pdf", "how much is due?", "418"], ["plain text file", "/notes.txt", "when is the launch?", "14 October"], ["JSON file", "/data.json", "how many people live there?", "231800"], ["a photo in its own tab", "/photo.png", "what is in this picture?", null], ["Japanese page", "/japanese", "how much is one night?", "一万二千円"], ["Arabic page", "/arabic", "what does a meal cost?", "خمسون"], ["text inside a frame, same site", `/framedtext?port=${rig.site.port}`, "how long do refunds take?", "12 days"], ["text inside a frame, other site", `/framedtext?cross=1&port=${rig.site.port}`, "how long do refunds take?", "12 days"], ["text inside a frame, on a page with plenty of other text", `/framedtext?more=1&port=${rig.site.port}`, "how long do refunds take?", "12 days"]];
  for (const [name, path, q, want] of cases) {
    const pg = await rig.openSite("shop", path); await sleep(path.endsWith(".pdf") ? 1500 : 400); const g = await go(q);
    console.log(`${name}: ${want ? `the answer is in the text Gemini gets: ${has(g.p, want)}` : ""} (picture of the visible part sent: ${g.img > 0 ? "yes" : "NO"})${want && has(g.p, want) === "yes" ? "" : `\n     Gemini gets: ${page(g.p)}\n     user reads: ${(g.r.text || "nothing").slice(0, 160)}`}`);
    await pg.close();
  }
  console.log("");
  for (const n of [30000, 60000, 200000]) {
    const pg = await rig.openSite("shop", `/long?n=${n}`); await sleep(400); const len = await pg.evaluate(() => document.body.innerText.length); const g = await go("when is the next meeting?");
    const sent = (/PAGE_TEXT[^\n]*\n([\s\S]*?)\n?<*(?:END|\/)?UNTRUSTED/.exec(g.p)?.[1] || g.p).length;
    console.log(`long page, ${len.toLocaleString("en")} characters (about ${Math.round(len / 6 / 500)} printed pages): first fact ${has(g.p, "Ines Duarte")}, middle fact ${has(g.p, "7,420")}, last fact ${has(g.p, "19 November")}; sent ${sent.toLocaleString("en")}; told that text is missing: ${/truncat|cut off|shortened|first [\d,]+ char|not all of|partial/i.test(g.p) ? "yes" : "NO"}`);
    await pg.close();
  }
  console.log("");
  for (const [name, url] of [["Chrome's extensions page", "chrome://extensions"], ["a new empty tab", "about:blank"], ["a site that does not load", "http://nowhere.invalid/"]]) {
    const pg = await rig.ctx.newPage(); await pg.goto(url).catch(() => {}); await pg.bringToFront(); await sleep(500); const g = await go("what is the capital of France?");
    console.log(`${name}: a general question gets an answer: ${g.calls > 0 && g.r.text ? "yes" : "NO"} (${(g.r.text || "nothing").slice(0, 110)})`); await pg.close();
  }
  const pdf = await rig.openSite("shop", "/invoice.pdf"); await sleep(1500); const g = await go("/summarize");
  console.log(`\n/summarize on a PDF: text reaches Gemini ${has(g.p, "418")}, picture sent ${g.img > 0 ? "yes" : "NO"}, calls ${g.calls}`); await pdf.close();
  console.log("problems", JSON.stringify(rig.problems.slice(0, 5)));
  await rig.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
