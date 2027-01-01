import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

import { retrieveAdaptiveEvidence } from "../src/adaptiveEvidenceRetriever.ts";
import { validateAndEnforceGrounding } from "../src/groundingEngine.ts";
import { routeUserRequest, resolveEpistemicScope } from "../src/deterministicRouter.ts";
import { reIdentifyTarget } from "../src/actionResolver.ts";

function loadSidekickCore() {
  const code = fs.readFileSync(path.join(process.cwd(), "public/agents/core.js"), "utf8");
  const sandbox: any = {
    globalThis: {},
    self: {},
    URL,
    Set,
    Map,
    Array,
    Object,
    String,
    Number,
    Boolean,
    RegExp,
    Math,
    Date,
    JSON,
    parseInt,
    parseFloat,
    isNaN,
    console,
  };
  sandbox.globalThis = sandbox;
  sandbox.self = sandbox;
  vm.runInNewContext(code, sandbox);
  return sandbox.SidekickCore;
}

test("adaptiveEvidenceRetriever safely handles regex metacharacters in queries", () => {
  const doc = [
    "# Overview\nIntroductory benchmark overview across languages.",
    ...Array.from({ length: 12 }, (_, idx) => `# Section ${idx + 1}\nGeneral benchmark data row ${idx + 1} with extended details `.repeat(12)),
    "# C++ & Node.js Runtime Notes\nThe C++ (v2) engine and [beta] node.js bindings compile cleanly.",
  ].join("\n\n");

  const res = retrieveAdaptiveEvidence(doc, "Explain C++ (v2) and [beta] node.js* bindings?");
  assert.equal(res.insufficientEvidence, false);
  assert.ok(res.retrievedContent.includes("C++ (v2)"));
});

test("groundingEngine catches F1-F4 structural violations", () => {
  // F1: Table row crossing
  const tableSource = [
    "| Model | Latency | Cost |",
    "| Alpha-1 | 12ms | $1.20 |",
    "| Beta-2 | 48ms | $0.40 |",
  ].join("\n");
  const f1 = validateAndEnforceGrounding(
    {
      paragraphs: [
        {
          text: "Alpha-1 runs at 48ms latency.",
          citations: [{ quote: "| Alpha-1 | 12ms | $1.20 |", label: "Table" }],
        },
      ],
    },
    tableSource
  );
  assert.ok(
    f1.auditReport.issuesDetected.some((i) => i.type === "table-coordinate-crossing"),
    "Expected F1 table-coordinate-crossing issue"
  );

  // F2: Temporal role mismatch
  const dateSource =
    "The regulation was announced on March 12, 2024. Separately, the mandate took effect on September 1, 2025.";
  const f2 = validateAndEnforceGrounding(
    {
      paragraphs: [
        {
          text: "The regulation became effective on March 12, 2024.",
          citations: [{ quote: "The regulation was announced on March 12, 2024.", label: "Notice" }],
        },
      ],
    },
    dateSource
  );
  assert.ok(
    f2.auditReport.issuesDetected.some((i) => i.type === "temporal-mismatch"),
    "Expected F2 temporal-mismatch issue"
  );

  // F3: Unit & extrapolation mismatch
  const unitSource = "Facility capacity reached 100 MW peak output and grew by 25% year-over-year.";
  const f3 = validateAndEnforceGrounding(
    {
      paragraphs: [
        {
          text: "The facility has a peak capacity of 100 GWh and delivers more total volume because revenue increased by 25%.",
          citations: [{ quote: "Facility capacity reached 100 MW peak output", label: "Spec" }],
        },
      ],
    },
    unitSource
  );
  assert.ok(
    f3.auditReport.issuesDetected.some((i) => i.type === "numerical-context-misbinding"),
    "Expected F3 physical unit mismatch issue"
  );
  assert.ok(
    f3.auditReport.issuesDetected.some((i) => i.type === "unverified-extrapolation"),
    "Expected F3 growth vs volume extrapolation issue"
  );

  // F4: Universal quantifier omitting exception
  const excSource =
    "All standard checking accounts have $0 monthly fee, except priority accounts which incur $15.00.";
  const f4 = validateAndEnforceGrounding(
    {
      paragraphs: [
        {
          text: "All accounts carry a $0 monthly fee.",
          citations: [{ quote: "All standard checking accounts have $0 monthly fee", label: "Schedule" }],
        },
      ],
    },
    excSource
  );
  assert.ok(
    f4.auditReport.issuesDetected.some((i) => i.type === "exception-omission"),
    "Expected F4 exception-omission issue"
  );
});

test("deterministicRouter separates on-page find queries from web search navigation", () => {
  const onPage = routeUserRequest("find the price on this page");
  assert.equal(onPage.intent, "informational");
  assert.equal(onPage.actionTypes.has("navigate"), false);
  assert.equal(onPage.navigatePayload, undefined);

  const webSearch = routeUserRequest("search Google for Sidekick docs");
  assert.equal(webSearch.actionTypes.has("navigate"), true);
  assert.ok(webSearch.navigatePayload?.url.startsWith("https://www.google.com/search?q="));

  const scope = resolveEpistemicScope("what is the price?");
  assert.equal(scope.scope, "on_screen");
  assert.equal(scope.isDeicticOrShorthand, true);
});

test("actionResolver reIdentifyTarget resolves by inputSelector and labelSelector", () => {
  const fresh = [
    {
      id: 7,
      role: "radio",
      label: "Express Courier ($24)",
      x: 320,
      y: 440,
      selector: "#ship-express-wrap",
      inputSelector: "input#shipping-express",
      labelSelector: "label[for='shipping-express']",
    },
  ];
  const byInput = reIdentifyTarget({ inputSelector: "input#shipping-express" }, fresh);
  assert.equal(byInput.found, true);
  assert.equal(byInput.candidate?.id, 7);

  const byLabel = reIdentifyTarget({ labelSelector: "label[for='shipping-express']" }, fresh);
  assert.equal(byLabel.found, true);
  assert.equal(byLabel.candidate?.id, 7);
});

test("SidekickCore matchSubframeToIframe enforces origin matching and avoids cross-origin blind pick", () => {
  const Core = loadSidekickCore();
  const mismatch = Core.matchSubframeToIframe("https://evil.example/embed", [
    { src: "https://trusted.example/widget", rect: { left: 10, top: 20, width: 300, height: 200 } },
  ]);
  assert.equal(mismatch.matched, null);
  assert.equal(mismatch.reason, "IFRAME_ORIGIN_MISMATCH");

  const exact = Core.matchSubframeToIframe("https://trusted.example/widget", [
    { src: "https://other.example/a", rect: { left: 0, top: 0, width: 100, height: 100 } },
    { src: "https://trusted.example/widget", rect: { left: 10, top: 20, width: 300, height: 200 } },
  ]);
  assert.equal(exact.matched?.src, "https://trusted.example/widget");
  assert.equal(exact.reason, "EXACT_URL");
});

test("background.js preserves Map trace lookup, idAttr fingerprint, multi-action approval, and objective prompt", () => {
  const bg = fs.readFileSync(path.join(process.cwd(), "public/background.js"), "utf8");
  assert.ok(bg.includes("domElements instanceof Map"), "recordLabTraceStep must handle Map domElements");
  assert.ok(bg.includes("d.idAttr || d.domId"), "recordLabTraceStep must capture d.idAttr");
  assert.ok(bg.includes('apprAct === "SELECT" || apprAct === "SELECT_OPTION"'), "approvePendingAction must handle SELECT/SELECT_OPTION");
  assert.ok(bg.includes('apprAct === "PRESS_KEY" || apprAct === "HOTKEY"'), "approvePendingAction must handle keyboard actions");
  assert.ok(bg.includes('apprAct === "UPLOAD_FILE"'), "approvePendingAction must handle UPLOAD_FILE");
  assert.ok(!bg.includes("parsed.objective"), "Decisions objective context must reference goal/prompt rather than undefined parsed.objective");
});

test("server.ts enforces timing-safe secret comparison, origin checks, trust proxy, and rejects WS query keys", () => {
  const srv = fs.readFileSync(path.join(process.cwd(), "server.ts"), "utf8");
  assert.ok(srv.includes("crypto.timingSafeEqual"), "server.ts must use timingSafeEqual for secret comparison");
  assert.ok(srv.includes("app.set('trust proxy', 1)"), "server.ts must enable trust proxy");
  assert.ok(srv.includes("isAllowedOrigin"), "server.ts must validate CORS origins");
  assert.ok(srv.includes("isDirectLocalRequest"), "server.ts must prove a caller is local before serving without a secret");
  assert.equal(/parsedUrl\.searchParams\.get\(['"](?:apiKey|token)['"]\)/.test(srv), false, "WS server must not extract apiKey/token from URL query string");
});
