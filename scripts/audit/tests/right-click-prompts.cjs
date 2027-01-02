// The right-click menu, address bar and shortcut all send EXTERNAL_PROMPT. Does the question survive?
const { launch, sleep, replies } = require("../lib/rig.cjs");

async function main() {
  const brain = ({ kind }) => (kind === "answer" ? { delayMs: 1500, text: JSON.stringify({ needsBrowser: false, answer: "REAL ANSWER", citations: [] }) } : null);
  const rig = await launch({ brain });
  const panel = await rig.openPanel();
  const site = await rig.openSite("shop", "/");
  const ask1 = 'Explain and analyze this selected text: "The Oakwood spade costs $42.50"';
  await rig.sw.evaluate(async (p) => {
    await chrome.storage.session.set({ sidekickPendingExternalPrompt: { prompt: p, createdAt: Date.now() } });
    broadcastToSidepanel({ type: "EXTERNAL_PROMPT", prompt: p });
  }, ask1);
  await sleep(4000);
  const users = await panel.evaluate(() => document.querySelectorAll(".message-row.user").length);
  console.log("PANEL ALREADY OPEN: user messages", users, "| replies", await replies(panel), "| model calls", rig.model.calls.length, "| cancelled", rig.model.calls.filter((c) => c.aborted).length, "| toasts", await panel.evaluate(() => window.__toasts));

  await panel.evaluate(() => { window.__got = 0; chrome.runtime.onMessage.addListener((m) => { if (m?.type === "AUDIT_PING") window.__got += 1; }); });
  await rig.sw.evaluate(() => { self.__portCount = activePorts.size; broadcastToSidepanel({ type: "AUDIT_PING" }); });
  await sleep(300);
  console.log("one broadcast: copies over runtime messages", await panel.evaluate(() => window.__got), "| plus one per open port, ports open", await rig.sw.evaluate(() => self.__portCount));
  await panel.close();

  const before = rig.model.calls.length;
  const ask2 = 'Explain and analyze this selected text: "rake"';
  await rig.sw.evaluate((p) => chrome.storage.session.set({ sidekickPendingExternalPrompt: { prompt: p, createdAt: Date.now() } }), ask2);
  const panel2 = await rig.openPanel();
  await site.bringToFront();
  await sleep(4500);
  console.log("PANEL OPENED BY THE MENU: replies", await replies(panel2), "| model calls", rig.model.calls.length - before, "| toasts", await panel2.evaluate(() => window.__toasts));
  console.log("problems", rig.problems, await rig.swErrors());
  await rig.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
