// Regression tests for the problems found in docs/AUDIT_2027-01-02.md. The same things are also checked in real Chrome by scripts/audit.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { loadWorker } from "./worker-harness";
import { typedTextMatches } from "../src/planVerifyEngine";

const require = createRequire(import.meta.url);
const root = path.resolve(import.meta.dirname, "..");
const core = require("../public/agents/core.js");
const markdown = require("../public/agents/markdown.js");
const manifest = JSON.parse(fs.readFileSync(path.join(root, "public/manifest.json"), "utf8"));

const press = (text: string, objective = "", live: any = {}) =>
  core.assessActionRisk({ actionType: "CLICK", objective, elementMeta: { tag: "button", text, isButton: true, kind: "button" }, live: { tag: "button", text, isButton: true, kind: "button", ...live } });

test("buttons that buy, book, send or delete ask first, in several languages", () => {
  for (const label of ["Book flight", "Reserve room", "Start free trial", "Upgrade to Pro", "Proceed to payment", "Empty trash", "Erase all", "Merge pull request", "Comprar ahora", "Pagar", "Jetzt kaufen", "Löschen", "Acheter", "Supprimer", "Paga ora", "立即购买", "購入する", "구매"]) {
    assert.equal(press(label).requiresApproval, true, label);
  }
});

test("everyday buttons do not ask", () => {
  for (const label of ["Next", "Search", "Show more", "Add to cart", "View cart", "Learn more", "Sign in", "Continue", "Bookmark", "Filter", "Apply", "Booking details", "Comparar", "Passer"]) {
    assert.equal(press(label).requiresApproval, false, label);
  }
});

test("softer buttons ask only when the user did not ask for them", () => {
  assert.equal(press("Remove item").requiresApproval, true);
  assert.equal(press("Remove item", "remove the spade from my cart").requiresApproval, false);
  assert.equal(press("Unsubscribe", "unsubscribe me from this list").requiresApproval, false);
  assert.equal(press("Delete account", "delete my account").requiresApproval, true, "big ones always ask");
  assert.equal(press("Accept all", "", { aboutCookies: true }).requiresApproval, false);
});

test("a button without a name asks, unless its picture is harmless", () => {
  assert.equal(press("").requiresApproval, true);
  assert.equal(press("", "", { iconHint: "trash" }).requiresApproval, true);
  assert.equal(press("", "", { iconHint: "harmless" }).requiresApproval, false);
});

test("banks and wallets are blocked in other countries too, and look-alike names are not", () => {
  const { run } = loadWorker();
  const blocked = (url: string) => { try { run(`checkDomainAllowed(${JSON.stringify(url)})`); return false; } catch { return true; } };
  for (const url of ["https://www.hsbc.co.uk/x", "https://www.santander.com.mx", "https://banking.ing.de", "https://metamask.io", "https://app.mercury.com", "https://www.paypal.com"]) assert.equal(blocked(url), true, url);
  for (const url of ["https://ing.example.com", "https://www.booking.com", "https://learning.com", "https://chasing.com", "https://likewise.com", "https://citizenscience.org"]) assert.equal(blocked(url), false, url);
});

test("typed text counts as typed when the page only formats it, and not when old text is left", () => {
  assert.equal(typedTextMatches("(415) 555-0132", "4155550132"), true);
  assert.equal(typedTextMatches("1,250.00", "1250"), true);
  assert.equal(typedTextMatches("SpringfieldPorto", "Porto"), false);
  assert.equal(typedTextMatches("13", "3"), false);
  assert.equal(typedTextMatches("", "Ana"), false);
  assert.equal(typedTextMatches("Hello all.\nSee you Friday.", "See you Friday.", "rich"), true);
});

test("a watcher ignores clocks, dates and counters, and reports real changes", () => {
  const before = new Date(2027, 0, 2, 9, 15).getTime();
  const after = new Date(2027, 0, 3, 10, 40).getTime();
  const page = (time: string, day: string, status: string, hits: number) => `Ticket sale\nStatus: ${status}\nIt is ${time}\nToday: ${day}\nDoors open 19:00\nUpdated 5 minutes ago\n${hits} visitors`;
  const first = page("09:15", "January 2, 2027", "sold out", 100);
  const noise = core.findSelfChangingLines(first, page("09:15", "January 2, 2027", "sold out", 103));
  const same = core.diffWatchedText(first, page("10:41", "January 3, 2027", "sold out", 250).replace("5 minutes", "2 hours"), { noise, beforeAt: before, afterAt: after });
  assert.equal(same.changed, false, JSON.stringify(same));
  const sale = core.diffWatchedText(first, page("10:41", "January 3, 2027", "TICKETS AVAILABLE", 251), { noise, beforeAt: before, afterAt: after });
  assert.equal(sale.summary, 'Now says: "Status: TICKETS AVAILABLE"');
  const moved = core.diffWatchedText(first, first.replace("19:00", "20:00"), { noise, beforeAt: before, afterAt: after });
  assert.equal(moved.changed, true, "a changed opening time is news");
});

test("Esc on the page stops the task in that tab only, and never because of Sidekick's own Escape", async () => {
  const { engine, run, send } = loadWorker();
  engine.tabId = 7;
  engine.state.status = "RUNNING";
  run("onEscapeOnPage(8)");
  assert.equal(engine.state.status, "RUNNING");
  run("ownEscapeAt = Date.now(); onEscapeOnPage(7)");
  assert.equal(engine.state.status, "RUNNING");
  run("ownEscapeAt = 0; onEscapeOnPage(7)");
  assert.equal(engine.state.status, "STOPPED");
});

test("answers are split into headings, lists, tables and code", () => {
  const types = markdown.splitBlocks("## Title\ntext **bold**\n\n- a\n- b\n\n| A | B |\n| --- | --- |\n| 1 | 2 |\n\n```js\nx | y\n```").map((b: any) => b.type);
  assert.deepEqual(types, ["heading", "text", "list", "table", "code"]);
});

test("the waiting time Google names in its text is used", () => {
  assert.equal(core.readRetryDelaySeconds(null, "You exceeded your current quota. Please retry in 7.2s."), 8);
  assert.equal(core.readRetryDelaySeconds("12", ""), 12);
});

test("the manifest has a stop key Chrome accepts, room for chats, and loads into frames only when needed", () => {
  assert.equal(manifest.commands["emergency-stop"].suggested_key.default, "Alt+Shift+K");
  assert.ok(manifest.permissions.includes("unlimitedStorage"));
  assert.match(manifest.content_security_policy.extension_pages, /wss:/);
  assert.notEqual(manifest.content_scripts[0].all_frames, true);
});
