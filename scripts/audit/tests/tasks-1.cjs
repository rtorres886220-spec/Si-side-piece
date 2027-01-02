const { runTasks, finish } = require("../lib/task.cjs");
// The model is allowed to know which box is which (as if it saw the screenshot), by position in the list.
const nth = (els, kind, n) => els.filter((e) => e.kind === kind)[n]?.id || "";
const sent = ({ site }) => site.evaluate(() => JSON.stringify(window.sent || { notSubmitted: true, city: document.getElementById("city")?.value, qty: document.getElementById("qty")?.value, name: document.getElementById("fullname")?.value, date: document.getElementById("date")?.value }));
runTasks([
  { name: "fill the signup form (empty and prefilled fields), then submit", page: "/form", prompt: "Sign me up as Ana Silva in Porto, Portugal, quantity 3, pro plan", timeout: 60000,
    steps: [
      ({ els }) => ({ actionType: "TYPE", targetId: nth(els, "INPUT", 0), value: "Ana Silva" }),
      ({ els }) => ({ actionType: "TYPE", targetId: nth(els, "INPUT", 1), value: "Porto" }),
      ({ els }) => ({ actionType: "SELECT", targetId: nth(els, "SELECT", 0), value: "Portugal" }),
      ({ els }) => ({ actionType: "TYPE", targetId: nth(els, "INPUT", 3), value: "3" }),
      ({ el }) => ({ actionType: "CLICK", targetId: el("Pro", "RADIO") }),
      ({ el }) => ({ actionType: "CLICK", targetId: el("Create account") }),
      finish("Account created.")
    ], check: sent },
  { name: "type a delivery date", page: "/form", prompt: "Set the delivery date to 2027-02-14",
    steps: [({ els }) => ({ actionType: "TYPE", targetId: nth(els, "INPUT", 2), value: "2027-02-14" }), finish("Date set.")],
    check: ({ site }) => site.evaluate(() => `date field = "${document.getElementById("date").value}" (want 2027-02-14)`) },
  { name: "write in a rich text box (like Gmail or Slack)", page: "/form", prompt: "Write Hello there in the About you box",
    steps: [({ els, el }) => ({ actionType: "TYPE", targetId: el("About you") || "", value: "Hello there" }), finish("Written.")],
    check: ({ site, turns }) => site.evaluate((listed) => `box = "${document.getElementById("bio").textContent}" (want "Hello there"); box offered to the model: ${listed}`, turns[0]?.els.some((e) => /About you/.test(e.line))) },
  { name: "search from a box that already has words in it", page: "/search", prompt: "Search the catalog for blue kettle",
    steps: [({ el }) => ({ actionType: "TYPE", targetId: el("Search", "INPUT"), value: "blue kettle", pressEnter: true }), finish("Here are the results.")],
    check: ({ site }) => site.evaluate(() => document.getElementById("r") ? `searched for "${document.getElementById("r").textContent}" (want "blue kettle")` : `box = "${document.getElementById("q")?.value}", no search ran`) }
]).catch((e) => { console.error(e); process.exit(1); });
