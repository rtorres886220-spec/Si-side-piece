/**
 * Sidekick - Shared Pure Core Logic (Manifest V3 Safe, Zero Dependencies)
 * Shared by background.js, sidepanel.js, agents/doctor.js, and unit tests.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    const exp = factory();
    root.SidekickCore = exp;
    if (typeof globalThis !== "undefined") {
      globalThis.SidekickCore = exp;
    }
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const LOCKED_MODEL = "gemini-3.5-flash-lite";

  /**
   * Normalize and validate a custom Server Proxy URL.
   * Strips trailing slashes so //api/health and //api/diagnostic-chat never occur.
   * Permits HTTPS anywhere and plain HTTP only on loopback hosts.
   */
  function normalizeProxyUrl(raw) {
    const trimmed = String(raw || "").trim().replace(/\/+$/, "");
    if (!trimmed) {
      return { ok: true, url: "", empty: true };
    }
    let parsed;
    try {
      parsed = new URL(trimmed);
    } catch {
      return {
        ok: false,
        url: "",
        errorCode: "INVALID_PROXY_URL",
        error: "Proxy URL must be a valid URL starting with https:// (or http://localhost)."
      };
    }
    const protocol = parsed.protocol.toLowerCase();
    const host = parsed.hostname.toLowerCase();
    const isLoopback = host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]";
    if (protocol === "https:" || (protocol === "http:" && isLoopback)) {
      const normalized = `${parsed.origin}${parsed.pathname}`.replace(/\/+$/, "");
      return { ok: true, url: normalized, empty: false, isLoopback };
    }
    return {
      ok: false,
      url: "",
      errorCode: "INSECURE_PROXY_URL",
      error: "Custom Server Proxy URL must use https:// (plain http:// is only allowed for localhost / 127.0.0.1)."
    };
  }

  /**
   * Lightweight non-cryptographic fingerprint for caching API validation results
   * without storing a second plaintext copy of the key.
   */
  function fingerprintApiKey(key) {
    const s = String(key || "").trim();
    if (!s) return "";
    let h1 = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) {
      h1 ^= s.charCodeAt(i);
      h1 = Math.imul(h1, 0x01000193);
    }
    return `k_${(h1 >>> 0).toString(16)}_${s.length}`;
  }

  /**
   * Classify Gemini / Proxy HTTP & runtime errors accurately.
   * Single-model lock: always references gemini-3.5-flash-lite.
   */
  function classifyGeminiError({ status = 0, message = "", isProxy = false, proxyUrl = "", isAbort = false, isTimeout = false } = {}) {
    const msg = String(message || "");
    const lower = msg.toLowerCase();

    if (isAbort && !isTimeout) {
      return {
        code: "ABORTED",
        retryable: false,
        message: "Stopped by user."
      };
    }
    if (isTimeout) {
      return {
        code: isProxy ? "PROXY_TIMEOUT" : "TIMEOUT",
        retryable: true,
        message: isProxy
          ? `Server Proxy (${proxyUrl || "configured URL"}) timed out. Verify the proxy is responsive.`
          : "Gemini API request timed out after 30s. Check your internet connection."
      };
    }
    if (status === 404 || lower.includes("not found") || lower.includes("not_found")) {
      return {
        code: "MODEL_UNAVAILABLE",
        retryable: false,
        message: `The locked model ${LOCKED_MODEL} is unavailable or not accessible for this API key.`
      };
    }
    if (status === 400 || status === 401 || status === 403 || lower.includes("api_key_invalid") || lower.includes("api key not valid")) {
      return {
        code: "INVALID_KEY",
        retryable: false,
        message: "Your Gemini API key was rejected or lacks permission. Please verify it in Settings."
      };
    }
    if (status === 429 || lower.includes("resource_exhausted") || lower.includes("quota")) {
      return {
        code: "RATE_LIMITED",
        retryable: true,
        message: "Rate limit or quota reached for Gemini API. Waiting briefly before retrying."
      };
    }
    if (status === 500 || status === 502 || status === 503 || status === 504) {
      return {
        code: "SERVER_OVERLOADED",
        retryable: true,
        message: isProxy
          ? `Server Proxy returned HTTP ${status}. Temporary server issue.`
          : `Gemini API is temporarily overloaded (HTTP ${status}). Retrying shortly.`
      };
    }
    if (isProxy) {
      if (status > 0) {
        return {
          code: "PROXY_HTTP_ERROR",
          retryable: false,
          message: `Server Proxy (${proxyUrl || "configured URL"}) returned HTTP ${status}: ${msg.slice(0, 140)}`
        };
      }
      return {
        code: "PROXY_UNREACHABLE",
        retryable: false,
        message: `Could not reach your Server Proxy URL (${proxyUrl || "configured URL"}). Verify the server is running, reachable over HTTPS (or localhost), and allows extension requests.`
      };
    }
    if (lower.includes("failed to fetch") || lower.includes("network") || lower.includes("offline")) {
      return {
        code: "NETWORK_ERROR",
        retryable: true,
        message: "Network connection error reaching Gemini API. Check your internet connection."
      };
    }
    return {
      code: "UNKNOWN",
      retryable: false,
      message: msg || "Unexpected API error."
    };
  }

  /**
   * Detect unsupported Chrome / ChromeOS non-HTML surfaces before attaching CDP.
   */
  function detectUnsupportedSurface(urlStr) {
    if (!urlStr) {
      return { unsupported: true, code: "NO_TAB_URL", message: "No active webpage URL found. Open a regular website (http:// or https://)." };
    }
    const lower = String(urlStr).toLowerCase();
    if (lower.startsWith("chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai")) {
      return {
        unsupported: true,
        code: "PDF_VIEWER",
        message: "Chrome's built-in PDF viewer cannot be automated by extensions. Use a web article or download/extract text instead."
      };
    }
    if (lower.startsWith("chrome-untrusted://")) {
      return { unsupported: true, code: "INTERNAL_PAGE", message: "ChromeOS system/untrusted viewer pages cannot be automated by extensions." };
    }
    if (lower.startsWith("devtools://")) {
      return { unsupported: true, code: "DEVTOOLS_PAGE", message: "DevTools windows cannot be automated." };
    }
    if (lower.startsWith("chrome://extensions")) {
      return { unsupported: true, code: "EXTENSIONS_PAGE", message: "You are on chrome://extensions. Open a regular website (e.g. Wikipedia) to use Sidekick." };
    }
    if (lower.startsWith("chrome://newtab") || lower.startsWith("about:blank")) {
      return { unsupported: true, code: "BLANK_TAB", message: "This is a blank new tab. Navigate to any website to begin." };
    }
    if (
      lower.startsWith("chrome://") ||
      lower.startsWith("chrome-extension://") ||
      lower.startsWith("chrome-search://") ||
      lower.startsWith("edge://") ||
      lower.startsWith("brave://") ||
      lower.startsWith("about:") ||
      lower.startsWith("file://") ||
      lower.startsWith("javascript:") ||
      lower.startsWith("data:") ||
      lower.startsWith("view-source:")
    ) {
      return { unsupported: true, code: "INTERNAL_PAGE", message: "Chrome blocks extensions from automating internal or local browser pages." };
    }
    if (lower.includes("chromewebstore.google.com") || (lower.includes("chrome.google.com") && lower.includes("/webstore"))) {
      return { unsupported: true, code: "WEB_STORE", message: "Google Chrome blocks automation on the Chrome Web Store." };
    }
    if (lower.includes("docs.google.com/document") || lower.includes("docs.google.com/presentation") || lower.includes("docs.google.com/spreadsheets")) {
      return {
        unsupported: false,
        warn: true,
        code: "CANVAS_EDITOR",
        message: "Google Docs/Sheets/Slides use canvas rendering; automated clicking and text reading may be limited."
      };
    }
    return { unsupported: false, warn: false, code: "OK", message: "" };
  }

  /**
   * Read a delimiter-aware quoted string starting at startIndex.
   * Supports backslash escapes (\", \', \\) and apostrophes inside double quotes.
   */
  function extractQuotedArgument(input, startIndex = 0) {
    const str = String(input || "");
    let i = startIndex;
    while (i < str.length && /\s/.test(str[i])) i++;
    if (i >= str.length) return { found: false, value: "", endIndex: i };

    const quote = str[i];
    if (quote !== '"' && quote !== "'") {
      return { found: false, value: "", endIndex: i };
    }

    i++; // consume opening quote
    let out = "";
    while (i < str.length) {
      const ch = str[i];
      if (ch === "\\" && i + 1 < str.length) {
        const next = str[i + 1];
        if (next === "n") out += "\n";
        else if (next === "t") out += "\t";
        else if (next === "r") out += "\r";
        else out += next;
        i += 2;
        continue;
      }
      if (ch === quote) {
        // Double-quote mode accepts unescaped apostrophes naturally.
        // Single-quote mode: treat internal apostrophe followed by word char (e.g. don't) as literal if followed by more content.
        if (quote === "'" && i + 1 < str.length && /[a-zA-Z0-9]/.test(str[i + 1])) {
          out += ch;
          i++;
          continue;
        }
        return { found: true, value: out, endIndex: i + 1 };
      }
      out += ch;
      i++;
    }
    // Unterminated quote: return collected text cleanly rather than dropping it
    return { found: true, value: out.trim(), endIndex: str.length, unterminated: true };
  }

  /**
   * Strip only genuine markdown bullet/numbered list prefixes, preserving leading digits in values.
   */
  function stripListPrefix(rawLine) {
    return String(rawLine || "")
      .trim()
      .replace(/^#{1,6}\s+/, "")
      .replace(/^>\s+/, "")
      .replace(/^[-*+]\s+/, "")
      .replace(/^\d+[.)]\s+/, "")
      .trim();
  }

  /**
   * Parse an autonomous agent response into a structured decision.
   * Uses delimiter-aware quote parsing so contractions ("don't") and escaped quotes never truncate.
   */
  function parseAgentDecision(text) {
    const rawText = String(text || "");
    const lines = rawText.split(/\r?\n/).map((l) => l.trim());
    let visualCheck = "";
    let thought = "";
    let checklist = [];
    let actionType = "UNKNOWN";
    let actionArg = "";
    let targetId = "";
    let textToType = "";
    let pressEnter = false;

    const extractTarget = (str) => {
      const m = String(str || "").match(/\[([a-zA-Z0-9_\-]+)\]/);
      return m ? `[${m[1]}]` : "";
    };

    const parseActionCommand = (rawActionInput) => {
      const rawAction = String(rawActionInput || "").trim();
      if (/^FINISH\b/i.test(rawAction)) {
        const rest = rawAction.replace(/^FINISH\s*:?\s*/i, "");
        const q = extractQuotedArgument(rest, 0);
        return {
          actionType: "FINISH",
          actionArg: (q.found ? q.value : rest.trim()),
          targetId: "",
          textToType: "",
          pressEnter: false
        };
      }
      if (/^NAVIGATE\b/i.test(rawAction)) {
        const rest = rawAction.replace(/^NAVIGATE\s*:?\s*/i, "").trim();
        const q = extractQuotedArgument(rest, 0);
        return {
          actionType: "NAVIGATE",
          actionArg: (q.found ? q.value : rest.split(/\s+/)[0] || ""),
          targetId: "",
          textToType: "",
          pressEnter: false
        };
      }
      if (/^SCROLL\b/i.test(rawAction)) {
        const rest = rawAction.replace(/^SCROLL\s*:?\s*/i, "").trim();
        return {
          actionType: "SCROLL",
          actionArg: /\bup\b/i.test(rest) ? "up" : "down",
          targetId: "",
          textToType: "",
          pressEnter: false
        };
      }
      if (/^SELECT\b/i.test(rawAction)) {
        const rest = rawAction.replace(/^SELECT\s*:?\s*/i, "");
        const id = extractTarget(rest);
        const afterIdIdx = id ? rest.indexOf(id) + id.length : 0;
        const q = extractQuotedArgument(rest, afterIdIdx);
        return {
          actionType: "SELECT",
          targetId: id,
          actionArg: q.found ? q.value : rest.slice(afterIdIdx).trim(),
          textToType: "",
          pressEnter: false
        };
      }
      if (/^CLICK\b/i.test(rawAction)) {
        const rest = rawAction.replace(/^CLICK\s*:?\s*/i, "").trim();
        let id = extractTarget(rest);
        if (!id && rest) {
          const token = rest.split(/\s+/)[0].replace(/^\[+|\]+$/g, "");
          if (token) id = `[${token}]`;
        }
        return {
          actionType: "CLICK",
          targetId: id,
          actionArg: "",
          textToType: "",
          pressEnter: false
        };
      }
      if (/^TYPE\b/i.test(rawAction)) {
        const rest = rawAction.replace(/^TYPE\s*:?\s*/i, "");
        const id = extractTarget(rest);
        const afterIdIdx = id ? rest.indexOf(id) + id.length : 0;
        const q = extractQuotedArgument(rest, afterIdIdx);
        const trailing = q.found ? rest.slice(q.endIndex) : rest.slice(afterIdIdx);
        return {
          actionType: "TYPE",
          targetId: id,
          actionArg: "",
          textToType: q.found ? q.value : "",
          pressEnter: /\[ENTER\]/i.test(trailing) || /\bPRESS[_\s-]*ENTER\b/i.test(trailing)
        };
      }
      return null;
    };

    for (const rawLine of lines) {
      if (!rawLine) continue;
      const strippedLine = stripListPrefix(rawLine);
      const cleanLine = strippedLine.replace(/\*\*/g, "").replace(/__/g, "").trim();

      if (/^VISUAL_CHECK\s*:/i.test(cleanLine)) {
        visualCheck = cleanLine.replace(/^VISUAL_CHECK\s*:\s*/i, "").trim();
      } else if (/^THOUGHT\s*:/i.test(cleanLine)) {
        thought = cleanLine.replace(/^THOUGHT\s*:\s*/i, "").trim();
      } else if (/^CHECKLIST\s*:/i.test(cleanLine)) {
        const raw = cleanLine.replace(/^CHECKLIST\s*:\s*/i, "").trim();
        checklist = raw.split(",").map((c) => c.trim()).filter(Boolean);
      } else if (/^ACTION\s*:/i.test(cleanLine)) {
        const rawAction = cleanLine.replace(/^ACTION\s*:\s*/i, "").trim();
        const parsedCmd = parseActionCommand(rawAction);
        if (parsedCmd) {
          actionType = parsedCmd.actionType;
          actionArg = parsedCmd.actionArg;
          targetId = parsedCmd.targetId;
          textToType = parsedCmd.textToType;
          pressEnter = parsedCmd.pressEnter;
        }
      }
    }

    if (actionType === "UNKNOWN") {
      const fullText = rawText.replace(/\*\*/g, "");
      const m = fullText.match(/ACTION\s*:\s*(CLICK|TYPE|SELECT|SCROLL|NAVIGATE|FINISH)\b([\s\S]*?)(?:\r?\n|$)/i);
      if (m) {
        const parsedCmd = parseActionCommand(`${m[1]} ${m[2] || ""}`);
        if (parsedCmd) {
          actionType = parsedCmd.actionType;
          actionArg = parsedCmd.actionArg;
          targetId = parsedCmd.targetId;
          textToType = parsedCmd.textToType;
          pressEnter = parsedCmd.pressEnter;
        }
      }
    }

    if (!thought) thought = rawText.slice(0, 150);
    return { visualCheck, thought, checklist, actionType, actionArg, targetId, textToType, pressEnter };
  }

  const PAYMENT_PATTERNS = [
    /\b(?:stripe[-_ ]*element|stripe[-_ ]*card|stripe[-_ ]*checkout|stripe[-_ ]*frame)\b/i,
    /\b(?:paypal[-_ ]*button|paypal[-_ ]*checkout|braintree)\b/i,
    /\b(?:credit[-_ ]*card|debit[-_ ]*card|card[-_ ]*number|ccnum|cc[-_ ]*number)\b/i,
    /\b(?:cvv|cvc|cvv2|card[-_ ]*security[-_ ]*code)\b/i,
    /\b(?:exp[-_ ]*date|exp[-_ ]*month|exp[-_ ]*year|payment[-_ ]*widget)\b/i,
    /\b(?:place\s+order|complete\s+purchase|confirm\s+purchase|pay\s+now|buy\s+now|confirm\s+order|submit\s+payment|authorize\s+payment|send\s+money|transfer\s+funds|wire\s+transfer|checkout|start\s+subscription|subscribe\s+now|upgrade\s+plan)\b/i
  ];

  const DESTRUCTIVE_PATTERNS = [
    /\b(?:delete\s+(?:my\s+)?account|permanently\s+delete|erase\s+account|close\s+(?:my\s+)?account)\b/i,
    /\b(?:cancel\s+(?:my\s+)?subscription|confirm\s+cancellation|end\s+membership|unsubscribe\s+permanently)\b/i,
    /\b(?:remove\s+permanently|delete\s+permanently|revoke\s+access|reset\s+all\s+data)\b/i,
    /\b(?:submit\s+application|send\s+email|send\s+message|post\s+publicly|publish\s+now)\b/i
  ];

  const EXPLICIT_PURCHASE_VERBS = /\b(?:buy(?:\s+now|\s+a|\s+an|\s+the|\s+this|\s+gift|\s+card|\s+item|\s+it)?|purchase|place\s+order|order\s+now|complete\s+purchase|confirm\s+purchase|confirm\s+order|checkout|pay(?:\s+now|\s+for|\s+with|\s+order|\s+total)?|submit\s+payment|authorize\s+payment|charge\s+card|send\s+money|transfer\s+funds|wire\s+transfer|start\s+subscription|subscribe(?:\s+now)?|upgrade\s+plan|donate\s+now|add\s+payment)\b/i;

  const BENIGN_EXEMPTIONS = /\b(?:gift[-_ ]*card|loyalty[-_ ]*card|rewards?[-_ ]*card|sd[-_ ]*card|graphics?[-_ ]*card|sound[-_ ]*card|trading[-_ ]*card|playing[-_ ]*card|business[-_ ]*card|library[-_ ]*card|card[-_ ]*sleeve|verification[-_ ]*code|2fa|otp|sms[-_ ]*code|one[-_ ]*time[-_ ]*code)\b/i;

  /**
   * Evaluate real element metadata (text, aria-label, title, name, href, type, role, nearby label)
   * rather than internal bracketed tag IDs like [button_12].
   */
  function assessConsequentialAction({ actionType = "CLICK", elementMeta = null, actionArg = "", textToType = "" } = {}) {
    const parts = [];
    if (elementMeta) {
      for (const field of [
        elementMeta.text,
        elementMeta.ariaLabel,
        elementMeta.title,
        elementMeta.name,
        elementMeta.idAttr,
        elementMeta.href,
        elementMeta.type,
        elementMeta.role,
        elementMeta.nearbyLabel
      ]) {
        if (field) parts.push(String(field));
      }
    }
    if (actionArg) parts.push(String(actionArg));
    if (actionType === "TYPE" && textToType) parts.push(String(textToType));

    const combined = parts.join(" ").toLowerCase().trim();
    if (!combined) {
      return { requiresApproval: false, category: "SAFE", reason: "" };
    }

    // 1. Always enforce DESTRUCTIVE_PATTERNS regardless of benign card nouns.
    for (const pat of DESTRUCTIVE_PATTERNS) {
      if (pat.test(combined)) {
        return {
          requiresApproval: true,
          category: "DESTRUCTIVE_OR_IRREVERSIBLE",
          reason: `Detected consequential/irreversible action matching "${combined.match(pat)?.[0] || "irreversible"}".`
        };
      }
    }

    // 2. Always enforce explicit purchase/checkout/payment action verbs BEFORE benign noun exemptions.
    //    Prevents "buy gift card" or "checkout gift card" from bypassing approval.
    if (EXPLICIT_PURCHASE_VERBS.test(combined)) {
      return {
        requiresApproval: true,
        category: "PAYMENT_OR_PURCHASE",
        reason: `Detected potential financial/purchase action matching "${combined.match(EXPLICIT_PURCHASE_VERBS)?.[0] || "payment"}".`
      };
    }

    // 3. Only allow benign noun exemptions when no explicit purchase/destructive verbs are present.
    if (BENIGN_EXEMPTIONS.test(combined)) {
      return { requiresApproval: false, category: "SAFE", reason: "" };
    }

    // 4. Full payment widget/field pattern check (credit card, CVV, Stripe, PayPal, etc.)
    for (const pat of PAYMENT_PATTERNS) {
      if (pat.test(combined)) {
        return {
          requiresApproval: true,
          category: "PAYMENT_OR_PURCHASE",
          reason: `Detected potential financial/purchase action matching "${combined.match(pat)?.[0] || "payment"}".`
        };
      }
    }
    return { requiresApproval: false, category: "SAFE", reason: "" };
  }

  /**
   * Compute a deterministic loop signature for stuck-loop detection.
   */
  function computeLoopSignature({ url = "", actionType = "", targetId = "", actionArg = "", domFingerprint = "" } = {}) {
    let normUrl = String(url || "").split("#")[0];
    try {
      const u = new URL(normUrl);
      normUrl = `${u.origin}${u.pathname}${u.search}`;
    } catch {}
    const normArg = String(actionArg || "").trim().toLowerCase().slice(0, 80);
    return [normUrl, String(actionType || "").toUpperCase(), String(targetId || ""), normArg, String(domFingerprint || "")].join("|");
  }

  function evaluateStuckLoop(historySignatures = [], nextSignature = "") {
    if (!nextSignature) return { status: "OK", consecutive: 0, total: 0 };
    let consecutive = 1;
    for (let i = historySignatures.length - 1; i >= 0; i--) {
      if (historySignatures[i] === nextSignature) consecutive++;
      else break;
    }
    let total = 1;
    for (const sig of historySignatures) {
      if (sig === nextSignature) total++;
    }
    if (consecutive >= 3 || total >= 6) {
      return {
        status: "PAUSE_STUCK",
        consecutive,
        total,
        message: `Possible stuck loop detected after repeated identical actions (${consecutive} consecutive, ${total} total).`
      };
    }
    if (consecutive === 2) {
      return {
        status: "WARN_REPEAT",
        consecutive,
        total,
        message: "Your previous action produced no page change. Choose a different element, scroll, or explain why you cannot proceed."
      };
    }
    return { status: "OK", consecutive, total };
  }

  /**
   * Build an adaptive page text excerpt within a 12,000-char budget that preserves
   * active modal text, top/main body, and bottom-of-page pricing/footnote/terms disclosures.
   */
  function buildAdaptivePageExcerpt(visibleText, maxChars = 12000) {
    const raw = String(visibleText || "").trim();
    if (!raw) return "";
    if (raw.length <= maxChars) return raw;

    const topBudget = Math.floor(maxChars * 0.68);
    const tailBudget = maxChars - topBudget - 80;
    const head = raw.slice(0, topBudget).trim();

    const lines = raw.slice(topBudget).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const priorityKeywords = /\b(?:fee|fees|total|subtotal|tax|shipping|price|pricing|billing|renewal|auto[- ]?renew|cancel|cancellation|terms|conditions|footnote|disclosure|refund|disclaimer|charge|annual|monthly|per\s+month|per\s+year|\$\d)/i;
    const priorityLines = lines.filter((l) => priorityKeywords.test(l));
    const tailRaw = raw.slice(Math.max(topBudget, raw.length - Math.floor(tailBudget * 0.65))).trim();

    let footnoteSection = "";
    if (priorityLines.length > 0) {
      footnoteSection = priorityLines.join("\n").slice(0, Math.floor(tailBudget * 0.55));
    }
    const combinedTail = [footnoteSection, tailRaw].filter(Boolean).join("\n").slice(0, tailBudget);
    return `${head}\n\n[...middle content omitted for length...]\n\n[FOOTNOTES / TERMS / BOTTOM OF PAGE]:\n${combinedTail}`;
  }

  /**
   * Match an iframe URL/origin strictly without blindly defaulting to visibleTopIframes[0].
   */
  function matchSubframeToIframe(subframeUrl, visibleTopIframes = []) {
    if (!Array.isArray(visibleTopIframes) || visibleTopIframes.length === 0) {
      return { matched: null, reason: "NO_VISIBLE_IFRAMES" };
    }
    const sfUrl = String(subframeUrl || "").trim();
    const norm = (u) => String(u || "").split("#")[0].replace(/\/+$/, "");

    if (sfUrl) {
      const exact = visibleTopIframes.find((ifr) => ifr.src && norm(ifr.src) === norm(sfUrl));
      if (exact) return { matched: exact, reason: "EXACT_URL" };

      if (sfUrl.startsWith("http")) {
        try {
          const sfOrigin = new URL(sfUrl).origin;
          const sameOrigin = visibleTopIframes.filter((ifr) => {
            if (!ifr.src || !ifr.src.startsWith("http")) return false;
            try { return new URL(ifr.src).origin === sfOrigin; } catch { return false; }
          });
          if (sameOrigin.length === 1) {
            return { matched: sameOrigin[0], reason: "UNIQUE_ORIGIN" };
          }
        } catch {}
      }
    }

    if (visibleTopIframes.length === 1) {
      return { matched: visibleTopIframes[0], reason: "SINGLE_VISIBLE_IFRAME" };
    }

    return { matched: null, reason: "IFRAME_NOT_MATCHED" };
  }

  /**
   * Multi-session chat history helpers (pure, unit-testable).
   */
  function createConversationSession(title = "New conversation", now = Date.now()) {
    const rand = Math.random().toString(36).slice(2, 8);
    return {
      id: `conv_${now}_${rand}`,
      title: String(title || "New conversation").slice(0, 60),
      createdAt: now,
      updatedAt: now,
      messages: []
    };
  }

  function migrateLegacyHistory(raw) {
    if (!Array.isArray(raw) || raw.length === 0) return [];
    const first = raw[0];
    if (first && typeof first === "object" && Array.isArray(first.messages) && first.id) {
      return raw.slice(-30);
    }
    const firstUser = raw.find((e) => e && e.role === "user" && e.text);
    const session = createConversationSession(firstUser ? firstUser.text : "Previous conversation", first?.ts || Date.now());
    session.messages = raw.slice(-80);
    session.updatedAt = raw[raw.length - 1]?.ts || session.createdAt;
    return [session];
  }

  // =========================================================================
  // Gemini 3.5 Flash-Lite Calibrated Hyperparameters & Structured Controls
  // =========================================================================

  const THINKING_PROFILES = {
    router: { thinkingLevel: "LOW", temperature: 0.0, maxOutputTokens: 2048 },
    action: { thinkingLevel: "LOW", temperature: 0.1, maxOutputTokens: 2048 },
    action_recovery: { thinkingLevel: "MEDIUM", temperature: 0.1, maxOutputTokens: 4096 },
    answer: { thinkingLevel: "MEDIUM", temperature: 0.1, maxOutputTokens: 4096 },
    answer_deep: { thinkingLevel: "HIGH", temperature: 0.1, maxOutputTokens: 6144 },
    critic: { thinkingLevel: "MEDIUM", temperature: 0.0, maxOutputTokens: 4096 },
    transform: { thinkingLevel: "LOW", temperature: 0.5, maxOutputTokens: 4096 },
    conversational: { thinkingLevel: "LOW", temperature: 0.5, maxOutputTokens: 2048 },
    summarize: { thinkingLevel: "MEDIUM", temperature: 0.1, maxOutputTokens: 4096 }
  };

  function getThinkingProfile(role = "action") {
    const profile = THINKING_PROFILES[role] || THINKING_PROFILES.action;
    return { ...profile };
  }

  const AGENT_DECISION_RESPONSE_SCHEMA = {
    type: "OBJECT",
    properties: {
      visualCheck: { type: "STRING" },
      thought: { type: "STRING" },
      checklist: {
        type: "ARRAY",
        items: { type: "STRING" }
      },
      actionType: {
        type: "STRING",
        enum: ["CLICK", "SELECT", "TYPE", "SCROLL", "NAVIGATE", "ASK_USER", "FINISH"]
      },
      targetId: { type: "STRING" },
      value: { type: "STRING" },
      pressEnter: { type: "BOOLEAN" },
      evidenceNotes: {
        type: "ARRAY",
        items: { type: "STRING" }
      },
      summary: { type: "STRING" }
    },
    required: ["visualCheck", "thought", "checklist", "actionType", "targetId", "value", "pressEnter", "evidenceNotes", "summary"]
  };

  const VALID_ACTION_TYPES = new Set(["CLICK", "SELECT", "TYPE", "SCROLL", "NAVIGATE", "ASK_USER", "FINISH"]);

  function createEnclaveNonce() {
    if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
      const bytes = new Uint8Array(6);
      crypto.getRandomValues(bytes);
      return Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
    }
    return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  }

  function wrapUntrustedContent(label, content, nonce) {
    const safeNonce = String(nonce || createEnclaveNonce());
    const safeLabel = String(label || "PAGE_DATA").toUpperCase();
    const body = String(content || "").replaceAll(`<<<END_UNTRUSTED_CONTENT_${safeNonce}>>>`, "[REDACTED_DELIMITER]");
    return `<<<UNTRUSTED_CONTENT_${safeNonce} type="${safeLabel}">>>\n${body}\n<<<END_UNTRUSTED_CONTENT_${safeNonce}>>>`;
  }

  function normalizeTagId(raw) {
    const t = String(raw || "").trim();
    if (!t || t.toLowerCase() === "none" || t.toLowerCase() === "null") return "";
    if (/^\[[a-zA-Z0-9_\-]+\]$/.test(t)) return t;
    if (/^[a-zA-Z0-9_\-]+$/.test(t)) return `[${t}]`;
    return t;
  }

  /**
   * Strictly parse JSON agent step decision produced with responseSchema.
   * Never guesses FINISH from loose text.
   */
  function parseStructuredAgentDecision(rawText) {
    const cleaned = String(rawText || "")
      .trim()
      .replace(/^```json\s*/i, "")
      .replace(/^```\s*/, "")
      .replace(/\s*```$/, "")
      .trim();

    if (cleaned.startsWith("{")) {
      try {
        const obj = JSON.parse(cleaned);
        if (obj && typeof obj === "object" && typeof obj.actionType === "string") {
          const actionType = obj.actionType.trim().toUpperCase();
          if (VALID_ACTION_TYPES.has(actionType)) {
            const checklist = Array.isArray(obj.checklist)
              ? obj.checklist.map((c) => String(c || "").trim()).filter(Boolean).slice(0, 6)
              : [];
            const evidenceNotes = Array.isArray(obj.evidenceNotes)
              ? obj.evidenceNotes.map((e) => String(e || "").trim()).filter(Boolean).slice(0, 12)
              : [];
            const valStr = typeof obj.value === "string" ? obj.value : "";
            const sumStr = typeof obj.summary === "string" ? obj.summary : "";
            const rawTarget = (actionType === "CLICK" || actionType === "SELECT" || actionType === "TYPE")
              ? normalizeTagId(obj.targetId)
              : "";
            return {
              parsedFromJson: true,
              visualCheck: String(obj.visualCheck || "").trim(),
              thought: String(obj.thought || "").trim(),
              checklist,
              actionType,
              targetId: rawTarget,
              actionArg: actionType === "FINISH" || actionType === "ASK_USER"
                ? (sumStr || valStr)
                : valStr,
              textToType: actionType === "TYPE" ? valStr : "",
              pressEnter: actionType === "TYPE" ? Boolean(obj.pressEnter) : false,
              evidenceNotes,
              summary: sumStr
            };
          }
        }
      } catch {
        // Fall through to legacy ACTION: line parser (never loose regex FINISH)
      }
    }

    // Strict fallback ONLY for explicit "ACTION:" formatted lines (no loose FINISH guess)
    const legacy = parseAgentDecision(rawText);
    return {
      ...legacy,
      parsedFromJson: false,
      evidenceNotes: [],
      summary: legacy.actionType === "FINISH" ? legacy.actionArg : ""
    };
  }

  /**
   * Conditional screenshot capture policy to reduce token cost and latency
   * while preserving visual fidelity whenever layout, modals, or errors matter.
   */
  function shouldCaptureScreenshot({
    step = 1,
    hasActiveModal = false,
    lastActionFailed = false,
    urlChanged = false,
    isVisualQuery = false,
    domChangedSignificantly = false,
    lastActionType = "",
    tabUnfocused = false
  } = {}) {
    if (tabUnfocused) return { capture: false, reason: "TAB_UNFOCUSED" };
    if (step <= 1) return { capture: true, reason: "INITIAL_STEP" };
    if (hasActiveModal) return { capture: true, reason: "ACTIVE_MODAL" };
    if (lastActionFailed) return { capture: true, reason: "FAILURE_RECOVERY" };
    if (urlChanged) return { capture: true, reason: "POST_NAVIGATION" };
    if (isVisualQuery) return { capture: true, reason: "VISUAL_QUERY" };
    if (domChangedSignificantly) return { capture: true, reason: "DOM_CHANGED" };
    if (String(lastActionType || "").toUpperCase() === "SCROLL") return { capture: false, reason: "SCROLL_STEP" };
    return { capture: false, reason: "VIEWPORT_UNCHANGED" };
  }

  function computeDomDelta(prevDom, currDom) {
    if (!prevDom || !currDom) {
      return { urlChanged: true, countDelta: 0, textLengthDelta: 0, modalChanged: false, significant: true, summary: "Initial snapshot." };
    }
    const urlChanged = (prevDom.url || "") !== (currDom.url || "");
    const prevCount = Number(prevDom.interactiveElementsCount || 0);
    const currCount = Number(currDom.interactiveElementsCount || 0);
    const countDelta = currCount - prevCount;
    const prevLen = String(prevDom.visiblePageText || "").length;
    const currLen = String(currDom.visiblePageText || "").length;
    const textLengthDelta = currLen - prevLen;
    const modalChanged = Boolean(prevDom.hasActiveModal) !== Boolean(currDom.hasActiveModal);
    const significant = urlChanged || modalChanged || Math.abs(countDelta) >= 3 || Math.abs(textLengthDelta) >= 400;
    const parts = [];
    if (urlChanged) parts.push(`URL changed to ${currDom.url || "unknown"}`);
    if (modalChanged) parts.push(currDom.hasActiveModal ? "Modal opened" : "Modal closed");
    if (countDelta !== 0) parts.push(`Interactive elements ${countDelta > 0 ? "+" : ""}${countDelta} (${currCount} total)`);
    if (textLengthDelta !== 0) parts.push(`Text chars ${textLengthDelta > 0 ? "+" : ""}${textLengthDelta}`);
    return {
      urlChanged,
      countDelta,
      textLengthDelta,
      modalChanged,
      significant,
      summary: parts.length > 0 ? parts.join("; ") : "No material DOM delta since previous step."
    };
  }

  function createWorkingMemory(goal = "") {
    return {
      goal: String(goal || "").slice(0, 600),
      plan: [],
      scratchpad: [],
      visitedUrls: [],
      lastFailure: null,
      blockedTargetId: null,
      domDelta: "Initial step"
    };
  }

  function updateWorkingMemory(memory, patch = {}) {
    const base = memory ? { ...memory } : createWorkingMemory(patch.goal || "");
    if (Array.isArray(patch.plan) && patch.plan.length > 0) {
      base.plan = patch.plan.map((p) => String(p || "").trim()).filter(Boolean).slice(0, 6);
    }
    if (Array.isArray(patch.evidenceNotes) && patch.evidenceNotes.length > 0) {
      const seen = new Set(base.scratchpad || []);
      const next = [...(base.scratchpad || [])];
      for (const note of patch.evidenceNotes) {
        const clean = String(note || "").trim().slice(0, 220);
        if (clean && !seen.has(clean)) {
          seen.add(clean);
          next.push(clean);
        }
      }
      base.scratchpad = next.slice(-16);
    }
    if (patch.visitedUrl) {
      const url = String(patch.visitedUrl).split("#")[0].slice(0, 240);
      if (url && !(base.visitedUrls || []).includes(url)) {
        base.visitedUrls = [...(base.visitedUrls || []), url].slice(-20);
      }
    }
    if ("lastFailure" in patch) {
      base.lastFailure = patch.lastFailure || null;
    }
    if ("blockedTargetId" in patch) {
      base.blockedTargetId = patch.blockedTargetId || null;
    }
    if (typeof patch.domDelta === "string") {
      base.domDelta = patch.domDelta.slice(0, 300);
    }
    return base;
  }

  function validateActionInvariants(decision, domElementsMap, lastFailure = null) {
    if (!decision || !VALID_ACTION_TYPES.has(decision.actionType)) {
      return { ok: false, code: "INVALID_ACTION_TYPE", reason: "Action type must be one of CLICK, SELECT, TYPE, SCROLL, NAVIGATE, ASK_USER, FINISH." };
    }
    const { actionType, targetId, actionArg } = decision;
    if (actionType === "FINISH" || actionType === "ASK_USER" || actionType === "SCROLL") {
      return { ok: true, code: "OK", reason: "" };
    }
    if (actionType === "NAVIGATE") {
      if (!/^https?:\/\//i.test(String(actionArg || "").trim())) {
        return { ok: false, code: "INVALID_URL", reason: "NAVIGATE requires an http:// or https:// URL." };
      }
      return { ok: true, code: "OK", reason: "" };
    }
    if (!targetId) {
      return { ok: false, code: "MISSING_TARGET_ID", reason: `${actionType} requires a valid live [tag_id] from INTERACTIVE ELEMENTS.` };
    }
    if (lastFailure && lastFailure.blockedTargetId && lastFailure.blockedTargetId === targetId && lastFailure.actionType === actionType) {
      return { ok: false, code: "BLOCKED_RETRY_TARGET", reason: `Target ${targetId} failed on the immediately preceding step (${lastFailure.reason || "error"}). Choose a different element or SCROLL.` };
    }
    const meta = domElementsMap && typeof domElementsMap.get === "function" ? domElementsMap.get(targetId) : null;
    if (domElementsMap && domElementsMap.size > 0 && !meta) {
      return { ok: false, code: "STALE_TARGET_ID", reason: `Target ${targetId} is not present in the current live INTERACTIVE ELEMENTS list.` };
    }
    if (meta && meta.disabled) {
      return { ok: false, code: "DISABLED_ELEMENT", reason: `Target ${targetId} is currently disabled.` };
    }
    if (actionType === "CLICK" && meta && (meta.tag === "select" || targetId.includes("select_") || targetId.startsWith("[select"))) {
      const opts = Array.isArray(meta.options)
        ? meta.options.slice(0, 12).map((o) => `"${o.text || o.value}"`).join(", ")
        : "";
      return {
        ok: false,
        code: "SELECT_REQUIRES_SELECT_ACTION",
        reason: `Element ${targetId} is a <select> dropdown. Use actionType "SELECT" with exact option label in value.${opts ? ` Available options: ${opts}` : ""}`
      };
    }
    if (actionType === "SELECT" && !String(actionArg || "").trim()) {
      return { ok: false, code: "EMPTY_SELECT_VALUE", reason: `SELECT on ${targetId} requires a non-empty option label or value.` };
    }
    return { ok: true, code: "OK", reason: "" };
  }

  /**
   * Rolling 60-second start-to-start token bucket pacer (safe default: 14 RPM for Gemini free tier).
   */
  class TokenBucketPacer {
    constructor(maxRequestsPerMinute = 14, windowMs = 60000) {
      this.maxRequestsPerMinute = Math.max(1, maxRequestsPerMinute);
      this.windowMs = windowMs;
      this.startTimestamps = [];
    }

    computeWaitMs(now = Date.now()) {
      this.startTimestamps = this.startTimestamps.filter((ts) => now - ts < this.windowMs);
      if (this.startTimestamps.length < this.maxRequestsPerMinute) {
        return 0;
      }
      const oldest = this.startTimestamps[0];
      return Math.max(0, this.windowMs - (now - oldest) + 25);
    }

    recordStart(now = Date.now()) {
      this.startTimestamps = this.startTimestamps.filter((ts) => now - ts < this.windowMs);
      this.startTimestamps.push(now);
    }
  }

  return {
    LOCKED_MODEL,
    THINKING_PROFILES,
    AGENT_DECISION_RESPONSE_SCHEMA,
    normalizeProxyUrl,
    fingerprintApiKey,
    classifyGeminiError,
    detectUnsupportedSurface,
    extractQuotedArgument,
    stripListPrefix,
    parseAgentDecision,
    parseStructuredAgentDecision,
    getThinkingProfile,
    createEnclaveNonce,
    wrapUntrustedContent,
    shouldCaptureScreenshot,
    computeDomDelta,
    createWorkingMemory,
    updateWorkingMemory,
    validateActionInvariants,
    TokenBucketPacer,
    assessConsequentialAction,
    computeLoopSignature,
    evaluateStuckLoop,
    buildAdaptivePageExcerpt,
    matchSubframeToIframe,
    createConversationSession,
    migrateLegacyHistory
  };
});
