import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import JSZip from "jszip";
import fs from "node:fs";

const require = createRequire(import.meta.url);
const Core = require("../public/agents/core.js");
const DocParser = require("../public/agents/docparser.js");

describe("Sidekick v1.2.0 — Expanded Action Types & Invariants", () => {
  it("supports all 24 action types in VALID_ACTION_TYPES", () => {
    const expected = [
      "CLICK", "DOUBLE_CLICK", "RIGHT_CLICK", "HOVER", "DRAG_AND_DROP",
      "SELECT", "TYPE", "KEY_PRESS", "SHORTCUT", "SCROLL", "SCROLL_CONTAINER",
      "NAVIGATE", "BACK", "FORWARD", "RELOAD", "WAIT", "DIALOG_RESPONSE",
      "LIST_TABS", "OPEN_TAB", "SWITCH_TAB", "READ_TAB", "CLOSE_TAB",
      "ASK_USER", "FINISH"
    ];
    for (const act of expected) {
      assert.equal(Core.VALID_ACTION_TYPES.has(act), true, `Missing action type ${act}`);
    }
  });

  it("allows vision-coordinate CLICK when targetId is omitted", () => {
    const res = Core.validateActionInvariants(
      { actionType: "CLICK", targetId: "", x: 240, y: 180 },
      new Map()
    );
    assert.equal(res.ok, true);
    assert.equal(res.code, "OK_VISION_COORDS");
  });

  it("validates SHORTCUT, KEY_PRESS, WAIT, DIALOG_RESPONSE, and tab actions", () => {
    assert.equal(Core.validateActionInvariants({ actionType: "SHORTCUT", actionArg: "Ctrl+A" }, new Map()).ok, true);
    assert.equal(Core.validateActionInvariants({ actionType: "SHORTCUT", actionArg: "A" }, new Map()).ok, false);
    assert.equal(Core.validateActionInvariants({ actionType: "SHORTCUT", actionArg: "Super+A" }, new Map()).ok, false);
    assert.equal(Core.validateActionInvariants({ actionType: "KEY_PRESS", actionArg: "Escape" }, new Map()).ok, true);
    assert.equal(Core.validateActionInvariants({ actionType: "KEY_PRESS", actionArg: "InvalidKey99" }, new Map()).ok, false);
    assert.equal(Core.validateActionInvariants({ actionType: "WAIT", actionArg: "500" }, new Map()).ok, true);
    assert.equal(Core.validateActionInvariants({ actionType: "WAIT", actionArg: "99999" }, new Map()).ok, false);
    assert.equal(Core.validateActionInvariants({ actionType: "DIALOG_RESPONSE", actionArg: "accept:ok" }, new Map()).ok, true);
    assert.equal(Core.validateActionInvariants({ actionType: "DIALOG_RESPONSE", actionArg: "maybe" }, new Map()).ok, false);
    assert.equal(Core.validateActionInvariants({ actionType: "SWITCH_TAB", actionArg: "42" }, new Map()).ok, true);
    assert.equal(Core.validateActionInvariants({ actionType: "CLOSE_TAB", actionArg: "abc" }, new Map()).ok, false);
    assert.equal(Core.validateActionInvariants({ actionType: "OPEN_TAB", actionArg: "https://example.com" }, new Map()).ok, true);
    assert.equal(Core.validateActionInvariants({ actionType: "OPEN_TAB", actionArg: "javascript:alert(1)" }, new Map()).ok, false);
  });

  it("requires secondaryTargetId for DRAG_AND_DROP", () => {
    const dom = new Map([["[btn_1]", { id: "[btn_1]" }], ["[btn_2]", { id: "[btn_2]" }]]);
    assert.equal(Core.validateActionInvariants({ actionType: "DRAG_AND_DROP", targetId: "[btn_1]" }, dom).ok, false);
    assert.equal(Core.validateActionInvariants({ actionType: "DRAG_AND_DROP", targetId: "[btn_1]", secondaryTargetId: "[btn_2]" }, dom).ok, true);
  });
});

describe("Sidekick v1.2.0 — Safety, Model Allowlist & URL Validation", () => {
  it("resolves only allowed models without paid-only bypass", () => {
    assert.equal(Core.resolveEffectiveModel("gemini-3.5-flash-lite", "action"), "gemini-3.5-flash-lite");
    assert.equal(Core.resolveEffectiveModel("gemini-helium", "answer_deep"), "gemini-helium");
    assert.equal(Core.resolveEffectiveModel("gemini-4-neon", "answer_deep"), "gemini-3.5-flash-lite");
    assert.equal(Core.resolveEffectiveModel("gemini-4-carbon", "critic"), "gemini-3.5-flash-lite");
    assert.equal(Core.resolveEffectiveModel("gemini-helium", "action"), "gemini-helium");
    assert.equal(Core.getModelThinkingForRole("gemini-helium", "action"), "MINIMAL");
  });

  it("blocks localhost, private IPs, and non-http URLs in isSafeHttpUrl", () => {
    assert.equal(Core.isSafeHttpUrl("https://example.com/report.pdf"), true);
    assert.equal(Core.isSafeHttpUrl("http://localhost:3000/secret"), false);
    assert.equal(Core.isSafeHttpUrl("http://127.0.0.1/admin"), false);
    assert.equal(Core.isSafeHttpUrl("http://192.168.1.1/router"), false);
    assert.equal(Core.isSafeHttpUrl("http://10.0.0.5/internal"), false);
    assert.equal(Core.isSafeHttpUrl("http://169.254.169.254/latest/meta-data"), false);
    assert.equal(Core.isSafeHttpUrl("file:///etc/passwd"), false);
    assert.equal(Core.isSafeHttpUrl("chrome://extensions"), false);
  });

  it("neutralizes CSV formula injection", () => {
    const csv = Core.exportTableToCsv(["Name", "Formula"], [
      ["ok", "=SUM(A1:A2)"],
      ["plus", "+123"],
      ["minus", "-cmd"],
      ["at", "@foo"]
    ]);
    assert.match(csv, /'=SUM\(A1:A2\)/);
    assert.match(csv, /'\+123/);
    assert.match(csv, /'-cmd/);
    assert.match(csv, /'@foo/);
  });

  it("strips API keys, tokens, passwords, and snapshots from sync payloads", () => {
    const filtered = Core.filterSyncSafePayload({
      sidekickRecipes: [{ id: "1", name: "Audit" }],
      gemini_sidekick_api_key: "AIzaSyFAKE12345678901234567890123456",
      sidekickProxySecret: "topsecret",
      userPassword: "pw",
      authToken: "tok",
      sidekickPageSnapshots: { "https://example.com": "huge" },
      sidekickBrandName: "Si"
    });
    assert.ok(filtered.sidekickRecipes);
    assert.equal(filtered.sidekickBrandName, "Si");
    assert.equal(filtered.gemini_sidekick_api_key, undefined);
    assert.equal(filtered.sidekickProxySecret, undefined);
    assert.equal(filtered.userPassword, undefined);
    assert.equal(filtered.authToken, undefined);
    assert.equal(filtered.sidekickPageSnapshots, undefined);
  });

  it("blocks credentials, SSNs, and card numbers in sanitizeUserProfile", () => {
    const { clean, rejected } = Core.sanitizeUserProfile({
      name: "Jordan",
      role: "Analyst",
      apiKey: "should-be-blocked",
      note: "Contact AIzaSyABCDEFGHIJKLMNOPQRSTUVWX12345",
      ssn: "123-45-6789",
      card: "4111 1111 1111 1111"
    });
    assert.equal(clean.name, "Jordan");
    assert.equal(clean.role, "Analyst");
    assert.equal(clean.apiKey, undefined);
    assert.equal(clean.note, undefined);
    assert.equal(clean.ssn, undefined);
    assert.equal(clean.card, undefined);
    assert.ok(rejected.length >= 4);
  });
});

describe("Sidekick v1.2.0 — Diff, Memory, Recipes, Exports & Command Registry", () => {
  it("hashes snapshots, computes line-level diffs, and deduplicates rows", () => {
    assert.equal(Core.hashSnapshotText("Hello   world"), Core.hashSnapshotText("Hello world"));
    const diff = Core.computeTextDiff("Price: $10\nFree trial", "Price: $25\nFree trial\nNew fee: $5");
    assert.equal(diff.changed, true);
    assert.equal(diff.addedCount, 2);
    assert.equal(diff.removedCount, 1);

    const dedup = Core.deduplicateTableRows([["A", "1"], ["a", "1"], ["A", "1"], ["B", "2"]]);
    assert.equal(dedup.length, 2);
  });

  it("searches memory sessions and renders recipe templates", () => {
    const hits = Core.searchMemorySessions([
      { id: "s1", title: "Pricing Audit", messages: [{ role: "assistant", text: "Found hidden $79/mo rebill fee." }] },
      { id: "s2", title: "Recipe Notes", messages: [{ role: "user", text: "Sourdough hydration ratio." }] }
    ], "rebill fee");
    assert.equal(hits.length, 1);
    assert.equal(hits[0].id, "s1");

    const vars = Core.extractRecipeVariables("Audit {{target}} for {{fee_type}} fees");
    assert.deepEqual(vars, ["target", "fee_type"]);
    assert.equal(Core.renderRecipeTemplate("Audit {{target}}", { target: "Acme" }), "Audit Acme");
  });

  it("exports Markdown cleanly with citations", () => {
    const md = Core.exportMessagesToMarkdown([
      { role: "user", text: "Check claim" },
      { role: "assistant", text: "Verified.", citations: [{ url: "https://example.com", title: "Example" }] }
    ], { title: "Demo" });
    assert.match(md, /# Sidekick Export: Demo/);
    assert.match(md, /\[Example\]\(https:\/\/example\.com\)/);
  });

  it("ensures every COMMAND_REGISTRY command is wired in sidepanel.js", () => {
    assert.ok(Core.COMMAND_REGISTRY.length >= 25);
    const sidepanelSrc = fs.readFileSync("public/sidepanel.js", "utf8");
    for (const cmd of Core.COMMAND_REGISTRY) {
      assert.ok(
        sidepanelSrc.includes(`cmdId === "${cmd.id}"`),
        `Command "${cmd.id}" (${cmd.name}) is not handled in sidepanel.js`
      );
    }
  });
});

describe("Sidekick v1.2.0 — Local Document Parser (docparser.js)", () => {
  it("parses CSV and HTML cleanly", () => {
    const rows = DocParser.parseCsvRows('Name,Note\n"Acme, Inc.","Hello ""World"""');
    assert.equal(rows.length, 2);
    assert.equal(rows[1][0], "Acme, Inc.");
    assert.equal(rows[1][1], 'Hello "World"');

    const text = DocParser.stripHtmlToText("<html><script>evil()</script><body><h1>Title</h1><p>Real &amp; clean</p></body></html>");
    assert.match(text, /Title/);
    assert.match(text, /Real & clean/);
    assert.doesNotMatch(text, /evil/);
  });

  it("extracts text from synthetic uncompressed PDF and rejects encrypted PDF", async () => {
    const pdfStr = "%PDF-1.4\n1 0 obj\n<< /Length 44 >>\nstream\nBT (Hello Sidekick PDF) Tj ET\nendstream\nendobj\n%%EOF";
    const text = await DocParser.extractPdfText(new TextEncoder().encode(pdfStr).buffer);
    assert.match(text, /Hello Sidekick PDF/);

    const encPdf = "%PDF-1.4\n1 0 obj\n<< /Encrypt 2 0 R >>\nendobj\n%%EOF";
    await assert.rejects(
      () => DocParser.extractPdfText(new TextEncoder().encode(encPdf).buffer),
      /encrypted/i
    );
  });

  it("extracts text from synthetic DOCX ZIP archive and parses File objects", async () => {
    const zip = new JSZip();
    zip.file("word/document.xml", '<?xml version="1.0"?><w:document><w:body><w:p><w:r><w:t>Hello DOCX World</w:t></w:r></w:p></w:body></w:document>');
    const buf = await zip.generateAsync({ type: "arraybuffer" });
    const text = await DocParser.extractDocxText(buf);
    assert.match(text, /Hello DOCX World/);

    const parsed = await DocParser.parseLocalFile({
      name: "notes.txt",
      type: "text/plain",
      size: 11,
      text: async () => "Hello notes"
    });
    assert.equal(parsed.name, "notes.txt");
    assert.equal(parsed.kind, "text");
    assert.equal(parsed.text, "Hello notes");
  });
});
