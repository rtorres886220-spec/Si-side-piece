// Composer and everyday controls: history, new chat, settings round trip, attachments, rename, first-run setup, diagnostics chat.
const fs = require("fs");
const { launch, sleep, ask, replies, KEY, OUT } = require("../lib/rig.cjs");
async function main() {
  const rig = await launch({ viewport: { width: 380, height: 760 } });
  const panel = await rig.openPanel();
  const dir = rig.dir;
  await rig.openSite("shop", "/");
  const toasts = () => panel.evaluate(() => window.__toasts.splice(0).join(" / "));
  const last = async () => (await replies(panel)).at(-1);
  // History and new chat
  await ask(panel, "first chat question"); await panel.evaluate(() => document.getElementById("newChatBtn").click()); await sleep(200);
  await ask(panel, "second chat question");
  await panel.evaluate(() => document.getElementById("historyBtn").click()); await sleep(250);
  console.log("history shows:", await panel.evaluate(() => [...document.querySelectorAll("#historyList > *")].map((e) => e.innerText.replace(/\s+/g, " "))));
  await panel.evaluate(() => [...document.querySelectorAll("#historyList > *")].at(-1).querySelector("button").click()); await sleep(300);
  console.log("opening the older chat shows:", await panel.evaluate(() => [...document.querySelectorAll(".message-row")].map((e) => e.innerText.slice(0, 60).replace(/\s+/g, " "))));
  // Does a follow-up keep the earlier turns?
  await ask(panel, "and a follow up"); console.log("follow-up sends earlier turns:", rig.model.calls.at(-1).turns > 1 || /first chat question/.test(rig.model.calls.at(-1).prompt));
  // Settings round trip
  await panel.evaluate(() => document.getElementById("settingsBtn").click()); await sleep(300);
  await panel.evaluate(() => { modelSelect.value = "gemini-helium"; modelSelect.dispatchEvent(new Event("change", { bubbles: true })); verifyWebToggle.click(); document.getElementById("saveSettingsBtn").click(); }); await sleep(900);
  await panel.reload(); await sleep(600);
  await panel.evaluate(() => document.getElementById("settingsBtn").click()); await sleep(300);
  console.log("settings kept after reload:", await panel.evaluate(() => ({ model: modelSelect.value, web: verifyWebToggle.checked, key: document.getElementById("apiKeyInput").value.length > 10 })));
  await panel.evaluate(() => document.getElementById("closeSettingsBtn").click());
  await ask(panel, "which model?"); console.log("model used after the change:", rig.model.calls.at(-1).model);
  await panel.evaluate(() => { document.getElementById("apiKeyInput").value = "not-a-key"; document.getElementById("saveSettingsBtn").click(); }); await sleep(900);
  console.log("saving a wrong key:", await toasts(), "| stored:", await rig.sw.evaluate(() => chrome.storage.local.get("gemini_sidekick_api_key").then((r) => r.gemini_sidekick_api_key.slice(0, 9))));
  await rig.sw.evaluate((k) => chrome.storage.local.set({ gemini_sidekick_api_key: k, gemini_sidekick_model: "gemini-3.5-flash-lite" }), KEY);
  // Attachments
  const files = { "notes.txt": "The gate code is 4417.\nBring boots.", "data.csv": "name,price\nspade,42.50\n", "page.html": "<h1>Hi</h1><script>window.__xss=1</script><p>Order 5521</p>", "empty.txt": "", "big.txt": "line of text that repeats\n".repeat(500000), "fake.pdf": "not really a pdf", "pic.png": Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"), "virus.exe": "MZ" };
  for (const [name, body] of Object.entries(files)) {
    fs.writeFileSync(`${dir}/${name}`, body); await toasts();
    await rig.sw.evaluate(() => { geminiClient.pacer.startTimestamps = []; });
    const t = Date.now();
    await panel.setInputFiles("#fileUploadInput", `${dir}/${name}`); await sleep(500);
    const t1 = await toasts();
    const n = rig.model.calls.length;
    const r = await ask(panel, "what does the file say?", { timeout: 7000 });
    const c = rig.model.calls.at(-1);
    console.log(`attach ${name} (${Math.round(fs.statSync(`${dir}/${name}`).size / 1024)} KB): ${t1 || "-"}; calls ${rig.model.calls.length - n}${rig.model.calls.length > n ? ` (${c.kind}, ${Math.round(c.textChars / 1024)} KB text, ${Math.round(c.imageChars / 1024)} KB image)` : ""}; reply ${r.text?.slice(0, 110)}; ${Date.now() - t} ms`);
    await panel.evaluate(() => document.getElementById("clearAttachmentBtn")?.click());
  }
  // Rename, slash menu by keyboard, diagnostics chat without a server
  await panel.evaluate(() => document.getElementById("wordmarkWrapper").click()); await sleep(150);
  await panel.fill("#renameInput", "Bernard <b>x</b>"); await panel.keyboard.press("Enter"); await sleep(250);
  console.log("renamed to:", await panel.evaluate(() => document.getElementById("wordmarkWrapper").innerText), "| toasts:", await toasts());
  await panel.focus("#promptInput"); await panel.keyboard.type("/su"); await sleep(250);
  console.log("slash menu for /su:", await panel.evaluate(() => [...document.querySelectorAll("#slashMenu .slash-item-name")].map((e) => e.textContent)));
  await panel.keyboard.press("Enter"); await sleep(900); console.log("   Enter picks it:", await panel.evaluate(() => document.getElementById("promptInput").value), "|", (await last())?.slice(0, 80));
  await panel.evaluate(() => { document.getElementById("promptInput").value = ""; document.getElementById("doctorBtn").click(); }); await sleep(300);
  await panel.evaluate(() => document.getElementById("doctorOpenCopilotBtn").click()); await sleep(900);
  await panel.evaluate(() => { const i = document.getElementById("diagnosticInput"); i.value = "why is it broken?"; document.getElementById("diagnosticSendBtn").click(); i.closest("form")?.requestSubmit?.(); }); await sleep(1800);
  console.log("diagnostics chat (no server running):", await panel.evaluate(() => document.getElementById("diagnosticOverlay").innerText.replace(/\s+/g, " ").slice(-330)));
  await panel.screenshot({ path: OUT + "diag.png" });
  console.log("problems", JSON.stringify(rig.problems.slice(0, 6)), JSON.stringify(await rig.swErrors()));
  await rig.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
