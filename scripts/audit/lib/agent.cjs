// A scripted, competent "model" for the click agent: it reads the element list Sidekick sends and picks targets by label.
const { decision } = require("./model.cjs");

function parseElements(prompt) {
  const block = (prompt.match(/type="INTERACTIVE_ELEMENTS">>>\n([\s\S]*?)\n<<<END_/) || [])[1] || "";
  return block.split("\n").map((line) => {
    const m = line.match(/^(\[[^\]]+\]) ([A-Z_]+)(?: \(in iframe\))?: "(.*?)" \(x: (-?\d+), y: (-?\d+)/);
    return m ? { id: m[1], kind: m[2], label: m[3], x: +m[4], y: +m[5], line } : null;
  }).filter(Boolean);
}
const pageText = (prompt) => (prompt.match(/type="PAGE_TEXT">>>\n([\s\S]*?)\n<<<END_/) || [])[1] || "";
const failure = (prompt) => (prompt.match(/PREVIOUS ACTION FAILURE[^\n]*\n([^\n]*)\nReason: ([^\n]*)/) || []).slice(1, 3).join(" ");

/** steps: array of decisions or functions ({ el, els, text, prompt, failure }) => decision. Repeats the last one. */
function script(steps, { onTurn } = {}) {
  let i = 0;
  const brain = (info) => {
    if (info.kind !== "agent") return null;
    const els = parseElements(info.prompt);
    const el = (label, kind) => els.find((e) => (label instanceof RegExp ? label.test(e.label) : e.label.toLowerCase().includes(String(label).toLowerCase())) && (!kind || e.kind === kind))?.id || "";
    const ctx = { el, els, text: pageText(info.prompt), prompt: info.prompt, failure: failure(info.prompt), i };
    const step = steps[Math.min(i, steps.length - 1)];
    const d = typeof step === "function" ? step(ctx) : step;
    i += 1;
    if (onTurn) onTurn({ ...ctx, d });
    return { text: JSON.stringify(decision(d)) };
  };
  brain.reset = (next) => { i = 0; if (next) steps = next; };
  return brain;
}
module.exports = { script, parseElements, pageText, failure };
