const { runCommands } = require("../lib/ui.cjs");
runCommands("tier3", [
  { cmd: "/verify the spade costs $42.50", page: "/" },
  { cmd: "/factcheck the rake ships in 5 days" },
  { cmd: "/diff", check: ({ panel }) => panel.evaluate(() => document.getElementById("diffOutputBox")?.textContent) },
  { cmd: "/diff", before: async ({ rig, panel, site }) => {
    await panel.evaluate(() => document.getElementById("saveSnapshotBtn").click());
    await rig.sleep(500);
    await site.evaluate(() => { document.querySelector("p").textContent = "The Oakwood spade costs $55.00 and ships in 9 days."; });
  }, check: ({ panel }) => panel.evaluate(() => document.getElementById("diffOutputBox")?.textContent) },
  { cmd: "/sludge-audit", page: "/checkout" },
  { cmd: "/cancel-helper", page: "/cancel", check: ({ panel }) => panel.evaluate(() => [...document.querySelectorAll(".diagnostic-card")].map((e) => e.textContent.trim().replace(/\s+/g, " ").slice(0, 160))) },
  { cmd: "/watch 10", page: "/" },
  { cmd: "/watch abc" },
  { cmd: "/recipes" },
  { cmd: "/recall spade", check: ({ panel }) => panel.evaluate(() => document.getElementById("memoryResultsList")?.textContent) },
  { cmd: "/bookmarks garden" },
  { cmd: "/history garden" },
  { cmd: "/downloads" },
  { cmd: "/audit", check: ({ panel }) => panel.evaluate(() => document.getElementById("auditModalBody")?.innerText.slice(0, 400)) },
  { cmd: "/stop" }
]).catch((e) => { console.error(e); process.exit(1); });
