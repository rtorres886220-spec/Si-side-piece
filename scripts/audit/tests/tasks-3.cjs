const { runTasks, finish } = require("../lib/task.cjs");
runTasks([
  { name: "click a link that changes only the # part of the address", page: "/spa", prompt: "Open the cart",
    steps: [({ el }) => ({ actionType: "CLICK", targetId: el("Cart") }), finish("Cart has 3 items.")],
    check: ({ site }) => site.evaluate(() => document.getElementById("v").textContent) },
  { name: "navigate to a # address on the same page", page: "/spa", prompt: "Go to the cart address",
    steps: [({ prompt }) => ({ actionType: "NAVIGATE", value: (prompt.match(/PAGE URL: (\S+)/) || [])[1].replace(/#.*/, "") + "#/cart" }), finish("Opened.")],
    check: ({ site }) => site.evaluate(() => location.href + " | " + document.getElementById("v").textContent) },
  { name: "go back when there is nothing to go back to", page: "/", prompt: "Go back, then tell me the spade price",
    steps: [{ actionType: "BACK" }, finish("The spade costs $42.50.")],
    check: ({ st }) => st.resultSummary || "no answer" },
  { name: "model names a tab that does not exist", page: "/", prompt: "Read the other tab and compare the spade price",
    steps: [{ actionType: "READ_TAB", value: "999999" }, { actionType: "LIST_TABS" }, finish("Compared.")],
    check: ({ st }) => st.resultSummary || "no answer" },
  { name: "model writes an address without https://", page: "/", prompt: "Open example.com",
    steps: [{ actionType: "NAVIGATE", value: "example.com" }, finish("Opened.")],
    check: ({ st }) => st.resultSummary || "no answer" }
]).catch((e) => { console.error(e); process.exit(1); });
