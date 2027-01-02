// What the user reads when Gemini fails in each usual way, and whether Sidekick tries again by itself.
const { launch, ask, sleep } = require("../lib/rig.cjs");
const good = { text: JSON.stringify({ needsBrowser: false, answer: "GOOD ANSWER", citations: [] }) };
const err = (code, message, status, details) => ({ status: code, body: { error: { code, message, status, ...(details ? { details } : {}) } } });
const cases = [
  ["page too long (400)", [err(400, "The input token count (1200000) exceeds the maximum number of tokens allowed (1048576).", "INVALID_ARGUMENT")]],
  ["server error 500, then fine", [err(500, "Internal error encountered.", "INTERNAL"), good]],
  ["overloaded 503, then fine", [err(503, "The model is overloaded. Please try again later.", "UNAVAILABLE"), good]],
  ["key not valid (400)", [err(400, "API key not valid. Please pass a valid API key.", "INVALID_ARGUMENT", [{ "@type": "type.googleapis.com/google.rpc.ErrorInfo", reason: "API_KEY_INVALID" }])]],
  ["key blocked (403)", [err(403, "Your API key was reported as leaked. Please use another API key.", "PERMISSION_DENIED")]],
  ["model not found (404)", [err(404, "models/gemini-helium is not found for API version v1beta.", "NOT_FOUND")]],
  ["connection dropped half way, then fine", [{ text: JSON.stringify({ needsBrowser: false, answer: "This answer is cut in the middle of the sentence", citations: [] }), chunks: 6, cutAfter: 3 }, good]],
  ["answer cut by the length limit", [{ text: '{"needsBrowser":false,"answer":"The first part of a long answer that stops', finishReason: "MAX_TOKENS" }]],
  ["blocked by Gemini's safety filter", [{ text: "", finishReason: "SAFETY" }]],
  ["empty reply, then fine", [{ text: "" }, good]],
  ["reply is not JSON", [{ text: "Plain words instead of JSON." }]]
];
async function main() {
  let queue = [];
  const rig = await launch({ brain: () => queue.length > 1 ? queue.shift() : queue[0] });
  const panel = await rig.openPanel();
  await rig.openSite("shop", "/");
  for (const [name, seq] of cases) {
    queue = [...seq];
    await rig.sw.evaluate(() => { geminiClient.pacer.startTimestamps = []; });
    const n0 = rig.model.calls.length;
    const r = await ask(panel, `what is this? (${name})`, { timeout: 15000 });
    console.log(`${name}\n   tries ${rig.model.calls.length - n0}, ${(r.ms / 1000).toFixed(1)} s, user sees: ${r.text ? r.text.slice(0, 260) : "NOTHING NEW (repeated cards are hidden) after 15 s"}`);
    await panel.evaluate(() => { const b = document.querySelector('[data-busy="true"]'); window.__busy = Boolean(b); });
    if (await panel.evaluate(() => window.__busy)) console.log("   still shows as busy");
  }
  // No internet
  queue = [good];
  await new Promise((r) => { rig.model.server.closeAllConnections(); rig.model.server.close(r); });
  const r = await ask(panel, "anyone there?", { timeout: 20000 });
  console.log(`no internet\n   ${(r.ms / 1000).toFixed(1)} s, user sees: ${r.text}`);
  console.log("problems", JSON.stringify(rig.problems.slice(0, 5)), JSON.stringify(await rig.swErrors()));
  await rig.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
