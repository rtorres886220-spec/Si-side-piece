// Accessibility and narrow widths: axe-core on each screen, keyboard reach, cut-off content at 320 and 380 px.
const fs = require("fs");
const { launch, sleep, ask, OUT, axeSource } = require("../lib/rig.cjs");
const AXE = axeSource();
async function main() {
  const rig = await launch({ viewport: { width: 380, height: 760 } });
  rig.model.brain = (i) => i.kind === "answer" ? { text: JSON.stringify({ needsBrowser: false, answer: "## Prices\n\n**Spade** costs $42.50.\n\n- ships in 2 days\n- blue only\n\n| Item | Price |\n|---|---|\n| Spade | $42.50 |\n| Rake | $18.00 |\n\n```js\nconst longLine = 'a very long line of code that will not fit in a narrow side panel at all';\n```\n\nhttps://example.test/a/very/long/address/that/does/not/break/anywhere/because/it/has/no/spaces/at/all", citations: [{ quote: "The Oakwood spade costs $42.50", label: "price" }] }) } : null;
  const panel = await rig.openPanel();
  await rig.openSite("shop", "/");
  await ask(panel, "what do the tools cost?");
  const tally = new Map();
  const check = async (name) => {
    const r = await panel.evaluate(AXE + `; axe.run(document, { resultTypes: ["violations"] }).then((r) => r.violations.map((v) => ({ id: v.id, impact: v.impact, n: v.nodes.length, eg: v.nodes[0].target.join(" ").slice(0, 70), why: (v.nodes[0].any[0]?.message || v.nodes[0].all[0]?.message || "").slice(0, 130) })))`);
    for (const v of r) { const k = `${v.impact} ${v.id}`; const t = tally.get(k) || { n: 0, where: [], eg: v.eg, why: v.why }; t.n += v.n; t.where.push(name); tally.set(k, t); }
  };
  await check("chat");
  await panel.screenshot({ path: OUT + "w380-chat.png" });
  for (const [name, btn] of [["settings", "settingsBtn"], ["history", "historyBtn"], ["workflows", "workflowsBtn"], ["doctor", "doctorBtn"], ["help", "helpBtn"]]) {
    await panel.evaluate((id) => { document.querySelectorAll('[id$="Drawer"],[id$="Modal"]').forEach((e) => e.classList.add("hidden")); document.getElementById(id).click(); }, btn);
    await sleep(400); await check(name);
  }
  console.log("accessibility problems found by axe-core:");
  for (const [k, v] of [...tally].sort((a, b) => b[1].n - a[1].n)) console.log(`   ${k}: ${v.n} places (${[...new Set(v.where)].join(", ")}), e.g. ${v.eg} — ${v.why}`);
  await panel.evaluate(() => document.querySelectorAll('[id$="Drawer"],[id$="Modal"]').forEach((e) => e.classList.add("hidden")));
  // Can the keyboard reach old chats and citations?
  const reach = await panel.evaluate(() => { const rows = [...document.querySelectorAll("#historyList > *")]; return { historyRows: rows.length, reachable: rows.filter((r) => r.tabIndex >= 0 || r.querySelector("button,a")).length, deleteOne: rows.some((r) => r.querySelector("button")) }; });
  console.log(`history list: ${reach.historyRows} chats, reachable by keyboard ${reach.reachable}, can delete one chat: ${reach.deleteOne}`);
  // Focus goes into a drawer when it opens, and back when it closes?
  await panel.focus("#settingsBtn"); await panel.keyboard.press("Enter"); await sleep(350);
  const inside = await panel.evaluate(() => Boolean(document.activeElement?.closest("#settingsDrawer")));
  await panel.keyboard.press("Escape"); await sleep(250);
  console.log(`keyboard: focus moves into Settings ${inside}; after Escape focus is on ${await panel.evaluate(() => document.activeElement?.id || document.activeElement?.tagName)}`);
  for (const w of [320, 300]) {
    await panel.setViewportSize({ width: w, height: 700 }); await sleep(250);
    const cut = await panel.evaluate(() => [...document.querySelectorAll("#sidekickPanel *")].filter((e) => { const r = e.getBoundingClientRect(); return e.offsetParent && r.width > 0 && (r.right > innerWidth + 1 || r.left < -1) && !e.closest(".diorama-backdrop, .md pre, .md-table"); }).map((e) => e.id || String(e.className).slice(0, 40) || e.tagName).slice(0, 8));
    await panel.screenshot({ path: `${OUT}w${w}-chat.png` });
    console.log(`at ${w} px wide, cut off: ${JSON.stringify(cut)}`);
  }
  await rig.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
