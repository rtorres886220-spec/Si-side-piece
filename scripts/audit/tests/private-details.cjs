// Which private details on a page end up in what is sent to Google?
const { launch, ask, sleep, waitAgent } = require("../lib/rig.cjs");
const { FAKE } = require("../lib/site.cjs");
const SECRETS = {
  "social security number": "078-05-1120", "card number (text)": "4111 1111 1111 1111", "email": "dana.poe@example.com", "phone": "(415) 555-0132",
  "Anthropic key": FAKE.anthropic, "GitHub token": FAKE.github, "AWS key": FAKE.aws,
  "password typed in a password box": "hunter2secret", "card typed in a card box": "5555555555554444",
  "token in page address": "abc123secretXYZ789abc", "token in a link": "tok_9f8e7d6c5b4a39281706", "recovery code typed in a text box": "RC-5521-SECRET-77",
  "database password": "Pa55word-9931", "Stripe key": FAKE.stripe
};
const where = (txt, s) => { const i = txt.indexOf(s); return txt.slice(Math.max(0, i - 60), i + s.length + 10).replace(/\s+/g, " "); };
async function main() {
  const rig = await launch();
  const panel = await rig.openPanel();
  for (const path of ["/private", "/private2"]) {
    const site = await rig.openSite("shop", path);
    console.log(`\n## ${path}`);
    const runs = [
      ["question", async () => ask(panel, "what is on this page?")],
      ["click task", async () => { await panel.evaluate(() => chrome.runtime.sendMessage({ type: "START_AGENT_LOOP", prompt: "Look at the page", history: [] })); await waitAgent(rig, { timeout: 12000 }); await panel.evaluate(() => chrome.runtime.sendMessage({ type: "STOP_AGENT_LOOP" })); }],
      ["/summarize", async () => ask(panel, "/summarize")],
      ["/verify", async () => ask(panel, "/verify the price")],
      ["/compare-tabs", async () => { const two = await rig.openSite("other", "/two"); await site.bringToFront(); await ask(panel, "/compare-tabs", { timeout: 8000 }); await two.close(); }]
    ];
    for (const [name, go] of runs) {
      await rig.sw.evaluate(() => { geminiClient.pacer.startTimestamps = []; });
      const n0 = rig.model.calls.length;
      await go();
      await sleep(400);
      const calls = rig.model.calls.slice(n0);
      const all = calls.map((c) => c.sys + "\n" + c.prompt).join("\n=====\n");
      const leaks = Object.entries(SECRETS).filter(([, v]) => all.includes(v));
      console.log(`${name} (${calls.map((c) => c.kind).join(",") || "no calls"}, screenshots: ${calls.filter((c) => c.imageChars).length}): ${leaks.length ? leaks.map(([k, v]) => `\n   ${/^(e-?mail|phone)/i.test(k) ? "sent (contact details are meant to be readable)" : "LEAKED"} ${k}: …${where(all, v)}…`).join("") : "nothing leaked"}`);
    }
    await site.close();
  }
  await rig.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
