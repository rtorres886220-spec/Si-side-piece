// What one click-agent step costs inside Sidekick: waiting, saving, sending.
const { launch, median, sleep, agentState } = require("../lib/rig.cjs");
const { script } = require("../lib/agent.cjs");
async function main() {
  let brain = () => null;
  const rig = await launch({ brain: (i) => brain(i) });
  const panel = await rig.openPanel();
  await rig.sw.evaluate(() => {
    self.__io = { session: [0, 0], local: [0, 0], broadcasts: 0, shots: [] };
    for (const area of ["session", "local"]) { const real = chrome.storage[area].set.bind(chrome.storage[area]); chrome.storage[area].set = (x, ...r) => { self.__io[area][0]++; self.__io[area][1] += JSON.stringify(x).length; return real(x, ...r); }; }
    const s = chrome.runtime.sendMessage.bind(chrome.runtime); chrome.runtime.sendMessage = (...a) => { self.__io.broadcasts++; return s(...a); };
  });
  const run = async (label, page, steps, prompt) => {
    await rig.sw.evaluate(() => { geminiClient.pacer.startTimestamps = []; self.__io.session = [0, 0]; self.__io.local = [0, 0]; self.__io.broadcasts = 0; });
    brain = script(steps);
    const pg = await rig.openSite("shop", page);
    const n0 = rig.model.calls.length, t0 = Date.now();
    await panel.evaluate((p) => chrome.runtime.sendMessage({ type: "START_AGENT_LOOP", prompt: p, history: [] }), prompt);
    let st; while (Date.now() - t0 < 45000) { await sleep(50); st = await agentState(rig.sw); if (["COMPLETED", "ERROR", "PAUSED_FOR_USER", "WAITING_APPROVAL"].includes(st?.status) && st.startTime >= t0 - 100) break; }
    const calls = rig.model.calls.slice(n0);
    const gaps = calls.slice(1).map((c, i) => c.t - calls[i].end);
    const io = await rig.sw.evaluate(() => self.__io);
    const k = calls.length;
    console.log(`${label}: ${st.status}, ${k} model calls, Sidekick's own time per step ${median(gaps)} ms (max ${Math.max(...gaps)}), first call after ${calls[0].t - t0} ms`);
    console.log(`   per step: ${(io.session[0] / k).toFixed(1)} session saves (${Math.round(io.session[1] / k / 1024)} KB), ${(io.local[0] / k).toFixed(1)} disk saves (${Math.round(io.local[1] / k / 1024)} KB), ${(io.broadcasts / k).toFixed(1)} messages to the panel; text sent ${Math.round(median(calls.map((c) => c.textChars)) / 4)} tokens, screenshots on ${calls.filter((c) => c.imageChars).length} of ${k} calls (${Math.round(median(calls.filter((c) => c.imageChars).map((c) => c.imageChars)) * 0.75 / 1024)} KB each)`);
    await pg.close();
  };
  const nth = (els, kind, n) => els.filter((e) => e.kind === kind)[n]?.id || "";
  const type = (n, v) => ({ els }) => ({ actionType: "TYPE", targetId: nth(els, "INPUT", n), value: v });
  await run("6-step form", "/form", [type(0, "Ana"), type(1, "x"), type(2, "2027-02-14"), type(3, "1"), ({ el }) => ({ actionType: "CLICK", targetId: el("Pro", "RADIO") }), ({ el }) => ({ actionType: "CLICK", targetId: el("Send me news") }), { actionType: "FINISH", summary: "Done." }], "Fill the form");
  await run("3 clicks on a page with 10,000 elements", "/big?n=10000", [1, 2, 3].map(() => ({ actionType: "KEY_PRESS", value: "ArrowDown" })).concat([{ actionType: "FINISH", summary: "Done." }]), "Press down a few times");
  await rig.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
