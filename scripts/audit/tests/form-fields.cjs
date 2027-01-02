// What does the click agent's model get told about an ordinary form? And how many calls does a one-step task take?
const { launch, waitAgent, ask, sleep } = require("../lib/rig.cjs");
const { script, parseElements } = require("../lib/agent.cjs");

async function main() {
  const turns = [];
  const brain = script([{ actionType: "FINISH", summary: "Done." }], { onTurn: (t) => turns.push(t) });
  const rig = await launch({ brain: (i) => brain(i) });
  const panel = await rig.openPanel();
  await rig.openSite("shop", "/form");
  await ask(panel, "/fill Full name = Ana Silva", { timeout: 20000 });
  await waitAgent(rig);
  const call = rig.model.calls.find((c) => c.kind === "agent");
  console.log("ELEMENT LIST THE MODEL GETS FOR THE SIGNUP FORM:");
  console.log((call.prompt.match(/type="INTERACTIVE_ELEMENTS">>>\n([\s\S]*?)\n<<<END_/) || [])[1]);
  const fields = parseElements(call.prompt).filter((e) => /INPUT|SELECT|TEXTAREA/i.test(e.kind));
  console.log(`\nfields listed: ${fields.length}, without any name: ${fields.filter((f) => !f.label).length}`);
  console.log("calls for a task whose model says FINISH at once:", rig.model.calls.map((c) => c.kind).join(", "));
  console.log("what Sidekick told the model after FINISH:", turns.slice(1).map((t) => t.failure));
  const st = await rig.sw.evaluate(() => chrome.storage.session.get("sidekickAgentState").then((r) => r.sidekickAgentState));
  console.log("final:", st.status, "|", st.resultSummary);
  await rig.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
