// Real window, real key presses: every way to open Sidekick while its panel is closed. Then the microphone button as a new user meets it.
const { screen } = require("../lib/screen.cjs");
async function main() {
  const s = await screen(); const { rig, sleep } = s;
  const kinds = (n) => JSON.stringify(rig.model.calls.slice(n).map((c) => c.kind));
  const opened = (t) => (t === null ? "DID NOT OPEN" : `opened after ${t} ms`);
  const shut = async () => { s.click(400, 400); s.key("ctrl+shift+space"); await sleep(900); return (await s.panels()).length === 0; };
  try {
    console.log("keys Chrome assigned:", await rig.sw.evaluate(() => chrome.commands.getAll().then((c) => c.map((y) => `${y.name}: ${y.shortcut || "NO KEY"}`).join(", "))));
    await rig.openSite("shop", "/price"); await sleep(600); s.click(400, 400); await sleep(200);
    let n = rig.model.calls.length; s.key("alt+shift+s"); let t = await s.waitPanel(); console.log(`\nAlt+Shift+S (summarize): panel ${opened(t)}, model calls ${(await sleep(2500), kinds(n))}`);
    await shut();
    n = rig.model.calls.length; s.key("ctrl+l"); await sleep(250); s.type("si"); s.key("Tab"); await sleep(350); s.type("what does it cost"); await sleep(300); s.shot("address-bar.png"); s.key("Return"); t = await s.waitPanel();
    console.log(`address bar, "si" then a question: panel ${opened(t)}, model calls ${(await sleep(2500), kinds(n))}`);
    console.log(`panel closes with its key: ${await shut()}`);
    s.click(400, 400); await sleep(200); const t0 = Date.now(); s.key("ctrl+shift+space"); t = await s.waitPanel(); const p = await s.attach(/sidepanel\.html/); let use = null;
    while (Date.now() - t0 < 6000) { if (await p.eval(() => Boolean(document.getElementById("promptInput")?.offsetParent))) { use = Date.now() - t0; break; } await sleep(20); }
    await sleep(1500); console.log(`Ctrl+Shift+Space: panel ${opened(t)}, usable after ${use} ms, cursor already in the box: ${await p.eval(() => document.activeElement?.id === "promptInput")}`);
    console.log(`   questions in the chat after opening it again: ${JSON.stringify(await p.eval(() => [...document.querySelectorAll(".message-row.user .message-content")].map((e) => e.textContent.trim())))}`);
    n = rig.model.calls.length; s.click(400, 400); s.key("alt+shift+s"); await sleep(2500); console.log(`Alt+Shift+S with the panel already open: model calls ${kinds(n)}`);
    await p.eval(() => { window.__toasts = []; document.getElementById("micBtn").click(); }); await sleep(2500); s.shot("mic-first-use.png");
    console.log(`\nmicrophone button, first use: messages ${JSON.stringify(await p.eval(() => window.__toasts))}, recording ${await p.eval(() => document.getElementById("micBtn").classList.contains("recording"))}, permission ${await p.eval(() => navigator.permissions.query({ name: "microphone" }).then((q) => q.state))} (Chrome showed no question)`);
    await rig.sw.evaluate(async () => { for (const t of await chrome.tabs.query({ url: chrome.runtime.getURL("microphone.html") })) await chrome.tabs.remove(t.id); }); await sleep(500); // the tab that asks for the microphone is in front
    p.close(); await shut();
    // Right click on selected text
    s.x("mousemove", 190, 155, "click", "--repeat", 2, "--delay", 60, 1); await sleep(300); s.click(190, 155, 3); await sleep(600); n = rig.model.calls.length; s.click(265, 371); await sleep(600); s.key("Right"); await sleep(150); s.key("Return"); t = await s.waitPanel(); await sleep(2200);
    console.log(`\nright click on a word > Sidekick > Ask: panel ${opened(t)}, model calls ${kinds(n)}`);
  } catch (e) { console.log("FAILED", e.stack.slice(0, 400)); s.shot("failed.png"); } finally { await s.close(); }
}
main().catch((e) => { console.error(e); process.exit(1); });
