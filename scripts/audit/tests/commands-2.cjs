const { runCommands } = require("../lib/ui.cjs");
const finish = (s) => ({ actionType: "FINISH", summary: s });
runCommands("tier2", [
  { cmd: "/click Subscribe", page: "/modal", steps: [({ el }) => ({ actionType: "CLICK", targetId: el("Accept cookies") }), ({ el }) => ({ actionType: "CLICK", targetId: el("Subscribe") }), finish("Clicked Subscribe.")], check: ({ site }) => site.evaluate(() => `clicked=${window.clicked} cookies=${window.cookies}`), timeout: 20000 },
  { cmd: "/fill Full name = Ana Silva", page: "/form", steps: [({ el }) => ({ actionType: "TYPE", targetId: el("Full name"), value: "Ana Silva" }), finish("Filled it.")], check: ({ site }) => site.evaluate(() => `value=${document.getElementById("fullname").value}`), timeout: 20000 },
  { cmd: "/hover Create account", steps: [({ el }) => ({ actionType: "HOVER", targetId: el("Create account") }), finish("Hovered.")], timeout: 20000 },
  { cmd: "/key Tab", page: "/form", check: ({ site }) => site.evaluate(() => `focus=${document.activeElement?.id || document.activeElement?.tagName}`) },
  { cmd: "/key Ctrl+A", before: ({ site }) => site.focus("#city"), check: ({ site }) => site.evaluate(() => `selected=${document.activeElement.selectionEnd - document.activeElement.selectionStart} of ${document.activeElement.value.length}`) },
  { cmd: "/scroll down", page: "/article", check: ({ site }) => site.evaluate(() => `y=${Math.round(scrollY)}`) },
  { cmd: "/scroll bottom", check: ({ site }) => site.evaluate(() => `y=${Math.round(scrollY)} max=${document.documentElement.scrollHeight - innerHeight}`) },
  { cmd: "/scroll top", check: ({ site }) => site.evaluate(() => `y=${Math.round(scrollY)}`) },
  { cmd: "/extract table", page: "/table" },
  { cmd: "/extract json" },
  { cmd: "/extract links", page: "/links" },
  { cmd: "/extract table", page: "/form" },
  { cmd: "/compare-tabs price of the spade", page: "/", before: async ({ rig, site }) => { await rig.openSite("other", "/two"); await site.bringToFront(); } },
  { cmd: "/paginate 3", page: "/table", timeout: 20000 },
  { cmd: "/speak", timeout: 6000 }
]).catch((e) => { console.error(e); process.exit(1); });
