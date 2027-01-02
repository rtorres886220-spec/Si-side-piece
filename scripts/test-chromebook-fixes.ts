import test from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const core = require(path.resolve("public/agents/core.js"));

test("LOCKED_MODEL stays strictly gemini-3.5-flash-lite", () => {
  assert.equal(core.LOCKED_MODEL, "gemini-3.5-flash-lite");
});

test("normalizeProxyUrl strips trailing slashes and enforces HTTPS except loopback", () => {
  assert.deepEqual(core.normalizeProxyUrl(""), { ok: true, url: "", empty: true });
  assert.deepEqual(core.normalizeProxyUrl("   "), { ok: true, url: "", empty: true });

  const local = core.normalizeProxyUrl("http://localhost:3000///");
  assert.equal(local.ok, true);
  assert.equal(local.url, "http://localhost:3000");

  const loopbackIp = core.normalizeProxyUrl("http://127.0.0.1:8080/proxy/");
  assert.equal(loopbackIp.ok, true);
  assert.equal(loopbackIp.url, "http://127.0.0.1:8080/proxy");

  const remoteHttps = core.normalizeProxyUrl("https://proxy.example.com/sidekick/");
  assert.equal(remoteHttps.ok, true);
  assert.equal(remoteHttps.url, "https://proxy.example.com/sidekick");

  const remoteHttp = core.normalizeProxyUrl("http://proxy.example.com");
  assert.equal(remoteHttp.ok, false);
  assert.equal(remoteHttp.errorCode, "INSECURE_PROXY_URL");

  const malformed = core.normalizeProxyUrl("not-a-url");
  assert.equal(malformed.ok, false);
  assert.equal(malformed.errorCode, "INVALID_PROXY_URL");
});

test("fingerprintApiKey produces stable non-empty non-plaintext token", () => {
  const key = "AIzaSyTestSecretValue12345678901234567890";
  const fp1 = core.fingerprintApiKey(key);
  const fp2 = core.fingerprintApiKey(key);
  assert.equal(fp1, fp2);
  assert.ok(fp1.startsWith("k_"));
  assert.ok(!fp1.includes("AIza"));
  assert.equal(core.fingerprintApiKey(""), "");
});

test("classifyGeminiError distinguishes proxy failure, bad key, 404 model, 429, and abort", () => {
  const aborted = core.classifyGeminiError({ isAbort: true });
  assert.equal(aborted.code, "ABORTED");
  assert.equal(aborted.retryable, false);

  const proxyDown = core.classifyGeminiError({ isProxy: true, proxyUrl: "https://my-proxy.example.com", message: "Failed to fetch" });
  assert.equal(proxyDown.code, "PROXY_UNREACHABLE");
  assert.equal(proxyDown.retryable, false);
  assert.match(proxyDown.message, /my-proxy\.example\.com/);

  const proxyTimeout = core.classifyGeminiError({ isProxy: true, proxyUrl: "https://my-proxy.example.com", isTimeout: true });
  assert.equal(proxyTimeout.code, "PROXY_TIMEOUT");
  assert.equal(proxyTimeout.retryable, true);

  const badKey = core.classifyGeminiError({ status: 401, message: "API_KEY_INVALID" });
  assert.equal(badKey.code, "INVALID_KEY");
  assert.equal(badKey.retryable, false);

  const missingModel = core.classifyGeminiError({ status: 404, message: "Model not found" });
  assert.equal(missingModel.code, "MODEL_UNAVAILABLE");
  assert.equal(missingModel.retryable, false);
  assert.match(missingModel.message, /gemini-3\.5-flash-lite/);

  const rateLimit = core.classifyGeminiError({ status: 429, message: "RESOURCE_EXHAUSTED" });
  assert.equal(rateLimit.code, "RATE_LIMITED");
  assert.equal(rateLimit.retryable, true);
});

test("detectUnsupportedSurface blocks PDF viewer, chrome-untrusted, devtools, and warns on Google Docs", () => {
  assert.equal(core.detectUnsupportedSurface("chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/index.html").code, "PDF_VIEWER");
  assert.equal(core.detectUnsupportedSurface("chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai/index.html").unsupported, true);
  assert.equal(core.detectUnsupportedSurface("chrome-untrusted://media-app/").unsupported, true);
  assert.equal(core.detectUnsupportedSurface("devtools://devtools/bundled/inspector.html").unsupported, true);
  assert.equal(core.detectUnsupportedSurface("https://docs.google.com/document/d/abc/edit").warn, true);
  assert.equal(core.detectUnsupportedSurface("https://docs.google.com/document/d/abc/edit").unsupported, false);
  assert.equal(core.detectUnsupportedSurface("https://en.wikipedia.org/wiki/Chromebook").unsupported, false);
});

test("parseAgentDecision preserves contractions, escaped quotes, and leading digits", () => {
  const typeDecision = core.parseAgentDecision(
    'THOUGHT: Filling comment\nACTION: TYPE [input_4] "I don\'t want \\"extra\\" add-ons" [ENTER]'
  );
  assert.equal(typeDecision.actionType, "TYPE");
  assert.equal(typeDecision.targetId, "[input_4]");
  assert.equal(typeDecision.textToType, 'I don\'t want "extra" add-ons');
  assert.equal(typeDecision.pressEnter, true);

  const singleQuoteDecision = core.parseAgentDecision(
    "ACTION: TYPE [input_2] 'We won't renew today'"
  );
  assert.equal(singleQuoteDecision.actionType, "TYPE");
  assert.equal(singleQuoteDecision.textToType, "We won't renew today");

  const selectDecision = core.parseAgentDecision(
    'ACTION: SELECT [select_1] "2026 Annual Plan"'
  );
  assert.equal(selectDecision.actionType, "SELECT");
  assert.equal(selectDecision.targetId, "[select_1]");
  assert.equal(selectDecision.actionArg, "2026 Annual Plan");

  const finishDecision = core.parseAgentDecision(
    '1. ACTION: FINISH "12.5% savings applied and user\'s fee removed."'
  );
  assert.equal(finishDecision.actionType, "FINISH");
  assert.equal(finishDecision.actionArg, "12.5% savings applied and user's fee removed.");

  assert.equal(core.stripListPrefix("2. ACTION: SCROLL down"), "ACTION: SCROLL down");
  assert.equal(core.stripListPrefix("2026 Report Summary"), "2026 Report Summary");
});

test("assessConsequentialAction evaluates real button labels instead of [button_12]", () => {
  const bareTag = core.assessConsequentialAction({
    actionType: "CLICK",
    elementMeta: { text: "", idAttr: "button_12" }
  });
  assert.equal(bareTag.requiresApproval, false);

  const placeOrder = core.assessConsequentialAction({
    actionType: "CLICK",
    elementMeta: { text: "Place Order", ariaLabel: "Place Order", idAttr: "btn_checkout" }
  });
  assert.equal(placeOrder.requiresApproval, true);
  assert.equal(placeOrder.category, "PAYMENT_OR_PURCHASE");

  const deleteAcct = core.assessConsequentialAction({
    actionType: "CLICK",
    elementMeta: { text: "Delete my account", role: "button" }
  });
  assert.equal(deleteAcct.requiresApproval, true);
  assert.equal(deleteAcct.category, "DESTRUCTIVE_OR_IRREVERSIBLE");

  const benignCard = core.assessConsequentialAction({
    actionType: "CLICK",
    elementMeta: { text: "View SD card compatibility" }
  });
  assert.equal(benignCard.requiresApproval, false);
});

test("evaluateStuckLoop warns on 2 consecutive repeats and pauses on 3 consecutive or 6 total", () => {
  const sig = core.computeLoopSignature({
    url: "https://example.com/page#top",
    actionType: "CLICK",
    targetId: "[button_5]",
    domFingerprint: "abc"
  });
  assert.equal(core.evaluateStuckLoop([], sig).status, "OK");
  assert.equal(core.evaluateStuckLoop([sig], sig).status, "WARN_REPEAT");
  assert.equal(core.evaluateStuckLoop([sig, sig], sig).status, "PAUSE_STUCK");

  const scattered = [sig, "other", sig, "other", sig, "other", sig, "other", sig];
  assert.equal(core.evaluateStuckLoop(scattered, sig).status, "PAUSE_STUCK");
});

test("buildAdaptivePageExcerpt preserves bottom-of-page pricing footnotes within 12000 chars", () => {
  const padding = "Standard product description paragraph line.\n".repeat(400);
  const longText = `${padding}\nImportant Footnote: Auto-renewal billing fee of $19.99 per month applies after trial. Cancellation terms require 48h notice.\nEnd of legal disclosure.`;
  assert.ok(longText.length > 15000);

  const excerpt = core.buildAdaptivePageExcerpt(longText, 12000);
  assert.ok(excerpt.length <= 12000);
  assert.match(excerpt, /\$19\.99/);
  assert.match(excerpt, /Auto-renewal/i);
  assert.match(excerpt, /End of legal disclosure/);
});

test("matchSubframeToIframe matches strictly without falling back to visibleTopIframes[0]", () => {
  const frames = [
    { id: "ad_frame", src: "https://ads.example.net/banner" },
    { id: "form_frame", src: "https://forms.example.com/step1" }
  ];
  const exact = core.matchSubframeToIframe("https://forms.example.com/step1#sec", frames);
  assert.equal(exact.matched?.id, "form_frame");
  assert.equal(exact.reason, "EXACT_URL");

  const origin = core.matchSubframeToIframe("https://forms.example.com/step2", frames);
  assert.equal(origin.matched?.id, "form_frame");
  assert.equal(origin.reason, "UNIQUE_ORIGIN");

  const unmatched = core.matchSubframeToIframe("https://unknown.example.org/embed", frames);
  assert.equal(unmatched.matched, null);
  assert.equal(unmatched.reason, "IFRAME_NOT_MATCHED");

  const singleCrossOrigin = core.matchSubframeToIframe("https://unknown.example.org/embed", [frames[1]]);
  assert.equal(singleCrossOrigin.matched, null);
  assert.equal(singleCrossOrigin.reason, "IFRAME_ORIGIN_MISMATCH");

  const singleDynamic = core.matchSubframeToIframe("https://forms.example.com/step2", [{ id: "form_frame", src: "" }]);
  assert.equal(singleDynamic.matched?.id, "form_frame");
  assert.equal(singleDynamic.reason, "SINGLE_VISIBLE_IFRAME");
});

test("multi-session chat history migrates legacy flat arrays cleanly", () => {
  const legacy = [
    { role: "user", text: "Summarize this article", ts: 1700000000000 },
    { role: "assistant", text: "Summary output", step: 1, ts: 1700000005000 }
  ];
  const migrated = core.migrateLegacyHistory(legacy);
  assert.equal(migrated.length, 1);
  assert.equal(migrated[0].title, "Summarize this article");
  assert.equal(migrated[0].messages.length, 2);

  // Idempotent when already multi-session
  const again = core.migrateLegacyHistory(migrated);
  assert.deepEqual(again, migrated);

  const fresh = core.createConversationSession("Fresh chat", 1700000100000);
  assert.ok(fresh.id.startsWith("conv_1700000100000_"));
  assert.equal(fresh.title, "Fresh chat");
  assert.deepEqual(fresh.messages, []);
});

test("content.js PII redaction, URL param stripping (incl. email/ssn), and sensitive-field masking", async () => {
  const fs = await import("node:fs");
  const { JSDOM } = await import("jsdom");

  const dom = new JSDOM(
    `<!doctype html><html><body>
      <input id="pw" type="password" value="supersecret" />
      <input id="cc" type="text" autocomplete="cc-number" name="cardNumber" />
      <input id="cvv" type="text" placeholder="CVV" />
      <input id="ssn" type="text" name="ssn" />
      <input id="search" type="text" name="q" placeholder="Search products" />
    </body></html>`,
    { url: "https://shop.example.com/checkout", runScripts: "outside-only" }
  );
  dom.window.chrome = {
    runtime: {
      onMessage: { addListener: () => {}, removeListener: () => {} }
    }
  };
  const contentSource = fs.readFileSync(path.resolve("public/content.js"), "utf8");
  dom.window.eval(contentSource);

  const helpers = dom.window.__SIDEKICK_PRIVACY_HELPERS__;
  assert.ok(helpers, "Expected __SIDEKICK_PRIVACY_HELPERS__ to be exposed");

  const redactedText = helpers.sanitizeString(
    "Call (555) 010-4477 or email jane.doe@example.com. SSN 123-45-6789 Card 4111-1111-1111-1111 Bearer abcdefghijklmnopqrstuvwxyz12345"
  );
  assert.match(redactedText, /\(555\) 010-4477 or email jane\.doe@example\.com/, "contact details on a page stay readable");
  assert.ok(!redactedText.includes("123-45-6789"));
  assert.ok(!redactedText.includes("4111-1111-1111-1111"));
  assert.ok(!redactedText.includes("abcdefghijklmnopqrstuvwxyz12345"));
  assert.match(redactedText, /\[REDACTED_SSN\]/);
  assert.match(redactedText, /\[REDACTED_CREDIT_CARD\]/);
  assert.match(redactedText, /\[REDACTED_AUTH_TOKEN\]/);

  const cleanedUrl = helpers.sanitizeUrl(
    "https://example.com/reset?token=secret123&email=user@example.com&ssn=123456789&page=2"
  );
  assert.ok(!cleanedUrl.includes("secret123"));
  assert.ok(!cleanedUrl.includes("user@example.com") && !cleanedUrl.includes("user%40example.com"));
  assert.ok(!cleanedUrl.includes("123456789"));
  assert.match(cleanedUrl, /page=2/);

  assert.equal(helpers.isPaymentWidgetOrSensitiveField(dom.window.document.getElementById("pw")), true);
  assert.equal(helpers.isPaymentWidgetOrSensitiveField(dom.window.document.getElementById("cc")), true);
  assert.equal(helpers.isPaymentWidgetOrSensitiveField(dom.window.document.getElementById("cvv")), true);
  assert.equal(helpers.isPaymentWidgetOrSensitiveField(dom.window.document.getElementById("ssn")), true);
  assert.equal(helpers.isPaymentWidgetOrSensitiveField(dom.window.document.getElementById("search")), false);
});

test("doctor.js reads sidepanel-written canonical API key validation cache without live ping", async () => {
  const fs = await import("node:fs");
  const vm = await import("node:vm");
  const testKey = "AIzaSyCanonicalCacheTestKey123456789012345";
  const fp = core.fingerprintApiKey(testKey);
  const store = new Map<string, unknown>([
    ["gemini_sidekick_api_key", testKey],
    ["sidekickApiKeyValidation", {
      keyFingerprint: fp,
      ok: true,
      valid: true,
      model: "gemini-3.5-flash-lite",
      checkedAt: Date.now()
    }]
  ]);
  let fetchCalled = false;
  const sandbox: Record<string, unknown> = {
    console,
    Date,
    setTimeout,
    clearTimeout,
    AbortController,
    URL,
    fetch: async () => {
      fetchCalled = true;
      throw new Error("Should not hit network on fresh cached key");
    },
    chrome: {
      storage: {
        local: {
          get: async (keys: string | string[]) => {
            const list = Array.isArray(keys) ? keys : [keys];
            const out: Record<string, unknown> = {};
            for (const k of list) if (store.has(k)) out[k] = store.get(k);
            return out;
          },
          set: async (obj: Record<string, unknown>) => {
            for (const [k, v] of Object.entries(obj)) store.set(k, v);
          }
        }
      }
    },
    SidekickCore: core
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.resolve("public/agents/doctor.js"), "utf8"), sandbox);
  const doctor = sandbox.SidekickDoctor as { testApiKey: (k: string, o?: Record<string, unknown>) => Promise<Record<string, unknown>> };
  const res = await doctor.testApiKey(testKey, { forceLive: false });
  assert.equal(fetchCalled, false);
  assert.equal(res.cached, true);
  assert.equal(res.status, "PASS");
  assert.equal(res.valid, true);
});

test("verifyApiKey treats HTTP 403 as AUTH_INVALID", async () => {
  const fs = await import("node:fs");
  const { JSDOM } = await import("jsdom");
  const html = fs.readFileSync(path.resolve("public/sidepanel.html"), "utf8");
  const dom = new JSDOM(html, { url: "https://example.com/sidepanel.html", runScripts: "outside-only" });
  dom.window.fetch = async () =>
    new Response(JSON.stringify({ error: { message: "Permission denied" } }), {
      status: 403,
      headers: { "Content-Type": "application/json" }
    });
  dom.window.SidekickCore = core;
  dom.window.module = { exports: {} };
  dom.window.eval(fs.readFileSync(path.resolve("public/sidepanel.js"), "utf8"));
  const sidepanelMod = dom.window.module.exports;
  const res = await sidepanelMod.verifyApiKey("AIzaSyBad403Key1234567890123456789012");
  assert.equal(res.valid, false);
  assert.equal(res.category, sidepanelMod.VERIFY_ERROR_CATEGORIES.AUTH_INVALID);
});

test("background.js regression checks: urlLower scope, WAITING_APPROVAL keep-alive stop, iframe SELECT frameId", async () => {
  const fs = await import("node:fs");
  const bg = fs.readFileSync(path.resolve("public/background.js"), "utf8");
  const sp = fs.readFileSync(path.resolve("public/sidepanel.js"), "utf8");

  // urlLower declared before Core check branch
  const fnStart = bg.indexOf("function checkDomainAllowed(urlStr)");
  const fnSnippet = bg.slice(fnStart, fnStart + 600);
  assert.ok(fnSnippet.indexOf("const urlLower") < fnSnippet.indexOf("if (Core &&"));

  // WAITING_APPROVAL stops keep-alive before returning
  assert.match(bg, /WAITING_APPROVAL[\s\S]*?stopLoopKeepAlive\(\);\s*await this\.persistState\(\);\s*return;/);

  // SELECT_OPTION passes frameId sendOptions
  assert.match(bg, /action:\s*"SELECT_OPTION"[\s\S]*?\},\s*sendOptions,\s*\(res\)/);

  // sidepanel.js matches content.js SludgeAuditor & CancelationEngine contracts
  assert.match(sp, /f\.detectedText/);
  assert.match(sp, /f\.type === "prechecked_opt_in"/);
  assert.match(sp, /step\.status === "complete" \|\| step\.status === "completed"/);
  // Page text is cut in one place only, far above the length of an ordinary page
  assert.match(fs.readFileSync(path.resolve("public/content.js"), "utf8"), /const PAGE_TEXT_LIMIT = 300000;/);
  assert.match(sp, /keyFingerprint:\s*fp/);
  assert.match(sp, /if \(isAgentActivelyRunning\(\)\)\s*\{\s*stopAgentLoop\(\);/);
});

