// Gemini accepts the question and then sends nothing. How long until the user is told?
const { launch, ask } = require("../lib/rig.cjs");
async function main() {
  const rig = await launch({ brain: () => ({ hang: true }) });
  const panel = await rig.openPanel();
  await rig.openSite("shop", "/");
  const r = await ask(panel, "what does the rake cost?", { timeout: 330000 });
  console.log(`Gemini never replies: user is told after ${(r.ms / 1000).toFixed(0)} s, tries ${rig.model.calls.length}. Message: ${r.text}`);
  await rig.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
