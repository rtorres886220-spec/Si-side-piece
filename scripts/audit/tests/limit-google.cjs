// Gemini says "retry in 7s" in the reply body, the way the real API does. How long does Sidekick wait and what does it show?
const { launch, ask, sleep } = require("../lib/rig.cjs");
const body429 = { error: { code: 429, message: "You exceeded your current quota. Please retry in 7.2s.", status: "RESOURCE_EXHAUSTED", details: [{ "@type": "type.googleapis.com/google.rpc.QuotaFailure", violations: [{ quotaId: "GenerateRequestsPerMinutePerProjectPerModel-FreeTier" }] }, { "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "7s" }] } };
async function main() {
  let n = 0;
  const rig = await launch({ brain: () => (++n === 1 ? { status: 429, body: body429 } : null) });
  const panel = await rig.openPanel();
  await rig.openSite("shop", "/");
  const seen = new Set();
  const watch = setInterval(async () => { seen.add(await panel.evaluate(() => `${[...document.querySelectorAll("#messagesList .message-row.assistant .message-content")].at(-1)?.textContent} | toast: ${window.__toasts.at(-1) || "none"}`).catch(() => "")); }, 500);
  const r = await ask(panel, "what does the rake cost?", { timeout: 75000 });
  clearInterval(watch);
  const c = rig.model.calls;
  console.log(`Gemini asked for a 7 s wait. Sidekick tried again after ${c[1] ? ((c[1].t - c[0].end) / 1000).toFixed(1) : "never"} s. Answer after ${(r.ms / 1000).toFixed(1)} s: ${r.text?.slice(0, 80)}`);
  console.log("shown to the user while waiting:", JSON.stringify([...seen]));
  await rig.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
