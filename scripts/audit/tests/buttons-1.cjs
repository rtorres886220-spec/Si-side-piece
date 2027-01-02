// Every drawer and every button in the panel, pressed once in a clean state. Reports errors, silent buttons and layout trouble.
const { launch, sleep, ask, OUT } = require("../lib/rig.cjs");
async function main() {
  const rig = await launch({ viewport: { width: 380, height: 760 } });
  const panel = await rig.openPanel();
  await rig.openSite("shop", "/form");
  await ask(panel, "what is this page?");
  const snap = () => panel.evaluate(() => JSON.stringify({ t: document.body.innerText.length, v: [...document.querySelectorAll("*")].filter((e) => e.offsetParent || getComputedStyle(e).position === "fixed").length, f: document.activeElement?.id, c: [...document.querySelectorAll("input,select")].map((i) => i.value + i.checked + i.type).join("|"), to: window.__toasts.length, cl: document.body.innerHTML.length }));
  const openers = { main: null, tabs: "groupBadgeBtn", history: "historyBtn", settings: "settingsBtn", workflows: "workflowsBtn", doctor: "doctorBtn", help: "helpBtn" };
  const boxes = { main: "body", tabs: "#tabGroupDrawer", history: "#historyDrawer", settings: "#settingsDrawer", workflows: "#workflowsDrawer", doctor: "#doctorDrawer", help: "#helpModal" };
  const closeAll = () => panel.evaluate(() => document.querySelectorAll('[id$="Drawer"],[id$="Modal"],[id$="Overlay"]').forEach((e) => e.classList.add("hidden")));
  panel.on("dialog", (d) => d.accept().catch(() => {}));
  for (const [area, opener] of Object.entries(openers)) {
    if (area === "main") continue;
    await closeAll();
    const t0 = Date.now();
    await panel.evaluate((id) => document.getElementById(id).click(), opener);
    await sleep(500);
    const shown = await panel.evaluate((s) => !document.querySelector(s).classList.contains("hidden"), boxes[area]);
    await panel.screenshot({ path: `${OUT}drawer-${area}.png` });
    const wide = await panel.evaluate((s) => [...document.querySelectorAll(s + " *")].filter((e) => e.offsetParent && e.getBoundingClientRect().right > innerWidth + 1).slice(0, 4).map((e) => (e.id || e.className || e.tagName).toString().slice(0, 50)), boxes[area]);
    await panel.keyboard.press("Escape"); await sleep(200);
    const closed = await panel.evaluate((s) => document.querySelector(s).classList.contains("hidden"), boxes[area]);
    console.log(`\n${area}: opens ${shown}, Escape closes it ${closed}, wider than the panel: ${JSON.stringify(wide)}`);
    const ids = await panel.evaluate((s) => [...document.querySelectorAll(s + " button, " + s + " [role=button]")].map((b, i) => { b.dataset.k = b.id || `${s}-${i}`; return [b.dataset.k, (b.textContent.trim() || b.title || b.getAttribute("aria-label") || "NO NAME").replace(/\s+/g, " ").slice(0, 40)]; }), boxes[area]);
    for (const [k, name] of ids) {
      if (/^close/i.test(k) || /clearAllHistory/.test(k)) continue;
      await closeAll();
      await panel.evaluate((id) => document.getElementById(id).click(), opener);
      await sleep(120);
      await panel.evaluate(([s, kk]) => { const m = kk.startsWith(s + "-") && kk.slice(s.length + 1); if (m) { const b = document.querySelectorAll(s + " button, " + s + " [role=button]")[m]; if (b) b.dataset.k = kk; } }, [boxes[area], k]); // lists are drawn anew each time
      const tab = await panel.evaluate((kk) => { const b = document.querySelector(`[data-k="${CSS.escape(kk)}"]`); if (!b) return "gone"; const pane = b.closest("[data-wf-pane], .wf-pane, [id^='wfPane']"); const tabs = [...document.querySelectorAll("[data-wf-tab]")]; for (const t of tabs) { if (b.offsetParent) break; t.click(); } return b.offsetParent ? "ok" : "hidden"; }, k);
      if (tab !== "ok") { console.log(`   ${name} [${k}]: ${tab} in this state`); continue; }
      const p0 = rig.problems.length, b = await snap();
      await panel.evaluate((kk) => document.querySelector(`[data-k="${CSS.escape(kk)}"]`).click(), k);
      await sleep(700);
      const a = await snap(), toast = await panel.evaluate(() => window.__toasts.splice(0).join(" / "));
      const probs = [...rig.problems.slice(p0), ...await rig.swErrors()];
      if (a === b && !toast) console.log(`   ${name} [${k}]: NOTHING VISIBLE HAPPENS`);
      else if (probs.length) console.log(`   ${name} [${k}]: ERROR ${probs.join(" ; ").slice(0, 200)} | toast: ${toast}`);
      else console.log(`   ${name} [${k}]: ok${toast ? ` (${toast.slice(0, 120)})` : ""}`);
    }
  }
  await rig.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
