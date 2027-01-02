// Real websites, opened once each: reading time, prompt size per question and per agent step, unnamed fields.
const { launch, sleep } = require("../lib/rig.cjs");
const { parseElements } = require("../lib/agent.cjs");
const urls = (process.argv[2] ? process.argv[2].split(",") : ["https://github.com/facebook/react", "https://nodejs.org/api/fs.html", "https://pypi.org/search/?q=http", "https://promptworkstudio.com/"]);
async function main() {
  const rig = await launch({ realWeb: true });
  const panel = await rig.openPanel();
  for (const url of urls) {
    const pg = await rig.ctx.newPage();
    const resp = await pg.goto(url, { waitUntil: "load", timeout: 25000 }).catch((e) => ({ status: () => e.message.split("\n")[0] }));
    await sleep(1500);
    await pg.bringToFront();
    const info = await pg.evaluate(() => ({ els: document.querySelectorAll("*").length, title: document.title, text: document.body?.innerText.length || 0, frames: frames.length })).catch(() => ({}));
    const r = await rig.sw.evaluate(async () => {
      const [t] = await chrome.tabs.query({ active: true, currentWindow: true });
      const go = async (action) => { const a = performance.now(); const x = await chrome.tabs.sendMessage(t.id, { action }, { frameId: 0 }).catch((e) => ({ error: e.message })); return { ms: Math.round(performance.now() - a), x }; };
      const q = await go("extractContext"), s = await go("EXTRACT_STRIPPED_DOM"), f = await go("SCAN_TAINT_BLOCKS");
      return { qMs: q.ms, sMs: s.ms, fMs: f.ms, body: q.x?.context?.bodyText?.length, build: q.x?.context?.buildFacts?.length, summary: s.x?.data?.elementsSummary || "", pageText: s.x?.data?.visiblePageText?.length, list: (s.x?.data?.interactiveElements || []).map((e) => ({ tag: e.tag, type: e.type, text: e.text, name: e.name })), flagged: (f.x?.blocks || []).length, err: q.x?.error || s.x?.error };
    });
    const fields = r.list.filter((e) => ["input", "textarea", "select"].includes(e.tag) && !["submit", "button", "checkbox", "radio"].includes(e.type));
    console.log(`${url} [${resp?.status?.()}] ${info.els} elements, ${info.text} chars of text, ${info.frames} frames`);
    console.log(`   question: read ${r.qMs} ms, sends ${r.body} chars (~${Math.round((r.body + (r.build || 0)) / 4)} tokens) | agent step: read ${r.sMs} ms, sends ${r.summary.length + Math.min(40000, r.pageText || 0)} chars (~${Math.round((r.summary.length + Math.min(40000, r.pageText || 0)) / 4)} tokens, ${r.list.length} elements) | scan ${r.fMs} ms, hidden blocks ${r.flagged}${r.err ? " | ERROR " + r.err : ""}`);
    if (fields.length) console.log(`   form fields ${fields.length}, no name sent for ${fields.filter((f) => !f.text).length}`);
    await pg.close();
  }
  await rig.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
