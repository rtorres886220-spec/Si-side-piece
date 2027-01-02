// Which keyboard shortcuts does this Chrome really hand out?
const fs = require("fs"); const path = require("path");
const { launch } = require("../lib/rig.cjs");
const set = (stop, sum) => (ext) => { const f = path.join(ext, "manifest.json"), m = JSON.parse(fs.readFileSync(f)); const put = (n, k) => { if (k) m.commands[n].suggested_key = { default: k }; }; put("emergency-stop", stop); put("quick-summarize", sum); fs.writeFileSync(f, JSON.stringify(m)); };
Promise.all([["as shipped", null], ["stop on Alt+Shift+Q", set("Alt+Shift+Q")], ["stop on Alt+Shift+K", set("Alt+Shift+K")], ["stop on Alt+Shift+C", set("Alt+Shift+C")], ["the two keys swapped", set("Alt+Shift+S", "Alt+Shift+X")]].map(async ([name, patch]) => {
  const rig = await launch({ patch }); const r = await rig.sw.evaluate(() => chrome.commands.getAll().then((c) => c.map((y) => `${y.name}: ${y.shortcut || "NO KEY"}`).join(", "))); const v = rig.ctx.browser()?.version() || await rig.sw.evaluate(() => navigator.userAgent.match(/Chrome\/[\d.]+/)[0]); await rig.close(); return `${name.padEnd(22)} ${r}   (${v})`;
})).then((r) => console.log(r.join("\n"))).catch((e) => { console.error(e); process.exit(1); });
