// Real window: Chrome's debugging bar, Esc on the page, closing the panel during a task and during an answer, optional permissions.
const { screen } = require("../lib/screen.cjs");
const { script } = require("../lib/agent.cjs");
async function main() {
  const s = await screen(); const { rig, sleep } = s;
  const state = () => rig.sw.evaluate(() => chrome.storage.session.get("sidekickAgentState").then((r) => r.sidekickAgentState));
  const fresh = () => rig.sw.evaluate(() => { geminiClient.pacer.startTimestamps = []; });
  const end = async (ms = 9000, list = ["COMPLETED", "ERROR", "PAUSED_FOR_USER", "WAITING_APPROVAL", "STOPPED"]) => { const t = Date.now(); let st; while (Date.now() - t < ms) { await sleep(80); st = await state(); if (Date.now() - t > 600 && list.includes(st?.status)) break; } return st; };
  const slow = (steps, delayMs = 900) => { const b = script(steps); return (i) => { if (i.kind === "answer") return { text: JSON.stringify({ needsBrowser: true, answer: "" }) }; const r = b(i); return r ? { ...r, delayMs } : r; }; };
  const click = (t) => ({ el }) => ({ actionType: "CLICK", targetId: el(t) });
  const say = (p, t) => p.eval((x) => { const i = document.getElementById("promptInput"); i.value = x; i.closest("form").requestSubmit(); }, t);
  try {
    // 1. Chrome's yellow debugging bar appears at the first step. Buttons glued to the bottom of the page move up by its height.
    const site = await rig.openSite("shop", "/bottombar"); await sleep(400); s.click(400, 400); await sleep(200);
    s.key("ctrl+shift+space"); await s.waitPanel(); await sleep(900); let p = await s.attach(/sidepanel\.html/);
    for (const [round, delay] of [["first try", 0], ["second try", 0], ["model takes 0.9 s", 900]]) {
      await site.evaluate(() => { window.hits = []; }); await sleep(1200); await fresh();
      rig.model.brain = slow([click("Mark as read"), { actionType: "FINISH", summary: "Done." }], delay);
      await say(p, "press Mark as read"); const st = await end(); console.log(`debugging bar, ${round}: asked for "Mark as read", page got ${JSON.stringify(await site.evaluate(() => window.hits))}, ${st?.status}`);
      await p.eval(() => chrome.runtime.sendMessage({ type: "STOP_AGENT_LOOP" })); await sleep(900);
    }
    // 2. Esc while looking at the page
    await site.goto(rig.url("shop", "/slowclicks")); await sleep(500);
    const six = [1, 2, 3, 4, 5, 6].map((n) => click(`Step ${n}`));
    rig.model.brain = slow([...six, { actionType: "FINISH", summary: "Done." }]); await fresh(); await say(p, "press all steps"); await sleep(1600);
    s.click(500, 600); await sleep(150); const h = (await site.evaluate(() => window.hits || [])).length; s.key("Escape"); await sleep(2600);
    let st = await state(); console.log(`\nEsc pressed on the page during a task: status ${st?.status}, steps before ${h}, 2.6 s later ${(await site.evaluate(() => window.hits || [])).length}`);
    await p.eval(() => { document.getElementById("promptInput").focus(); }); await p.eval(() => chrome.runtime.sendMessage({ type: "STOP_AGENT_LOOP" })); await sleep(700);
    // 3. Close the panel during a task, open it again later
    await site.reload(); await sleep(500); rig.model.brain = slow([...six, { actionType: "FINISH", summary: "All six pressed." }]); await fresh(); await say(p, "press all steps"); await sleep(1500); p.close();
    s.key("ctrl+shift+space"); await sleep(900); const closed = (await s.panels()).length === 0; const a = (await site.evaluate(() => window.hits || [])).length; st = await end(12000);
    console.log(`panel closed during a task (closed: ${closed}): steps then ${a}, at the end ${(await site.evaluate(() => window.hits || [])).length}, ${st?.status} ${st?.error || ""}`);
    s.click(500, 600); s.key("ctrl+shift+space"); await s.waitPanel(); await sleep(1500); p = await s.attach(/sidepanel\.html/);
    console.log(`   after opening it again the chat shows: ${JSON.stringify(await p.eval(() => [...document.querySelectorAll(".message-row .message-content, .diagnostic-card")].map((e) => e.textContent.trim().replace(/\s+/g, " ").slice(0, 80))))}`);
    s.shot("win2-reopen.png");
    // 4. Close the panel while an answer is being written
    rig.model.brain = () => ({ text: JSON.stringify({ needsBrowser: false, answer: "The long answer.", citations: [] }), delayMs: 2500 }); await fresh(); const n = rig.model.calls.length;
    await say(p, "tell me about this page"); await sleep(700); p.close(); s.click(500, 600); s.key("ctrl+shift+space"); await sleep(3500); s.key("ctrl+shift+space"); await s.waitPanel(); await sleep(1500); p = await s.attach(/sidepanel\.html/);
    console.log(`panel closed while an answer is coming: calls ${rig.model.calls.length - n}, cut off ${rig.model.calls.at(-1).aborted}; saved chats ${JSON.stringify(await rig.sw.evaluate(() => chrome.storage.local.get("sidekickConversations").then((r) => (r.sidekickConversations || []).map((c) => c.messages.slice(-2).map((m) => `${m.role}: ${String(m.content || m.text || "").slice(0, 40)}`)))))}`);
    // 5. Optional permissions
    rig.model.brain = rig.model.defaultBrain; await fresh();
    await say(p, "/bookmarks garden"); await sleep(900); console.log(`\n/bookmarks before allowing it: ${JSON.stringify((await s.last(p)).slice(0, 120))} / ${JSON.stringify(await p.eval(() => window.__toasts.splice(0)))}`);
    await p.eval(() => document.querySelector('[data-perm="bookmarks"]').click()); await sleep(1200); s.shot("win2-perm.png");
    s.key("Tab"); await sleep(100); s.key("Return"); await sleep(900); let ok = await rig.sw.evaluate(() => chrome.permissions.contains({ permissions: ["bookmarks"] }));
    console.log(`   Chrome's question answered with the keyboard: allowed ${ok}; caption ${JSON.stringify(await p.eval(() => document.getElementById("permStatusCaption").textContent))}`);
    p.close();
  } catch (e) { console.log("FAILED", e.stack.slice(0, 500)); s.shot("win2-fail.png"); } finally { await s.close(); }
}
main().catch((e) => { console.error(e); process.exit(1); });
