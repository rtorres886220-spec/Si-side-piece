// Runs the real background worker with a stubbed chrome API. Tests drive it through `world`.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

export function loadWorker() {
  const world: any = {
    url: "https://shop.example/checkout",
    point: null,
    focus: { kind: "none" },
    candidates: [],
    store: {} as Record<string, any>,
    cdp: [] as string[],
    listeners: [] as any[],
    on: {} as Record<string, any[]>,
    alarms: new Map<string, any>(),
    fetch: async (_url: string): Promise<any> => { throw new Error("offline"); },
    respond: (_msg: any, _tabId: number): any => undefined,
    onCdp: (_method: string, _params: any): any => undefined,
    attached: [] as number[],
  };
  const event = (name: string) => ({
    addListener: (f: any) => void (world.on[name] ||= []).push(f),
    removeListener: (f: any) => void (world.on[name] = (world.on[name] || []).filter((x: any) => x !== f)),
  });
  world.emit = (name: string, ...args: any[]) => [...(world.on[name] || [])].forEach((f) => f(...args));
  const noopEvent = { addListener() {}, removeListener() {} };
  const pick = (keys: any) => Object.fromEntries((Array.isArray(keys) ? keys : [keys]).filter((k) => k in world.store).map((k) => [k, world.store[k]]));
  const area = { get: async (k: any) => pick(k), set: async (v: any) => void Object.assign(world.store, v), remove: async () => {} };
  const reply = (msg: any, tabId = 1) => {
    const custom = world.respond(msg, tabId);
    if (custom !== undefined) return custom;
    if (msg.action === "PING") return { status: "PONG" };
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
      get: async (id: number) => ({ id, url: world.url, title: "Shop", groupId: -1, status: "complete" }),
      query: async () => [{ id: 1, url: world.url, title: "Shop" }],
      update: async (_id: number, p: any) => void (world.url = p.url || world.url),
      captureVisibleTab: async () => world.screenshot,
      sendMessage: (_id: number, msg: any, ...rest: any[]) => {
        const cb = rest.find((r) => typeof r === "function");
        return cb ? void setTimeout(() => cb(reply(msg, _id)), 0) : Promise.resolve(reply(msg, _id));
      },
      onUpdated: event("tabs.onUpdated"), onRemoved: noopEvent, onActivated: noopEvent,
    },
    debugger: {
      attach: async (t: any) => void world.attached.push(t.tabId),
      detach: async (t: any) => void (world.attached = world.attached.filter((x: number) => x !== t.tabId)),
      onDetach: event("debugger.onDetach"), onEvent: event("debugger.onEvent"),
      sendCommand: (_t: any, method: string, params: any, cb?: any) => {
        world.cdp.push(params?.type ? `${method}:${params.type}` : method);
        // Return "hang" to act like a page frozen by a popup
        if (world.onCdp(method, params) === "hang") return;
        return cb ? void cb({}) : Promise.resolve({});
      },
    },
    alarms: {
      get: (_n: string, cb: any) => cb?.({}), onAlarm: noopEvent,
      create: (name: string, opts: any) => void world.alarms.set(name, opts),
      clear: async (name: string) => world.alarms.delete(name),
      getAll: async () => Array.from(world.alarms.keys(), (name) => ({ name })),
    },
  };
  // Any chrome API the worker touches at load time but these tests do not care about
  const stub = (): any => new Proxy(function () {}, { get: (_t, k) => (k === "then" ? undefined : stub()), apply: () => Promise.resolve(undefined) });
  const chrome = new Proxy(known, { get: (t, k) => (k in t ? t[k as string] : stub()) });
  const ctx: any = vm.createContext({ chrome, console: { ...console, debug() {}, log() {}, warn() {} }, setTimeout, clearTimeout, setInterval: (f: any, ms: number) => setInterval(f, ms).unref(), clearInterval, URL, AbortController, AbortSignal, DOMException, TextDecoder, TextEncoder, crypto: globalThis.crypto, fetch: (url: string, init?: any) => world.fetch(url, init), performance });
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
  const run = (code: string) => vm.runInContext(code, ctx);
  return { world, engine, gate, send, run };
}
