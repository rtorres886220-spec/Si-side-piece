const { runTasks, finish } = require("../lib/task.cjs");
runTasks([
  { name: "React-style field that already has a value", page: "/reactform", prompt: "Change my nickname to Falcon and save",
    steps: [({ el }) => ({ actionType: "TYPE", targetId: el("Nickname"), value: "Falcon" }), ({ el }) => ({ actionType: "CLICK", targetId: el("Save profile") }), finish("Saved.")],
    check: ({ site }) => site.evaluate(() => `saved = "${window.saved}" (want "Falcon")`) },
  { name: "form inside a web component", page: "/shadow", prompt: "Apply the coupon SAVE10",
    steps: [({ el }) => ({ actionType: "TYPE", targetId: el("Coupon code"), value: "SAVE10" }), ({ el }) => ({ actionType: "CLICK", targetId: el("Apply coupon") }), finish("Applied.")],
    check: ({ site }) => site.evaluate(() => `applied = "${window.applied}" (want "SAVE10")`) },
  { name: "form in an embedded frame (same site)", page: "/framehost", prompt: "Join the newsletter list as Ana",
    steps: [({ el }) => ({ actionType: "TYPE", targetId: el("Newsletter name"), value: "Ana" }), ({ el }) => ({ actionType: "CLICK", targetId: el("Join list") }), finish("Joined.")],
    check: async ({ site }) => `joined = "${await site.frames().find((f) => f.url().includes("innerform"))?.evaluate(() => window.joined)}" (want "Ana")` },
  { name: "cookie box covering the page", page: "/modal", prompt: "Accept the cookies and then click the Subscribe button",
    steps: [({ el }) => ({ actionType: "CLICK", targetId: el("Accept cookies") }), ({ el }) => ({ actionType: "CLICK", targetId: el("Subscribe") }), finish("Subscribed.")],
    check: ({ site }) => site.evaluate(() => `clicked = ${window.clicked}, cookies = ${window.cookies}`) },
  { name: "scroll an endless list until the voucher shows", page: "/lazy", prompt: "Find the voucher button and click Claim voucher", timeout: 60000,
    steps: Array.from({ length: 12 }, () => ({ el }) => el("Claim voucher") ? { actionType: "CLICK", targetId: el("Claim voucher") } : /Claimed/.test("") ? finish() : { actionType: "SCROLL", value: "down" }).concat([finish("Claimed.")]),
    check: ({ site, turns }) => site.evaluate((n) => `voucher claimed = ${Boolean(window.found)}, turns used ${n}`, turns.length) }
]).catch((e) => { console.error(e); process.exit(1); });
