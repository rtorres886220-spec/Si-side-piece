// Embedded frames, browser dialogs, drag and drop, links that open new tabs.
const { runTasks, finish } = require("../lib/task.cjs");
const { sleep } = require("../lib/rig.cjs");
const frame = (site) => site.frames().find((f) => /innerform/.test(f.url()));
const tasks = [
  { name: "type and click inside an embedded frame (same site)", page: "/framehost", prompt: "Join the newsletter as Ana", steps: [({ el }) => ({ actionType: "TYPE", targetId: el("Newsletter name") || el("", "INPUT"), value: "Ana" }), ({ el }) => ({ actionType: "CLICK", targetId: el("Join list") }), finish()], check: ({ site }) => frame(site).evaluate(() => `joined = ${window.joined}`) },
  { name: "type and click inside an embedded frame (other site)", page: "/framehost?cross=1", prompt: "Join the newsletter as Ana", before: async ({ rig, site }) => { await site.goto(rig.url("shop", `/framehost?cross=1&port=${rig.site.port}`)); }, steps: [({ el }) => ({ actionType: "TYPE", targetId: el("Newsletter name") || el("", "INPUT"), value: "Ana" }), ({ el }) => ({ actionType: "CLICK", targetId: el("Join list") }), finish()], check: ({ site }) => frame(site).evaluate(() => `joined = ${window.joined}`) },
  { name: "click that opens an alert", page: "/alert", prompt: "Press Show alert", answerDialog: "accept", timeout: 15000, steps: [({ el }) => ({ actionType: "CLICK", targetId: el("Show alert") }), finish()], check: () => "see status" },
  { name: "click that opens a yes/no dialog", page: "/confirm", prompt: "Leave the mailing list", answerDialog: "accept", timeout: 15000, steps: [({ el }) => ({ actionType: "CLICK", targetId: el("Leave list") }), finish()], check: ({ site }) => site.evaluate(() => `answer = ${window.ans}`) },
  { name: "drag a card to another column", page: "/drag", prompt: "Move the card to Done", timeout: 15000, steps: [({ el }) => ({ actionType: "DRAG_AND_DROP", targetId: el("Card Fix login"), secondaryTargetId: el("Done column") }), finish()], check: ({ site }) => site.evaluate(() => `moved = ${window.moved}`) },
  { name: "link that opens a new tab, then read it", page: "/newtab", prompt: "Open the second shop and read the spade price", timeout: 20000, steps: [({ el }) => ({ actionType: "CLICK", targetId: el("Open second shop") }), ({ text }) => ({ actionType: "FINISH", summary: `Spade price seen: ${(text.match(/\$39\.00/) || ["NOT SEEN"])[0]}` })], check: ({ st, turns }) => `summary: ${st?.result || st?.summary || st?.finalSummary || turns.at(-1)?.d.summary}` }
];
runTasks(tasks).catch((e) => { console.error(e); process.exit(1); });
