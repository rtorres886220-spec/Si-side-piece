// Runs the real background worker (with a stubbed chrome API) and the real server, rather than searching their text.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import http from "node:http";
import { spawn, type ChildProcess } from "node:child_process";
import WebSocket from "ws";

// ---------------------------------------------------------------- background worker
function loadWorker() {
  const world: any = {
    url: "https://shop.example/checkout",
    point: null,
    focus: { kind: "none" },
    candidates: [],
    store: {} as Record<string, any>,
    cdp: [] as string[],
    listeners: [] as any[],
  };
  const noopEvent = { addListener() {}, removeListener() {} };
  const pick = (keys: any) => Object.fromEntries((Array.isArray(keys) ? keys : [keys]).filter((k) => k in world.store).map((k) => [k, world.store[k]]));
  const area = { get: async (k: any) => pick(k), set: async (v: any) => void Object.assign(world.store, v), remove: async () => {} };
  const reply = (msg: any) => {
    if (msg.action === "inspectPoint") return { success: true, element: world.point };
    if (msg.action === "inspectFocus") return { success: true, element: world.focus };
    if (msg.action === "CAPTURE_FINGERPRINTS") return { success: true, candidates: world.candidates };
    if (msg.action === "GET_ELEMENT_COORDINATES") return { success: true, x: 10, y: 10 };
    return { success: true };
  };
  const known: any = {
    runtime: { id: "x", getURL: (p: string) => `chrome-extension://x/${p}`, onMessage: { addListener: (f: any) => world.listeners.push(f) }, onConnect: noopEvent, onInstalled: noopEvent, onStartup: noopEvent, lastError: undefined, sendMessage: async () => {} },
    storage: { local: area, session: area, sync: area, onChanged: noopEvent },
    tabs: {
      get: async (id: number) => ({ id, url: world.url, title: "Shop", groupId: -1 }),
      query: async () => [{ id: 1, url: world.url, title: "Shop" }],
      sendMessage: (_id: number, msg: any, ...rest: any[]) => {
        const cb = rest.find((r) => typeof r === "function");
        return cb ? void setTimeout(() => cb(reply(msg)), 0) : Promise.resolve(reply(msg));
      },
      onUpdated: noopEvent, onRemoved: noopEvent, onActivated: noopEvent,
    },
    debugger: {
      attach: async () => {}, detach: async () => {}, onDetach: noopEvent, onEvent: noopEvent,
      sendCommand: (_t: any, method: string, params: any, cb?: any) => {
        world.cdp.push(params?.type ? `${method}:${params.type}` : method);
        return cb ? void cb({}) : Promise.resolve({});
      },
    },
  };
  // Any chrome API the worker touches at load time but these tests do not care about
  const stub = (): any => new Proxy(function () {}, { get: (_t, k) => (k === "then" ? undefined : stub()), apply: () => Promise.resolve(undefined) });
  const chrome = new Proxy(known, { get: (t, k) => (k in t ? t[k as string] : stub()) });
  const ctx: any = vm.createContext({ chrome, console: { ...console, debug() {}, log() {}, warn() {} }, setTimeout, clearTimeout, setInterval: (f: any, ms: number) => setInterval(f, ms).unref(), clearInterval, URL, AbortController, AbortSignal, DOMException, TextDecoder, TextEncoder, crypto: globalThis.crypto, fetch: async () => { throw new Error("offline"); }, performance });
  ctx.self = ctx;
  ctx.globalThis = ctx;
  const load = (f: string) => vm.runInContext(fs.readFileSync(path.resolve("public", f), "utf8"), ctx, { filename: f });
  ctx.importScripts = (...files: string[]) => files.forEach(load);
  load("background.js");
  const engine = vm.runInContext("activeAgentEngine", ctx);
  engine.persistState = async () => {};
  const gate = async (action: any, scanned: Record<string, any> = {}) => {
    engine.tabId = 1;
    engine.runId = 1;
    engine.state.status = "RUNNING";
    engine.state.pendingApproval = null;
    engine.lastDomElements = new Map(Object.entries(scanned));
    const targeted = ["CLICK", "TYPE"].includes(action.actionType) && action.targetId;
    return targeted
      ? (await engine.gateAtPoint(action, { coords: { x: 10, y: 10 }, scannedMeta: scanned[action.targetId], targetId: action.targetId, domData: {}, myRunId: 1 })).waiting
      : engine.gateAction(action, {}, 1, undefined);
  };
  const send = (msg: any, url = "chrome-extension://x/sidepanel.html") =>
    new Promise<any>((resolve) => world.listeners.forEach((f: any) => f(msg, { id: "x", url }, resolve)));
  return { world, engine, gate, send };
}

const button = (text: string, extra = {}) => ({ kind: "element", tag: "button", role: "button", text, isButton: true, ...extra });
const field = (extra = {}) => ({ kind: "element", tag: "input", role: "input", text: "", isInput: true, ...extra });

test("every route to a consequential button asks first", async () => {
  const { world, gate } = loadWorker();
  const scanned = { "[b1]": { text: "Buy now" }, "[b2]": { text: "Cart" } };
  world.point = button("Buy now");
  for (const actionType of ["CLICK", "DOUBLE_CLICK", "RIGHT_CLICK"]) {
    assert.equal(await gate({ actionType, targetId: "[b1]" }, scanned), true, actionType);
  }
  assert.equal(await gate({ actionType: "CLICK", x: 5, y: 5 }), true, "click by position");
  assert.equal(await gate({ actionType: "DRAG_AND_DROP", targetId: "[b2]", secondaryTargetId: "[b1]" }, scanned), true, "drag");
});

test("commit verbs ask without any server configured", async () => {
  const { world, gate } = loadWorker();
  for (const label of ["Send", "Transfer", "Confirm", "Publish", "Authorize", "Submit", "Delete", "Post"]) {
    world.point = button(label);
    assert.equal(await gate({ actionType: "CLICK", targetId: "[b]" }, { "[b]": { text: label } }), true, label);
  }
});

test("ordinary actions are not interrupted", async () => {
  const { world, gate } = loadWorker();
  for (const label of ["Next", "Search", "Add filter", "Sign in", "How to submit a claim", "Read the post"]) {
    world.point = button(label);
    assert.equal(await gate({ actionType: "CLICK", targetId: "[b]" }, { "[b]": { text: label } }), false, label);
  }
  world.point = button("Buy now");
  assert.equal(await gate({ actionType: "HOVER", targetId: "[b]" }, { "[b]": { text: "Buy now" } }), false, "hover");
  assert.equal(await gate({ actionType: "SCROLL", actionArg: "down" }), false);
  world.focus = field({ submitLabel: "Search" });
  assert.equal(await gate({ actionType: "KEY_PRESS", actionArg: "Enter" }), false, "Enter in a search box");
  assert.equal(await gate({ actionType: "KEY_PRESS", actionArg: "Tab" }), false);
});

test("what is really under the pointer counts, not just the scan", async () => {
  const { world, gate } = loadWorker();
  world.point = button("Place order");
  assert.equal(await gate({ actionType: "CLICK", targetId: "[b]" }, { "[b]": { text: "Continue" } }), true);
  world.point = { kind: "opaque", tag: "iframe", title: "Widget" };
  assert.equal(await gate({ actionType: "CLICK", x: 5, y: 5 }), true, "iframe or canvas");
  world.point = null;
  assert.equal(await gate({ actionType: "CLICK", x: 5, y: 5 }), true, "unreadable");
});

test("Enter and Space are judged by what they would trigger", async () => {
  const { world, gate } = loadWorker();
  const enter = { actionType: "KEY_PRESS", actionArg: "Enter" };
  for (const [name, focus] of Object.entries({
    "pay form": field({ submitLabel: "Pay now" }),
    "card fields": field({ submitLabel: "Continue", formHasPayment: true }),
    "chat box": field({ tag: "div", isComposer: true }),
    "focused button": button("Buy now"),
    iframe: { kind: "opaque", tag: "iframe" },
    unreadable: null,
  })) {
    world.focus = focus;
    assert.equal(await gate(enter), true, name);
  }
  world.focus = button("Buy now");
  assert.equal(await gate({ actionType: "KEY_PRESS", actionArg: "Space" }), true, "Space on a button");
  world.focus = field();
  assert.equal(await gate({ actionType: "SHORTCUT", actionArg: "Ctrl+Enter" }), true, "Ctrl+Enter");
  world.point = field({ submitLabel: "Send" });
  assert.equal(await gate({ actionType: "TYPE", targetId: "[i]", textToType: "hi", pressEnter: true }, { "[i]": { text: "" } }), true, "type + Enter");
  assert.equal(await gate({ actionType: "TYPE", targetId: "[i]", textToType: "hi" }, { "[i]": { text: "" } }), false, "type only");
});

test("dialogs, closing the user's tabs, and dry-run mode", async () => {
  const { world, engine, gate } = loadWorker();
  assert.equal(await gate({ actionType: "DIALOG_RESPONSE", actionArg: "accept" }), true);
  assert.equal(await gate({ actionType: "DIALOG_RESPONSE", actionArg: "dismiss" }), false);
  assert.equal(await gate({ actionType: "CLOSE_TAB", actionArg: "7" }), true);
  engine.agentOpenedTabIds.add(7);
  assert.equal(await gate({ actionType: "CLOSE_TAB", actionArg: "7" }), false, "tab the agent opened itself");
  world.store.sidekickLabSettings = { dryRun: true };
  world.point = button("Next");
  const scanned = { "[b]": { text: "Next" }, "[c]": { text: "Size" } };
  for (const a of [{ actionType: "DOUBLE_CLICK", targetId: "[b]" }, { actionType: "SELECT", targetId: "[c]", actionArg: "L" }, { actionType: "DRAG_AND_DROP", targetId: "[b]", secondaryTargetId: "[c]" }]) {
    assert.equal(await gate(a, scanned), true, `dry run ${a.actionType}`);
  }
});

test("an approval is void if the page changed while the user was deciding", async () => {
  const { world, engine, gate } = loadWorker();
  world.point = button("Pay $49");
  await gate({ actionType: "CLICK", targetId: "[b]" }, { "[b]": { text: "Pay $49" } });
  const approval = engine.state.pendingApproval;
  assert.equal(await engine.refreshApprovedTarget(approval, world.url), "");
  world.point = button("Pay $499");
  assert.match(await engine.refreshApprovedTarget(approval, world.url), /changed/);
  assert.match(await engine.refreshApprovedTarget(approval, "https://evil.example/"), /another site/);
});

const macroStep = (name: string, url = "https://shop.example/checkout") => ({ action: "CLICK", url, value: "", fingerprint: { tag: "button", accessibleName: name } });
const clicks = (world: any) => world.cdp.filter((c: string) => c === "Input.dispatchMouseEvent:mousePressed").length;

test("macros stop for approval at each consequential step, then continue", async () => {
  const { world, send } = loadWorker();
  world.candidates = ["Next", "Buy now"].map((n, i) => ({ targetId: `t${i}`, x: 10, y: 10, fingerprint: { tag: "button", accessibleName: n } }));
  world.point = null;
  world.store.sidekickLabMacros = [{ id: "m", name: "m", urlPattern: "shop.example", steps: [macroStep("Next"), macroStep("Buy now")] }];
  const dry = await send({ type: "LAB_MACRO_RUN", macroId: "m", dryRun: true });
  assert.deepEqual(Array.from(dry.dryRunDiffs, (d: any) => d.consequential), [false, true]);
  const first = await send({ type: "LAB_MACRO_RUN", macroId: "m" });
  assert.equal(first.status, "approval_required");
  assert.equal(first.stepIndex, 1);
  assert.equal(clicks(world), 1, "only the harmless step ran");
  assert.equal((await send({ type: "LAB_MACRO_APPROVE", token: "guess" })).success, false);
  const done = await send({ type: "LAB_MACRO_APPROVE", token: first.token });
  assert.equal(done.status, "completed", JSON.stringify(done));
  assert.equal(clicks(world), 2);
  assert.equal((await send({ type: "LAB_MACRO_APPROVE", token: first.token })).success, false, "an approval works once");
});

test("macros only run on the site they were recorded on", async () => {
  const { world, send } = loadWorker();
  world.candidates = [{ targetId: "t", x: 10, y: 10, fingerprint: { tag: "button", accessibleName: "Next" } }];
  world.store.sidekickLabMacros = [
    { id: "other", name: "other", urlPattern: "other.example", steps: [macroStep("Next", "https://other.example/")] },
    { id: "unknown", name: "unknown", urlPattern: "*", steps: [macroStep("Next", "")] },
  ];
  const res = await send({ type: "LAB_MACRO_RUN", macroId: "other" });
  assert.equal(res.success, false);
  assert.match(res.error, /recorded on other\.example/);
  assert.equal((await send({ type: "LAB_MACRO_RUN", macroId: "unknown" })).status, "approval_required");
  assert.equal(clicks(world), 0);
});

test("a script inside a website cannot approve or drive automation", async () => {
  const { send } = loadWorker();
  for (const type of ["APPROVE_CONSEQUENTIAL_ACTION", "LAB_MACRO_RUN", "LAB_MACRO_APPROVE", "EXECUTE_CDP_ACTION", "START_AGENT_LOOP"]) {
    assert.equal((await send({ type }, "https://evil.example/")).error, "Unauthorized sender", type);
  }
});

test("the access token only goes to the saved server", () => {
  const ctx: any = vm.createContext({ URL, console });
  ctx.globalThis = ctx;
  ctx.self = ctx;
  vm.runInContext(fs.readFileSync("public/agents/core.js", "utf8"), ctx);
  const h = (url: string, saved: string) => ({ ...ctx.SidekickCore.buildProxyAuthHeaders(url, saved, "s3cret") });
  assert.deepEqual(h("https://me.example/api/gemini", "https://me.example"), { "x-sidekick-auth": "s3cret" });
  assert.deepEqual(h("https://me.example.evil.com/api", "https://me.example"), {});
  assert.deepEqual(h("http://localhost:3000/api", ""), {});
});

// ---------------------------------------------------------------- server
const lanIp = Object.values(os.networkInterfaces()).flat().find((i) => i && i.family === "IPv4" && !i.internal)?.address;
const SECRET = "test-access-token";
const servers: ChildProcess[] = [];
const PORTS = { open: 3911, secret: 3912, proxied: 3913 };

async function startServer(port: number, env: Record<string, string>) {
  const clean = { ...process.env };
  for (const k of ["SIDEKICK_PROXY_SECRET", "TRUST_PROXY", "K_SERVICE", "APP_URL", "ALLOWED_ORIGINS", "ALLOWED_EXTENSION_IDS"]) clean[k] = "";
  const child = spawn(process.execPath, ["--import", "tsx", "server.ts"], {
    env: { ...clean, NODE_ENV: "production", GEMINI_API_KEY: "fake-key-for-tests", SIDEKICK_PORT: String(port), ...env },
    stdio: "ignore",
  });
  servers.push(child);
  for (let i = 0; i < 100; i++) {
    if ((await request(port, "GET", "/api/health").catch(() => 0)) === 200) return;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`server on ${port} did not start`);
}

// An empty body is rejected with 400 only after the auth check has passed
function request(port: number, method: string, url: string, headers: Record<string, string> = {}, host = "127.0.0.1"): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host, port, method, path: url, headers: { "Content-Type": "application/json", ...headers } }, (res) => {
      res.resume();
      resolve(res.statusCode || 0);
    });
    req.on("error", reject);
    req.end(method === "POST" ? "{}" : undefined);
  });
}
const chat = (port: number, headers = {}, host?: string) => request(port, "POST", "/api/diagnostic-chat", headers, host);

before(() => Promise.all([
  startServer(PORTS.open, {}),
  startServer(PORTS.secret, { SIDEKICK_PROXY_SECRET: SECRET }),
  startServer(PORTS.proxied, { TRUST_PROXY: "1" }),
]));
after(() => servers.forEach((s) => s.kill()));

test("without a secret, only this machine can use the server's key", async () => {
  assert.equal(await chat(PORTS.open), 400, "direct local request is allowed");
  assert.equal(await chat(PORTS.open, { Host: "victim.run.app" }), 403, "spoofed host");
  assert.equal(await chat(PORTS.open, { "X-Forwarded-For": "1.2.3.4" }), 403, "relayed by a tunnel");
  assert.equal(await chat(PORTS.open, { Origin: "https://evil.example" }), 403, "foreign website");
});

test("without a secret, another machine is refused even if it fakes its headers", { skip: !lanIp && "no network interface" }, async () => {
  assert.equal(await chat(PORTS.open, { Host: "localhost:3000" }, lanIp), 403);
  assert.equal(await chat(PORTS.open, { Host: "localhost:3000", Origin: `chrome-extension://${"a".repeat(32)}` }, lanIp), 403);
});

test("with a secret, the secret decides", async () => {
  assert.equal(await chat(PORTS.secret), 401);
  assert.equal(await chat(PORTS.secret, { "x-sidekick-auth": "wrong" }), 401);
  assert.equal(await chat(PORTS.secret, { "x-sidekick-auth": SECRET, Host: "me.run.app" }), 400);
  assert.equal(await chat(PORTS.secret, { Authorization: `Bearer ${SECRET}` }), 400);
});

test("faking X-Forwarded-For does not dodge the rate limit", { skip: !lanIp && "no network interface" }, async () => {
  const direct = await Promise.all(Array.from({ length: 70 }, (_, i) => chat(PORTS.secret, { "X-Forwarded-For": `9.9.9.${i}` }, lanIp)));
  assert.equal(direct.filter((s) => s === 429).length, 10);
  const proxied = await Promise.all(Array.from({ length: 70 }, (_, i) => chat(PORTS.proxied, { "X-Forwarded-For": `9.9.9.${i}, 8.8.8.8` })));
  assert.equal(proxied.filter((s) => s === 429).length, 10);
});

const live = (port: number, firstFrame: any) => new Promise<{ code: number; messages: string }>((resolve, reject) => {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/live`);
  let messages = "";
  ws.on("open", () => firstFrame !== undefined && ws.send(firstFrame));
  ws.on("message", (d) => { messages += d.toString(); });
  ws.on("close", (code) => resolve({ code, messages }));
  ws.on("error", reject);
});

test("live voice needs the secret in its first frame", async () => {
  for (const frame of [JSON.stringify({ type: "auth", proxyToken: "wrong" }), undefined]) {
    const res = await live(PORTS.secret, frame);
    assert.equal(res.code, 1008);
    assert.match(res.messages, /Unauthorized/);
  }
  const ok = await live(PORTS.secret, JSON.stringify({ type: "auth", proxyToken: SECRET }));
  assert.doesNotMatch(ok.messages, /Unauthorized/, "a valid token gets past auth (the fake Gemini key then fails)");
});

test("bad WebSocket traffic cannot crash the server", async () => {
  assert.equal((await live(PORTS.open, Buffer.alloc(3 * 1024 * 1024))).code, 1009);
  const upgrade = { Connection: "Upgrade", Upgrade: "websocket", "Sec-WebSocket-Version": "13", "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ==" };
  assert.equal(await request(PORTS.open, "GET", "//", upgrade), 400);
  assert.equal(await request(PORTS.open, "GET", "/other", upgrade), 404);
  assert.equal(await request(PORTS.open, "GET", "/api/health"), 200);
});
