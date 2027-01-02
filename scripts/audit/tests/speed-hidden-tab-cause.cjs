// Which internal message is slow when the task's tab is hidden?
const { launch, sleep, agentState, median } = require("../lib/rig.cjs");
const { script } = require("../lib/agent.cjs");
async function main() {
  const rig = await launch();
  const panel = await rig.openPanel();
  await rig.sw.evaluate(() => {
    self.__msgs = [];
    const real = chrome.tabs.sendMessage.bind(chrome.tabs);
    chrome.tabs.sendMessage = (id, m, ...rest) => {
      const t = performance.now(); const name = m.action || m.type;
      const cb = typeof rest.at(-1) === "function" ? rest.pop() : null;
      const log = () => self.__msgs.push([name, Math.round(performance.now() - t)]);
      if (cb) return real(id, m, ...rest, (r) => { log(); cb(r); });
      const p = real(id, m, ...rest); Promise.resolve(p).then(log, log); return p;
    };
    const cdp = chrome.debugger.sendCommand.bind(chrome.debugger);
    chrome.debugger.sendCommand = (t0, m, p, cb) => { const t = performance.now(); const log = () => self.__msgs.push(["CDP " + m, Math.round(performance.now() - t)]); if (cb) return cdp(t0, m, p, (...r) => { log(); cb(...r); }); const q = cdp(t0, m, p); Promise.resolve(q).then(log, log); return q; };
  });
  const site = await rig.openSite("shop", "/slowclicks");
  const other = await rig.openSite("other", "/two");
  for (const mode of ["in front", "hidden"]) {
    await rig.sw.evaluate(() => { geminiClient.pacer.startTimestamps = []; self.__msgs = []; });
    await site.bringToFront();
    rig.model.brain = script([1, 2, 3].map((n) => ({ el }) => ({ actionType: "CLICK", targetId: el(`Step ${n}`) })).concat([{ actionType: "FINISH", summary: "Done." }]));
    await panel.evaluate(() => chrome.runtime.sendMessage({ type: "START_AGENT_LOOP", prompt: "Press step 1, step 2 and step 3", history: [] }));
    await sleep(200);
    if (mode === "hidden") await other.bringToFront();
    const t0 = Date.now(); let st;
    while (Date.now() - t0 < 20000) { await sleep(50); st = await agentState(rig.sw); if (["COMPLETED", "ERROR", "PAUSED_FOR_USER"].includes(st?.status)) break; }
    const m = await rig.sw.evaluate(() => self.__msgs);
    const by = {}; for (const [k, v] of m) (by[k] ||= []).push(v);
    console.log(`\n${mode}: ${st?.status} in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    for (const [k, v] of Object.entries(by).sort((x, y) => Math.max(...y[1]) - Math.max(...x[1])).slice(0, 7)) console.log(`   ${k}: ${v.length} times, median ${median(v)} ms, longest ${Math.max(...v)} ms`);
    await panel.evaluate(() => chrome.runtime.sendMessage({ type: "STOP_AGENT_LOOP" })); await sleep(300); await site.reload();
  }
  await rig.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
