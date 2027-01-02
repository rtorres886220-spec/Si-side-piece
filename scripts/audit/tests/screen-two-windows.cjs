// Two Chrome windows side by side, real mouse and keyboard. Window 1: a page with the Sidekick panel. Window 2: a news article.
const { screen } = require("../lib/screen.cjs");
const { script } = require("../lib/agent.cjs");
async function main() {
  const s = await screen(); const { rig, sleep } = s;
  const arrange = async (name, x, w) => { const id = s.x("search", "--onlyvisible", "--name", name).split("\n").at(-1); s.x("windowsize", id, w, 880); s.x("windowmove", id, x, 0); await sleep(500); return id; };
  const state = () => rig.sw.evaluate(() => chrome.storage.session.get("sidekickAgentState").then((r) => r.sidekickAgentState));
  const fresh = () => rig.sw.evaluate(() => { geminiClient.pacer.startTimestamps = []; });
  const sent = (n, kind) => rig.model.calls.slice(n).filter((c) => c.kind === kind).map((c) => (/(Slow clicks|Honey bees|Flight to Lisbon|Lisbon)/.exec(c.prompt) || ["?"])[0]);
  try {
    const site = await rig.openSite("shop", "/price"); await arrange("Flight", 0, 880);
    s.x("mousemove", 190, 135, "click", "--repeat", 2, "--delay", 60, 1); await sleep(300); // select a word on the page
    console.log("word selected on the first page:", await site.evaluate(() => getSelection().toString()));
    s.key("ctrl+shift+space"); console.log("panel opens after", await s.waitPanel(), "ms"); await sleep(900);
    const p = await s.attach(/sidepanel\.html/);
    const quote = () => p.eval(() => [...document.querySelectorAll("[id*='quote' i],[id*='selection' i]")].filter((e) => e.offsetParent).map((e) => e.textContent.trim().replace(/\s+/g, " ")).join(" | "));
    console.log("quote shown in the panel:", await quote());
    await site.goto(rig.url("shop", "/slowclicks")); await sleep(900);
    console.log("quote shown after moving to another page:", (await quote()) || "none");
    await rig.sw.evaluate((u) => chrome.windows.create({ url: u, focused: true }), rig.url("news", "/article")); await sleep(1500);
    await arrange("Honey", 890, 505); await arrange("Slow clicks", 0, 880);
    const box = await p.eval(() => { const b = document.getElementById("promptInput").getBoundingClientRect(); return { x: b.x + 60, y: b.y + b.height / 2, w: innerWidth, h: innerHeight }; });
    const IX = 880 - 12 - box.w + box.x, IY = 880 - 13 - box.h + box.y; // the panel sits in the bottom right corner of window 1
    const say = async (t) => { await fresh(); s.click(IX, IY); await sleep(250); s.type(t); await sleep(200); if (await p.eval((x) => document.getElementById("promptInput").value !== x, t)) console.log("   (typing did not reach the box)"); s.key("Return"); };
    const other = async () => { s.click(1150, 600); await sleep(250); };

    await other(); let n = rig.model.calls.length; await say("what is this page?"); await sleep(1800);
    console.log(`\nA. question typed in window 1 right after using window 2: page sent = ${sent(n, "answer")}; the old selection goes along: ${/Lisbon/.test(rig.model.calls.slice(n).find((c) => c.kind === "answer")?.prompt || "")}`);

    const slow = (steps) => { const b = script(steps); return (i) => { if (i.kind === "answer") return { text: JSON.stringify({ needsBrowser: true, answer: "" }) }; const r = b(i); return r ? { ...r, delayMs: 900 } : r; }; };
    const click = (t) => ({ el }) => ({ actionType: "CLICK", targetId: el(t) });
    rig.model.brain = slow([click("Step 1"), click("Step 2"), click("Step 3"), { actionType: "FINISH", summary: "Done." }]);
    n = rig.model.calls.length; const h0 = await site.evaluate(() => innerHeight);
    await say("press step 1, 2 and 3"); await sleep(1400); const h1 = await site.evaluate(() => innerHeight); await other(); s.shot("two-1.png");
    const t0 = Date.now(); let st; while (Date.now() - t0 < 15000) { await sleep(100); st = await state(); if (["COMPLETED", "ERROR", "PAUSED_FOR_USER", "WAITING_APPROVAL"].includes(st?.status)) break; }
    console.log(`B. task in window 1 while I keep using window 2: ${st?.status} ${st?.error || st?.pauseReason || ""}; steps pressed ${JSON.stringify(await site.evaluate(() => window.log || window.hits || window.done || "?"))}; ${((Date.now() - t0) / 1000).toFixed(1)} s; pages the model saw ${[...new Set(sent(n, "agent"))]}; page height ${h0} -> ${h1} px while Chrome's debugging bar shows`);
    s.shot("two-2.png");

    // C. Stop shortcut during a task
    rig.model.brain = slow([click("Step 4"), click("Step 5"), click("Step 6"), { actionType: "FINISH", summary: "Done." }]); await site.reload(); await sleep(400);
    await say("press step 4, 5 and 6"); await sleep(1500); const k = Date.now(); s.key("alt+shift+x"); await sleep(1500); st = await state();
    console.log(`C. Alt+Shift+X during a task: status 1.5 s later ${st?.status} (${Date.now() - k} ms)`);
    await sleep(2500); s.click(IX, IY); await rig.sw.evaluate(() => 1); await p.eval(() => chrome.runtime.sendMessage({ type: "STOP_AGENT_LOOP" })); await sleep(400);

    // D. Panels open in both windows
    await rig.sw.evaluate(() => chrome.windows.getAll({ populate: true }).then((w) => { globalThis.__w2 = w.find((q) => /Honey/.test(q.tabs[0].title)).id; }));
    rig.model.brain = rig.model.defaultBrain; await other(); s.key("ctrl+shift+space"); await s.waitPanel(3000, 2); await sleep(900); s.shot("two-3.png");
    const both = (await s.panels()).length; n = rig.model.calls.length; await say("what does this page say?"); await sleep(2200);
    const texts = []; for (let i = 0; i < both; i++) { const q = await s.attach(/sidepanel\.html/, i); texts.push(await q.eval(() => [...document.querySelectorAll(".message-row.user .message-content")].map((e) => e.textContent.trim()).slice(-2))); q.close(); }
    console.log(`D. a panel in each window (${both} open): page sent ${sent(n, "answer")}; questions shown in each panel ${JSON.stringify(texts)}`);
    const conv = await rig.sw.evaluate(() => chrome.storage.local.get("sidekickConversations").then((r) => (r.sidekickConversations || []).map((c) => c.messages.length))); console.log("   saved chats and their message counts:", JSON.stringify(conv));
    p.close();
  } catch (e) { console.log("FAILED", e.stack.slice(0, 400)); s.shot("two-fail.png"); } finally { await s.close(); }
}
main().catch((e) => { console.error(e); process.exit(1); });
