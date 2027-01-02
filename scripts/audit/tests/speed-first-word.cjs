// Gemini writes its answer over about 6 seconds. When does the user see the first word?
const { launch, sleep } = require("../lib/rig.cjs");
async function main() {
  const rig = await launch({ viewport: { width: 380, height: 760 } }); const panel = await rig.openPanel(); await rig.openSite("shop", "/article");
  const long = Array.from({ length: 60 }, (_, i) => `Sentence ${i + 1} of the answer about honey bees.`).join(" ");
  rig.model.brain = (i) => ({ text: i.kind === "answer" ? JSON.stringify({ needsBrowser: false, answer: long, citations: [] }) : i.kind === "summarize" ? JSON.stringify({ tldr: long, summary: long, points: [long], keyPoints: [{ text: long, quote: "" }] }) : long, chunks: 24, chunkDelayMs: 250 });
  const file = async () => { await panel.setInputFiles("input[type=file]", { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("Honey bees are kept in hives.") }); await sleep(600); };
  for (const [name, text, before] of [["a question about the page", "what is this article about?"], ["an estimate (figures not on the page)", "how much would it cost to keep 3 hives?"], ["/summarize", "/summarize"], ["/explain", "/explain"], ["/verify", "/verify bees live 34 days"], ["a question about an attached file", "what does the file say?", file]]) {
    await rig.sw.evaluate(() => { geminiClient.pacer.startTimestamps = []; }); if (before) await before();
    const n = rig.model.calls.length; const count = await panel.evaluate(() => document.querySelectorAll("#messagesList .message-row.assistant .message-content, .diagnostic-card").length);
    const t0 = Date.now(); await panel.evaluate((t) => { const i = document.getElementById("promptInput"); i.value = t; i.closest("form").requestSubmit(); }, text);
    let first = 0, prev = "", stable = 0, shown = "";
    while (Date.now() - t0 < 16000) { await sleep(50); const x = await panel.evaluate((c) => ([...document.querySelectorAll("#messagesList .message-row.assistant .message-content, .diagnostic-card")].slice(c).at(-1)?.textContent || "").trim(), count); if (!first && x && !/^(Thinking|Working|Reading|Checking)/.test(x)) first = Date.now() - t0; if (x && !/^Thinking/.test(x)) { if (x === prev) stable++; else stable = 0; } prev = x; shown = x; if (first && stable > 16 && rig.model.calls.slice(n).every((c) => c.end)) break; }
    const calls = rig.model.calls.slice(n); const end = Math.max(...calls.map((c) => c.end || 0)) - t0;
    console.log(`${name}: first word after ${(first / 1000).toFixed(1)} s; Gemini finished after ${(end / 1000).toFixed(1)} s; calls ${calls.map((c) => c.kind).join(" + ")}; waiting text ${JSON.stringify(shown.slice(0, 40))}`);
  }
  await rig.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
