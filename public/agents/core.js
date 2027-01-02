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
          : "Gemini did not answer in time. It may be busy: please try again."
      };
    }
    if (status === 404 || lower.includes("not found") || lower.includes("not_found")) {
      return {
        code: "MODEL_UNAVAILABLE",
        retryable: false,
        message: `The locked model ${LOCKED_MODEL} is unavailable or not accessible for this API key.`
      };
    }
    if (isProxy && (status === 401 || status === 403) && /proxy|unauthorized|forbidden/.test(lower)) {
      return {
        code: "PROXY_AUTH_REQUIRED",
        retryable: false,
        message: "Your Server Proxy refused this request. Enter its access token (SIDEKICK_PROXY_SECRET) in Settings → Server Access Token."
      };
    }
    if ((status === 400 || status === 413) && /too (?:long|large)|exceeds the maximum|token count|payload size|request entity/.test(lower)) {
      return {
        code: "TOO_LONG",
        retryable: false,
        message: "This page or file is too long for Gemini. Select the part you mean and ask again, or start a new chat."
      };
    }
    if (status === 400 && !/api[_ ]key|credential|unauthenticated/.test(lower) && msg.trim()) {
      let detail = msg;
      try { detail = JSON.parse(msg)?.error?.message || msg; } catch {}
      return {
        code: "BAD_REQUEST",
        retryable: false,
        message: /location is not supported/i.test(detail)
          ? "Google does not offer the Gemini API in your country or region."
          : `Gemini did not accept this request: ${String(detail).replace(/\s+/g, " ").slice(0, 240)}`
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
        message: "Could not reach Gemini. Check your internet connection and try again."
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
  function assessConsequentialAction(input = {}) {
    // A bare label string is accepted so a caller can never silently get "SAFE" for the wrong argument shape.
    const params = typeof input === "string" ? { elementMeta: { text: input } } : (input || {});
    const { actionType = "CLICK", elementMeta = null, actionArg = "", textToType = "" } = params;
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

  // Labels that commit something, wherever the verb appears in a short label.
  const COMMIT_ANYWHERE_RE = /\b(?:confirm|send|transfer|authori[sz]e|publish)\b/i;
  // Labels that commit something only when they lead the label ("Submit", not "How to submit a claim").
  const COMMIT_LEADING_RE = /^\W*(?:submit|delete|withdraw|donate|approve|finali[sz]e|place\s+(?:my\s+)?bid|bid\s+now|book\s+(?:now|it)|reserve\s+now|sign\s+(?:and|&)\s+\w+|accept\s+(?:and|&)\s+\w+|(?:post|reply|comment)(?:\s+(?:now|reply|comment|update|all))?\W*$)/i;

  const word = (list) => new RegExp(`(?<![\\p{L}])(?:${list})(?![\\p{L}])`, "iu");

  // Buttons that spend money, book something or throw something away. Always ask.
  const HARD_COMMIT_RES = [
    /^\W*(?:book|reserve)(?:\s+(?:now|it|this|that|a|an|the|your|my|for|flights?|rooms?|hotels?|tables?|tickets?|seats?|appointments?|trips?|stays?|cars?|tours?|with|later)\b.*)?\W*$/i,
    /^\W*(?:get\s+it\s+now|start\s+(?:my\s+|your\s+)?(?:free\s+)?trial|try\s+(?:it\s+)?free|claim\s+(?:my\s+|your\s+)?(?:offer|trial)|upgrade|renew|proceed\s+to\s+(?:payment|pay|checkout)|continue\s+to\s+(?:payment|checkout)|complete\s+(?:order|booking|payment|reservation)|make\s+(?:a\s+|an\s+)?(?:payment|offer)|place\s+\w+|top\s+up|add\s+funds|deploy)\b/i,
    /^\W*(?:empty\s+(?:trash|bin|cart|folder)|erase|wipe|discard|deactivate|disable\s+(?:my\s+)?account|factory\s+reset|terminate|revoke|cancel\s+(?:my\s+|the\s+|this\s+)?(?:order|booking|reservation|appointment|membership|plan|trip|flight|account)|log\s?out\s+(?:of\s+)?(?:all|everywhere)|merge(?:\s+(?:pull\s+request|branch|now))?\W*$)\b/i
  ];
  const FOREIGN_COMMIT_RE = new RegExp([
    word("comprar?|cómpral[oa]|pagar?|reservar?|enviar|eliminar|borrar(?! filtros?)|confirmar|suscribir(?:se|me)|publicar|transferir|finalizar (?:la )?compra|realizar pedido|hacer pedido|finalizar pedido|excluir|apagar|assinar|finalizar").source, // Spanish, Portuguese
    word("acheter|payer|commander|réserver|envoyer|supprimer|confirmer|valider|s['’]abonner|publier|résilier|virer").source, // French
    word("kaufen|bezahlen|zahlen|bestellen|buchen|reservieren|senden|absenden|abschicken|löschen|bestätigen|abonnieren|kündigen|überweisen|veröffentlichen").source, // German
    word("acquista|compra|paga|ordina|prenota|invia|elimina|conferma|abbonati|pubblica|trasferisci").source, // Italian
    word("kopen|betalen|boeken|verzenden|versturen|verwijderen|bevestigen").source, // Dutch
    word("купить|оплатить|заказать|отправить|удалить|подтвердить|забронировать").source,
    "购买|購買|支付|付款|下单|下單|提交订单|删除|刪除|发送|發送|預訂|预订|购入|購入|注文|支払|送信|削除|予約|구매|결제|주문|삭제|보내기|예약"
  ].join("|"), "iu");
  // Buttons that change something but can be what the user just asked for. Ask unless the request says so.
  const SOFT_COMMITS = [
    [/^\W*(?:remove|take\s+off|clear\s+all)\b/i, /\b(?:remov|delet|clear|take\s+off|get\s+rid|empty)/i],
    [/^\W*reset\b/i, /\breset/i],
    [/^\W*(?:share|tweet|repost|retweet|invite)\b/i, /\b(?:shar|tweet|repost|retweet|invit)/i],
    [/^\W*(?:sign\s+up|create\s+(?:my\s+|an\s+)?account|register|join(?:\s+(?:now|group|team|waitlist))?\W*$)/i, /\b(?:sign\s?-?\s?up|create|regist|join|account)/i],
    [/^\W*(?:apply\s+(?:for|now|to)|submit)\b/i, /\b(?:apply|applic|submit)/i],
    [/^\W*(?:accept|i\s+(?:agree|accept)|agree|decline)\b/i, /\b(?:accept|agree|declin|cookie|terms)/i],
    [/^\W*(?:unsubscribe|leave|block|report|unfollow|unfriend|archive|finish)\b/i, /\b(?:unsubscrib|leav|block|report|unfollow|unfriend|archiv|finish|complete|submit)/i]
  ];

  /** Extra reasons to ask before pressing a button. `objective` is the user's own request, never page text. */
  function assessButtonLabel(label, { objective = "", aboutCookies = false } = {}) {
    const text = String(label || "").replace(/\s+/g, " ").trim();
    if (!text || text.length > 60) return "";
    if (HARD_COMMIT_RES.some((re) => re.test(text)) || (text.length <= 40 && FOREIGN_COMMIT_RE.test(text))) return `"${text}" looks like it orders, books or deletes something.`;
    const soft = SOFT_COMMITS.find(([re]) => re.test(text));
    if (!soft || soft[1].test(objective) || (aboutCookies && /^\W*(?:accept|i\s+(?:agree|accept)|agree|decline)/i.test(text))) return "";
    return `"${text}" changes something you did not mention.`;
  }

  function isCommitLabel(label) {
    const text = String(label || "").replace(/\s+/g, " ").trim();
    if (!text) return false;
    return (text.length <= 80 && COMMIT_ANYWHERE_RE.test(text)) || COMMIT_LEADING_RE.test(text);
  }

  const POINTER_ACTIONS = new Set(["CLICK", "DOUBLE_CLICK", "RIGHT_CLICK"]);
  const KEY_ACTIONS = new Set(["KEY_PRESS", "SHORTCUT", "PRESS_KEY", "HOTKEY"]);

  function classifyActivationKey(keyArg) {
    const raw = String(keyArg || "");
    if (/^[\r\n]+$/.test(raw)) return "ENTER";
    if (/^ +$/.test(raw)) return "SPACE";
    const parts = raw.split("+").map((p) => p.trim().toLowerCase()).filter(Boolean);
    const last = (parts[parts.length - 1] || "").replace(/[\s_-]/g, "");
    if (last === "enter" || last === "return" || last === "numpadenter") return parts.length > 1 ? "MOD_ENTER" : "ENTER";
    if (last === "space" || last === "spacebar") return "SPACE";
    return "";
  }

  /**
   * The single approval rule for every action the agent or a macro can take.
   *
   * elementMeta: what the DOM scan said the target is.
   * live: what is really at the click point / has keyboard focus right now
   *       (see describeActionTarget in content.js), or null if it could not be read.
   * Unknown targets ask the user instead of being assumed safe.
   */
  function assessActionRisk({ actionType = "CLICK", elementMeta = null, live = null, actionArg = "", textToType = "", pressEnter = false, detail = "", objective = "" } = {}) {
    const act = String(actionType || "").toUpperCase();
    const safe = { requiresApproval: false, category: "SAFE", reason: "" };
    const ask = (category, reason) => ({ requiresApproval: true, category, reason });

    if (act === "DIALOG_RESPONSE") {
      return /^accept/i.test(String(actionArg || "").trim())
        ? ask("DIALOG_ACCEPT", `Accepting a browser dialog${detail ? `: "${String(detail).slice(0, 160)}"` : "."}`)
        : safe;
    }
    if (act === "CLOSE_TAB") {
      return ask("CLOSE_TAB", `Closing a tab can lose unsaved work${detail ? `: "${String(detail).slice(0, 120)}"` : "."}`);
    }

    const isKey = KEY_ACTIONS.has(act);
    const isPointer = POINTER_ACTIONS.has(act);
    const isType = act === "TYPE";
    if (!isKey && !isPointer && !isType && act !== "SELECT" && act !== "SELECT_OPTION" && act !== "DRAG_AND_DROP") return safe;

    const assessMeta = (meta) => {
      if (!meta) return safe;
      const base = assessConsequentialAction({ actionType: act, elementMeta: meta, actionArg: isKey ? "" : actionArg, textToType });
      if (base.requiresApproval) return base;
      if (isPointer || isKey || act === "DRAG_AND_DROP" || meta.isButton) {
        const hit = [meta.text, meta.ariaLabel, meta.title].find(isCommitLabel);
        if (hit) return ask("COMMIT_ACTION", `"${String(hit).trim().slice(0, 60)}" looks like it commits or sends something.`);
        // Links only open a page, and boxes only take input: this is about buttons
        const isField = ["input", "textarea", "select", "label"].includes(meta.tag) && !meta.isButton;
        if (!isField && !(meta.tag === "a" && meta.opensPage)) {
          const why = [meta.text, meta.ariaLabel, meta.title].map((l) => assessButtonLabel(l, { objective, aboutCookies: Boolean(live?.aboutCookies) })).find(Boolean);
          if (why) return ask("COMMIT_ACTION", why);
        }
      }
      return safe;
    };

    // What pressing Enter would trigger from the focused / typed-into element.
    const assessEnter = () => {
      if (!live || live.kind === "opaque") return ask("UNREADABLE_TARGET", "Pressing Enter here may submit something, and Sidekick cannot read what has focus.");
      if (live.kind === "none") return safe;
      if (live.formHasPayment) return ask("PAYMENT_OR_PURCHASE", "Pressing Enter would submit a form that contains payment fields.");
      if (live.isComposer) return ask("COMMIT_ACTION", "Pressing Enter here may send or post a message.");
      if (live.submitLabel) {
        const submit = assessMeta({ text: live.submitLabel });
        const hit = submit.requiresApproval || isCommitLabel(live.submitLabel);
        if (hit) return ask(submit.category === "SAFE" ? "COMMIT_ACTION" : submit.category, `Pressing Enter would trigger "${String(live.submitLabel).slice(0, 60)}".`);
      }
      return safe;
    };

    if (isKey) {
      const key = classifyActivationKey(actionArg);
      if (!key) return safe;
      if (key === "MOD_ENTER") return ask("COMMIT_ACTION", `"${actionArg}" is a common send/submit shortcut.`);
      if (live?.isButton) {
        const btn = assessMeta(live);
        if (btn.requiresApproval) return btn;
        return live.isSubmit ? assessEnter() : safe;
      }
      return key === "ENTER" ? assessEnter() : safe;
    }

    // Judge the scanned element AND what is really under the pointer: either one can trigger approval.
    const scanned = assessMeta(elementMeta);
    if (scanned.requiresApproval) return scanned;
    const actual = assessMeta(live);
    if (actual.requiresApproval) return actual;

    if (isType) return pressEnter || /[\r\n]/.test(String(textToType || "")) ? assessEnter() : safe;

    if (isPointer) {
      if (live?.isSubmit && live.formHasPayment) {
        return ask("PAYMENT_OR_PURCHASE", "This button submits a form that contains payment fields.");
      }
      if (live?.isSubmit && live.formHasAddress) {
        return ask("SENDS_PERSONAL_DETAILS", "This button sends a form that contains a postal address.");
      }
      if (live?.isButton && !live.isInput && ![elementMeta, live].some((m) => m && (m.text || m.ariaLabel || m.title))) {
        if (live.iconHint !== "harmless") return ask("UNREADABLE_TARGET", live.iconHint ? `This button has no name. Its picture suggests "${live.iconHint}".` : "This button has no name, so Sidekick cannot tell what it does.");
      }
      const hasLabel = [elementMeta, live].some((m) => m && (m.text || m.ariaLabel || m.title));
      const scannedLabel = elementMeta && (elementMeta.text || elementMeta.ariaLabel || elementMeta.title);
      if ((!hasLabel && !elementMeta) || (live?.kind === "opaque" && !scannedLabel)) {
        return ask("UNREADABLE_TARGET", "Sidekick cannot read what is at this spot, so it cannot tell what the click does.");
      }
    }
    return safe;
  }

  /** Hosts a macro was recorded on. Empty = unknown (the runner must ask first). */
  function getMacroHosts(macro) {
    const hosts = new Set();
    for (const step of Array.isArray(macro?.steps) ? macro.steps : []) {
      try { if (step?.url) hosts.add(new URL(step.url).hostname.toLowerCase()); } catch {}
    }
    const first = String(macro?.urlPattern || "").trim().split(/[\s(]/)[0].replace(/^https?:\/\//i, "").split("/")[0].toLowerCase();
    if (first && !first.includes("*")) hosts.add(first.split(":")[0]);
    return Array.from(hosts);
  }

  /** Auth header for the user's own server. Only ever sent to the origin saved in Settings. */
  function buildProxyAuthHeaders(requestUrl, savedProxyUrl, secret) {
    const token = String(secret || "").trim();
    if (!token || !savedProxyUrl) return {};
    try {
      return new URL(requestUrl).origin === new URL(savedProxyUrl).origin ? { "x-sidekick-auth": token } : {};
    } catch {
      return {};
    }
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
      const single = visibleTopIframes[0];
      if (sfUrl.startsWith("http") && single.src && single.src.startsWith("http")) {
        try {
          if (new URL(sfUrl).origin !== new URL(single.src).origin) {
            return { matched: null, reason: "IFRAME_ORIGIN_MISMATCH" };
          }
        } catch {}
      }
      return { matched: single, reason: "SINGLE_VISIBLE_IFRAME" };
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
    router: { thinkingLevel: "MEDIUM", maxOutputTokens: 32768 },
    action: { thinkingLevel: "MEDIUM", maxOutputTokens: 32768 },
    action_recovery: { thinkingLevel: "HIGH", maxOutputTokens: 65536 },
    answer: { thinkingLevel: "HIGH", maxOutputTokens: 65536 },
    answer_deep: { thinkingLevel: "HIGH", maxOutputTokens: 65536 },
    critic: { thinkingLevel: "HIGH", maxOutputTokens: 65536 },
    transform: { thinkingLevel: "HIGH", maxOutputTokens: 65536 },
    conversational: { thinkingLevel: "HIGH", maxOutputTokens: 65536 },
    summarize: { thinkingLevel: "HIGH", maxOutputTokens: 65536 }
  };

  // adaptiveThinking is used while operating a page. Google advises medium or high for multi-step
  // tool use (minimal makes the model stop early), and has deprecated temperature on all of these.
  const MODEL_CAPABILITIES = {
    "gemini-3.5-flash-lite": { maxThinking: "HIGH", adaptiveThinking: "MEDIUM", supportsTemperature: false, supportsMinimal: true },
    "gemini-helium": { maxThinking: "XHIGH", adaptiveThinking: "MEDIUM", supportsTemperature: false, supportsMinimal: true },
    "gemini-4-hydrogen": { maxThinking: "XHIGH", adaptiveThinking: "MEDIUM", supportsTemperature: false, supportsMinimal: false },
    "gemini-flash-latest": { maxThinking: "HIGH", adaptiveThinking: "MEDIUM", supportsTemperature: false, supportsMinimal: false }
  };

  function getModelThinkingForRole(modelId = LOCKED_MODEL, role = "answer") {
    const caps = MODEL_CAPABILITIES[modelId] || MODEL_CAPABILITIES[LOCKED_MODEL];
    if (role === "action_recovery") return "HIGH";
    const isAction = role === "action" || role === "action_route" || role === "router";
    return isAction ? caps.adaptiveThinking : caps.maxThinking;
  }

  function sanitizeModelThinkingLevel(modelId = LOCKED_MODEL, level) {
    const caps = MODEL_CAPABILITIES[modelId] || MODEL_CAPABILITIES[LOCKED_MODEL];
    if (!level) return undefined;
    let upper = String(level).trim().toUpperCase();
    if (!["MINIMAL", "LOW", "MEDIUM", "HIGH", "XHIGH"].includes(upper)) return undefined;
    if (upper === "MINIMAL" && !caps.supportsMinimal) upper = "LOW";
    if (upper === "XHIGH" && caps.maxThinking !== "XHIGH") upper = caps.maxThinking;
    return upper;
  }

  function supportsModelTemperature(modelId = LOCKED_MODEL) {
    const caps = MODEL_CAPABILITIES[modelId];
    return caps ? caps.supportsTemperature : false;
  }

  /** Thinking tokens count against the output cap, so a small cap cuts the answer off or leaves it empty. */
  function outputTokenCap(thinkingLevel, requested = 0) {
    const floor = { MINIMAL: 8192, LOW: 16384, MEDIUM: 32768 }[thinkingLevel] || 65536;
    return Math.min(65536, Math.max(floor, Number(requested) || 0));
  }

  // =========================================================================
  // Chat: telling questions from browser tasks, conversation memory, answer checks
  // =========================================================================

  const POLITE_PREFIX = /^(?:(?:hey|hi|ok|okay|please|pls|now|then|so|just|sidekick|si|can you|could you|would you|will you|i want you to|i need you to|go ahead and|help me)\b[\s,]*)+/i;
  const BROWSER_COMMAND = new RegExp("^(?:" + [
    "(?:double[- ]?|right[- ]?)?click\\b", "tap\\b", "press\\s+(?!releases?\\b|coverage\\b)", "type\\s+(?!of\\b)", "fill\\b", "hover\\b", "drag\\b", "scroll\\b",
    "open\\s+(?!source\\b|issues?\\b|questions?\\b)", "go\\s*to\\b", "go\\s+(?:back|forward)\\b", "navigate\\b", "visit\\b", "browse\\b", "reload\\b", "refresh\\b",
    "search\\s+(?:for|google|the\\s+(?:web|internet))\\b", "google\\s+\\S", "(?:sign|log)\\s*(?:in|out|up)\\b", "submit\\b", "buy\\b", "purchase\\b",
    "add\\b.+\\bto\\s+(?:my\\s+|the\\s+)?(?:cart|basket|bag|wishlist)\\b", "switch\\s+(?:to|tabs?)\\b", "close\\s+(?:this|the|all|my)\\b", "cancel\\s+my\\b", "unsubscribe\\b"
  ].join("|") + ")", "i");

  /**
   * True only for a plain command to operate the browser. Everything else goes to the answer model,
   * which can still hand the request over to the browser agent when it really is a task.
   */
  function isBrowserTask(prompt) {
    return BROWSER_COMMAND.test(String(prompt || "").trim().replace(POLITE_PREFIX, ""));
  }

  /** Saved chat messages -> alternating Gemini turns that start with the user. */
  function toModelTurns(history, maxTurns = 16) {
    const turns = [];
    for (const m of (Array.isArray(history) ? history : []).slice(-maxTurns)) {
      const text = String(m?.text || "").trim();
      if (!text) continue;
      const role = m.role === "user" ? "user" : "model";
      const last = turns[turns.length - 1];
      if (last && last.role === role) last.parts[0].text += `\n\n${text}`;
      else if (last || role === "user") turns.push({ role, parts: [{ text }] });
    }
    // The new question is added as a user turn, so the history has to end with the model.
    if (turns.length > 0 && turns[turns.length - 1].role === "user") {
      turns.push({ role: "model", parts: [{ text: "(No reply was given.)" }] });
    }
    return turns;
  }

  function formatConversation(history, maxMessages = 8, maxChars = 1500) {
    return (Array.isArray(history) ? history : [])
      .filter((m) => m && String(m.text || "").trim())
      .slice(-maxMessages)
      .map((m) => `${m.role === "user" ? "User" : "Sidekick"}: ${String(m.text).trim().slice(0, maxChars)}`)
      .join("\n");
  }

  /** Reads a JSON object out of a model reply, tolerating code fences and text around it. */
  function parseModelJson(rawText) {
    const raw = String(rawText || "");
    const start = raw.indexOf("{");
    const end = raw.lastIndexOf("}");
    if (start === -1 || end <= start) return null;
    try {
      const obj = JSON.parse(raw.slice(start, end + 1));
      return obj && typeof obj === "object" ? obj : null;
    } catch {
      return null;
    }
  }

  /** Reads JSON that is still being written: everything that has arrived so far, with open strings and lists closed. */
  function parsePartialJson(rawText) {
    const s = String(rawText || "");
    let i = s.indexOf("{");
    if (i === -1) return null;
    const END = {};
    const space = () => { while (i < s.length && /\s/.test(s[i])) i++; };
    const readString = () => {
      let out = "";
      for (i++; i < s.length; i++) {
        if (s[i] === '"') { i++; return { text: out, closed: true }; }
        if (s[i] !== "\\") { out += s[i]; continue; }
        const code = s[i + 1] === "u" ? s.slice(i + 2, i + 6) : "";
        if (i + 1 >= s.length || (s[i + 1] === "u" && code.length < 4)) { i = s.length; break; }
        out += s[i + 1] === "u" ? String.fromCharCode(parseInt(code, 16)) : ({ n: "\n", t: "\t", r: "", b: "", f: "" }[s[i + 1]] ?? s[i + 1]);
        i += s[i + 1] === "u" ? 5 : 1;
      }
      return { text: out, closed: false };
    };
    const readValue = () => {
      space();
      if (i >= s.length) return END;
      if (s[i] === '"') return readString().text;
      if (s[i] === "{") {
        const obj = {};
        for (i++; ;) {
          space();
          if (s[i] === "}") { i++; return obj; }
          if (s[i] === ",") { i++; continue; }
          if (s[i] !== '"') return obj;
          const key = readString();
          space();
          if (!key.closed || s[i] !== ":") return obj;
          i++;
          const value = readValue();
          if (value === END) return obj;
          obj[key.text] = value;
        }
      }
      if (s[i] === "[") {
        const list = [];
        for (i++; ;) {
          space();
          if (s[i] === "]") { i++; return list; }
          if (s[i] === ",") { i++; continue; }
          const value = readValue();
          if (value === END) return list;
          list.push(value);
        }
      }
      const word = s.slice(i).match(/^[^\s,}\]]+/)?.[0] || "";
      i += Math.max(1, word.length);
      if (word === "true" || word === "false") return word === "true";
      return word === "null" || word === "" || Number.isNaN(Number(word)) ? (i >= s.length ? END : null) : Number(word);
    };
    const value = readValue();
    return value === END ? null : value;
  }

  /** How long Google asks us to wait, in seconds: from the header, or from the text of the error. 0 if it does not say. */
  function readRetryDelaySeconds(headerValue, bodyText) {
    const header = Number(headerValue);
    const text = String(bodyText || "");
    const found = text.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/) || text.match(/retry in (\d+(?:\.\d+)?)\s*s/i);
    const seconds = Number.isFinite(header) && header > 0 ? header : found ? Number(found[1]) + 0.5 : 0;
    return Math.min(60, Math.ceil(seconds));
  }

  /** Numbers of two digits or more in the answer that appear nowhere in the sources. */
  function findUnsupportedNumbers(answer, sources) {
    const numbersIn = (t) => (String(t || "").match(/\d[\d,]*(?:\.\d+)?/g) || []).map((n) => n.replace(/,/g, "").replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, ""));
    const known = new Set(numbersIn(sources));
    return [...new Set(numbersIn(answer))].filter((n) => n.length >= 2 && !known.has(n));
  }

  function getThinkingProfile(role = "action") {
    const profile = THINKING_PROFILES[role] || THINKING_PROFILES.action;
    return { ...profile };
  }

  const ESCALATION_ALLOWED_SET = new Set([
    "gemini-3.5-flash-lite",
    "gemini-helium",
    "gemini-4-hydrogen",
    "gemini-flash-latest"
  ]);

  function resolveEffectiveModel(requestedModel = "", _role = "action") {
    const clean = String(requestedModel || "").trim();
    if (ESCALATION_ALLOWED_SET.has(clean)) {
      return clean;
    }
    return LOCKED_MODEL;
  }

  /** Expects a hostname already normalised by URL(), which also converts forms like 0x7f.1 to 127.0.0.1. */
  function isPrivateHost(rawHost) {
    const host = String(rawHost || "").toLowerCase().replace(/\.$/, "");
    if (host.startsWith("[")) {
      // Only ordinary public IPv6 (2000::/3) is allowed. That excludes loopback, local, and IPv4-mapped addresses.
      return !/^\[[23][0-9a-f]{3}:/.test(host) || /^\[2002:/.test(host) || /^\[2001:(0:|:|db8:)/.test(host);
    }
    const v4 = host.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
    if (v4) {
      const [a, b, c] = v4.slice(1).map(Number);
      return a === 0 || a === 10 || a === 127 || a >= 224
        || (a === 100 && b >= 64 && b <= 127)
        || (a === 169 && b === 254)
        || (a === 172 && b >= 16 && b <= 31)
        || (a === 192 && (b === 168 || (b === 0 && c === 0)))
        || (a === 198 && (b === 18 || b === 19));
    }
    return !host.includes(".") || /\.(localhost|local|internal|intranet|lan|home|corp|home\.arpa)$/.test(host);
  }

  function isSafeHttpUrl(urlStr) {
    try {
      const parsed = new URL(String(urlStr || "").trim());
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return false;
      const host = parsed.hostname.toLowerCase();
      if (!host) return false;
      if (isPrivateHost(host)) return false;
      return true;
    } catch {
      return false;
    }
  }

  const ALLOWED_SPECIAL_KEYS = new Set([
    "Tab", "Enter", "Escape", "Backspace", "Delete", "Space",
    "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight",
    "Home", "End", "PageUp", "PageDown"
  ]);

  const ALLOWED_SHORTCUT_MODS = new Set(["Ctrl", "Control", "Meta", "Cmd", "Alt", "Shift"]);

  const VALID_ACTION_TYPES = new Set([
    "CLICK", "DOUBLE_CLICK", "RIGHT_CLICK", "HOVER", "DRAG_AND_DROP",
    "SELECT", "TYPE", "KEY_PRESS", "SHORTCUT",
    "SCROLL", "SCROLL_CONTAINER",
    "NAVIGATE", "BACK", "FORWARD", "RELOAD", "WAIT",
    "DIALOG_RESPONSE",
    "LIST_TABS", "OPEN_TAB", "SWITCH_TAB", "READ_TAB", "CLOSE_TAB",
    "ASK_USER", "FINISH"
  ]);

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
        enum: Array.from(VALID_ACTION_TYPES)
      },
      targetId: { type: "STRING" },
      secondaryTargetId: { type: "STRING" },
      value: { type: "STRING" },
      pressEnter: { type: "BOOLEAN" },
      x: { type: "NUMBER" },
      y: { type: "NUMBER" },
      evidenceNotes: {
        type: "ARRAY",
        items: { type: "STRING" }
      },
      summary: { type: "STRING" }
    },
    required: ["visualCheck", "thought", "checklist", "actionType", "targetId", "value", "pressEnter", "evidenceNotes", "summary"]
  };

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
            const TARGET_REQUIRED_TYPES = new Set([
              "CLICK", "DOUBLE_CLICK", "RIGHT_CLICK", "HOVER", "DRAG_AND_DROP",
              "SELECT", "TYPE", "SCROLL_CONTAINER"
            ]);
            const rawTarget = TARGET_REQUIRED_TYPES.has(actionType)
              ? normalizeTagId(obj.targetId)
              : "";
            const rawSecondary = actionType === "DRAG_AND_DROP" ? normalizeTagId(obj.secondaryTargetId) : "";
            return {
              parsedFromJson: true,
              visualCheck: String(obj.visualCheck || "").trim(),
              thought: String(obj.thought || "").trim(),
              checklist,
              actionType,
              targetId: rawTarget,
              secondaryTargetId: rawSecondary,
              actionArg: actionType === "FINISH" || actionType === "ASK_USER"
                ? (sumStr || valStr)
                : valStr,
              textToType: actionType === "TYPE" ? valStr : "",
              pressEnter: actionType === "TYPE" ? Boolean(obj.pressEnter) : false,
              x: typeof obj.x === "number" && Number.isFinite(obj.x) ? obj.x : undefined,
              y: typeof obj.y === "number" && Number.isFinite(obj.y) ? obj.y : undefined,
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
        const clean = String(note || "").trim().slice(0, 600);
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
      return { ok: false, code: "INVALID_ACTION_TYPE", reason: `Action type must be one of ${Array.from(VALID_ACTION_TYPES).join(", ")}.` };
    }
    const { actionType, targetId, secondaryTargetId, actionArg, x, y } = decision;
    const NO_TARGET_TYPES = new Set(["FINISH", "ASK_USER", "SCROLL", "BACK", "FORWARD", "RELOAD", "LIST_TABS"]);
    if (NO_TARGET_TYPES.has(actionType)) {
      return { ok: true, code: "OK", reason: "" };
    }
    if (actionType === "WAIT") {
      const ms = Number(actionArg || 500);
      if (!Number.isFinite(ms) || ms < 50 || ms > 10000) {
        return { ok: false, code: "INVALID_WAIT_MS", reason: "WAIT duration must be between 50 and 10000 ms." };
      }
      return { ok: true, code: "OK", reason: "" };
    }
    if (actionType === "KEY_PRESS") {
      const key = String(actionArg || "").trim();
      if (!ALLOWED_SPECIAL_KEYS.has(key) && key.length !== 1) {
        return { ok: false, code: "INVALID_KEY", reason: `Unsupported key "${key}". Use a named key (${Array.from(ALLOWED_SPECIAL_KEYS).join(", ")}) or single character.` };
      }
      return { ok: true, code: "OK", reason: "" };
    }
    if (actionType === "SHORTCUT") {
      const parts = String(actionArg || "").split("+").map((p) => p.trim()).filter(Boolean);
      if (parts.length < 2) {
        return { ok: false, code: "INVALID_SHORTCUT", reason: 'SHORTCUT requires modifier+key format (e.g. "Ctrl+A", "Ctrl+C").' };
      }
      const key = parts[parts.length - 1];
      const mods = parts.slice(0, -1);
      if (mods.some((m) => !ALLOWED_SHORTCUT_MODS.has(m))) {
        return { ok: false, code: "INVALID_SHORTCUT_MOD", reason: `Unsupported modifier in "${actionArg}".` };
      }
      if (key.length !== 1 && !ALLOWED_SPECIAL_KEYS.has(key)) {
        return { ok: false, code: "INVALID_SHORTCUT_KEY", reason: `Unsupported shortcut key "${key}".` };
      }
      return { ok: true, code: "OK", reason: "" };
    }
    if (actionType === "DIALOG_RESPONSE") {
      const mode = String(actionArg || "").trim().toLowerCase();
      if (!mode.startsWith("accept") && !mode.startsWith("dismiss")) {
        return { ok: false, code: "INVALID_DIALOG_RESPONSE", reason: 'DIALOG_RESPONSE value must be "accept" (optionally "accept:text") or "dismiss".' };
      }
      return { ok: true, code: "OK", reason: "" };
    }
    if (actionType === "NAVIGATE" || actionType === "OPEN_TAB") {
      const address = String(actionArg || "").trim();
      const bareSite = /^(?:[a-z0-9-]+\.)+[a-z]{2,}(?::\d+)?(?:[/?#]\S*)?$/i.test(address);
      if (bareSite) decision.actionArg = `https://${address}`;
      else if (!/^https?:\/\//i.test(address)) {
        return { ok: false, code: "INVALID_URL", reason: `${actionType} requires an http:// or https:// URL.` };
      }
      return { ok: true, code: "OK", reason: "" };
    }
    if (actionType === "SWITCH_TAB" || actionType === "READ_TAB" || actionType === "CLOSE_TAB") {
      const tabId = Number(actionArg);
      if (!Number.isInteger(tabId) || tabId <= 0) {
        return { ok: false, code: "INVALID_TAB_ID", reason: `${actionType} requires a valid numeric tabId in value.` };
      }
      return { ok: true, code: "OK", reason: "" };
    }
    // Allow direct vision-coordinate clicks on canvas-heavy pages when no targetId is supplied
    if (actionType === "CLICK" && !targetId && typeof x === "number" && typeof y === "number" && x >= 0 && y >= 0) {
      return { ok: true, code: "OK_VISION_COORDS", reason: "" };
    }
    if (!targetId) {
      return { ok: false, code: "MISSING_TARGET_ID", reason: `${actionType} requires a valid live [tag_id] from INTERACTIVE ELEMENTS.` };
    }
    if (actionType === "DRAG_AND_DROP" && !secondaryTargetId) {
      return { ok: false, code: "MISSING_DROP_TARGET", reason: "DRAG_AND_DROP requires secondaryTargetId for the destination element." };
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

  // =========================================================================
  // Export Formatters (CSV with formula-injection neutralization, MD, JSON)
  // =========================================================================
  function escapeCsvCell(value) {
    let s = String(value === null || value === undefined ? "" : value).replace(/\r\n/g, " ").replace(/[\r\n]/g, " ");
    // Neutralize spreadsheet formula injection vectors
    if (/^[=+\-@\t\r]/.test(s)) {
      s = `'${s}`;
    }
    if (/[",\n]/.test(s)) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  }

  function exportTableToCsv(headers = [], rows = []) {
    const lines = [];
    if (Array.isArray(headers) && headers.length > 0) {
      lines.push(headers.map(escapeCsvCell).join(","));
    }
    for (const row of Array.isArray(rows) ? rows : []) {
      const arr = Array.isArray(row) ? row : (Array.isArray(row?.cells) ? row.cells.map((c) => c?.value ?? "") : Object.values(row || {}));
      lines.push(arr.map(escapeCsvCell).join(","));
    }
    return lines.join("\n");
  }

  function exportMessagesToMarkdown(messages = [], meta = {}) {
    const lines = [];
    lines.push(`# Sidekick Export${meta.title ? `: ${meta.title}` : ""}`);
    if (meta.url) lines.push(`Source: ${meta.url}`);
    lines.push(`Exported: ${new Date().toISOString()}`);
    lines.push("");
    for (const m of Array.isArray(messages) ? messages : []) {
      const roleLabel = m.role === "user" ? "User" : "Sidekick";
      lines.push(`### ${roleLabel}`);
      lines.push(String(m.text || "").trim());
      if (Array.isArray(m.citations) && m.citations.length > 0) {
        lines.push("");
        lines.push("Sources:");
        for (const c of m.citations) {
          if (c.url) lines.push(`- [${c.title || c.label || c.url}](${c.url})`);
          else if (c.quote) lines.push(`- "${c.quote}"`);
        }
      }
      lines.push("");
    }
    return lines.join("\n").trim();
  }

  // =========================================================================
  // Snapshot Hashing & Line-Level Diff Engine
  // =========================================================================
  function hashSnapshotText(text) {
    const norm = String(text || "").replace(/\s+/g, " ").trim();
    let h1 = 0x811c9dc5;
    for (let i = 0; i < norm.length; i++) {
      h1 ^= norm.charCodeAt(i);
      h1 = Math.imul(h1, 0x01000193);
    }
    return `snap_${(h1 >>> 0).toString(16)}_${norm.length}`;
  }

  function computeTextDiff(beforeText, afterText, maxLines = 60) {
    const aLines = String(beforeText || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const bLines = String(afterText || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const aCounts = new Map();
    for (const l of aLines) aCounts.set(l, (aCounts.get(l) || 0) + 1);
    const bCounts = new Map();
    for (const l of bLines) bCounts.set(l, (bCounts.get(l) || 0) + 1);

    const added = [];
    const removed = [];
    for (const l of bLines) {
      const aC = aCounts.get(l) || 0;
      if (aC > 0) aCounts.set(l, aC - 1);
      else added.push(l);
    }
    for (const l of aLines) {
      const bC = bCounts.get(l) || 0;
      if (bC > 0) bCounts.set(l, bC - 1);
      else removed.push(l);
    }
    const changed = added.length > 0 || removed.length > 0;
    return {
      changed,
      addedCount: added.length,
      removedCount: removed.length,
      added: added.slice(0, maxLines),
      removed: removed.slice(0, maxLines),
      summary: changed ? `+${added.length} added, -${removed.length} removed` : "No textual changes detected"
    };
  }

  // =========================================================================
  // Page watchers: what changed, leaving out clocks and other parts that change by themselves
  // =========================================================================
  const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];

  /** Replaces the current time, today's date and "5 minutes ago" so that two readings can be compared. */
  function hideClock(line, at) {
    const d = new Date(at);
    const day = d.getDate(), month = d.getMonth();
    const name = `(?:${MONTHS[month]}|${MONTHS[month].slice(0, 3)})\\.?`;
    const two = (n) => `0?${n}`;
    const today = new RegExp([
      `(?:\\b[a-z]{3,9}day,?\\s+)?${name}\\s+${two(day)}(?:st|nd|rd|th)?(?:,?\\s+${d.getFullYear()})?\\b`,
      `(?:\\b[a-z]{3,9}day,?\\s+)?\\b${two(day)}(?:st|nd|rd|th)?\\.?\\s+${name}(?:,?\\s+${d.getFullYear()})?`,
      `\\b${d.getFullYear()}-${two(month + 1)}-${two(day)}\\b`,
      `\\b(?:${two(month + 1)}[/.]${two(day)}|${two(day)}[/.]${two(month + 1)})[/.](?:${d.getFullYear()}|${String(d.getFullYear()).slice(2)})\\b`
    ].join("|"), "gi");
    return String(line)
      .replace(/\b(?:\d+|an?|a few)\s*(?:s|secs?|seconds?|m|mins?|minutes?|h|hrs?|hours?|d|days?|weeks?|months?)\s+ago\b|\bjust now\b|\byesterday\b/gi, "<ago>")
      .replace(/\b\d{1,2}:(\d{2})(?::\d{2})?(?:\.\d+)?(?:\s*[ap]\.?m\b\.?)?/gi, (whole, min) => {
        const apart = Math.abs(Number(min) - d.getMinutes());
        return Math.min(apart, 60 - apart) <= 3 ? "<now>" : whole;
      })
      .replace(today, "<today>");
  }

  const watchLines = (text) => String(text || "").split(/\r?\n/).map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  const numberless = (line) => line.replace(/\d+/g, "#");

  /** Lines that differ between two readings taken seconds apart change by themselves. */
  function findSelfChangingLines(first, second) {
    const d = computeTextDiff(watchLines(first).join("\n"), watchLines(second).join("\n"), 400);
    return [...new Set([...d.added, ...d.removed].map(numberless))];
  }

  function diffWatchedText(before, after, { noise = [], beforeAt = Date.now(), afterAt = Date.now() } = {}) {
    const skip = new Set(noise);
    const keep = (text) => watchLines(text).filter((l) => !skip.has(numberless(l)));
    const raw = computeTextDiff(keep(before).join("\n"), keep(after).join("\n"), 2000);
    const gone = new Map();
    for (const l of raw.removed) { const key = hideClock(l, beforeAt); gone.set(key, [...(gone.get(key) || []), l]); }
    const added = raw.added.filter((l) => {
      const same = gone.get(hideClock(l, afterAt));
      if (!same?.length) return true;
      same.pop();
      return false;
    });
    const removed = [...gone.values()].flat();
    const changed = added.length > 0 || removed.length > 0;
    const short = (l) => (l.length > 90 ? `${l.slice(0, 89)}…` : l);
    const more = (n) => (n > 1 ? ` (and ${n - 1} more)` : "");
    const summary = !changed ? "No change"
      : added.length ? `Now says: "${short(added[0])}"${more(added.length)}` : `No longer says: "${short(removed[0])}"${more(removed.length)}`;
    return { changed, addedCount: added.length, removedCount: removed.length, added: added.slice(0, 30), removed: removed.slice(0, 30), summary };
  }

  // =========================================================================
  // Pagination Deduplicator
  // =========================================================================
  function deduplicateTableRows(rows = []) {
    const seen = new Set();
    const out = [];
    for (const r of Array.isArray(rows) ? rows : []) {
      const key = JSON.stringify(r).toLowerCase().replace(/\s+/g, " ").trim();
      if (!seen.has(key)) {
        seen.add(key);
        out.push(r);
      }
    }
    return out;
  }

  // =========================================================================
  // Non-Sensitive User Profile Validator (Blocks Credentials/Cards/Tokens)
  // =========================================================================
  const SENSITIVE_VALUE_PATTERNS = [
    /AIza[0-9A-Za-z\-_]{20,}/,
    /\bsk-[0-9A-Za-z]{16,}/,
    /\bBearer\s+[A-Za-z0-9._\-]{16,}/i,
    /\b\d{3}-\d{2}-\d{4}\b/,
    /\b(?:\d[ -]*?){13,19}\b/
  ];

  const FORBIDDEN_PROFILE_KEYS = /\b(password|passwd|secret|cvv|cvc|ssn|social[-_ ]?security|credit[-_ ]?card|card[-_ ]?number|api[-_ ]?key|token|otp|2fa)\b/i;

  function sanitizeUserProfile(profile = {}) {
    const clean = {};
    const rejected = [];
    for (const [rawKey, rawVal] of Object.entries(profile || {})) {
      const key = String(rawKey || "").trim().slice(0, 60);
      const val = String(rawVal === null || rawVal === undefined ? "" : rawVal).trim().slice(0, 400);
      if (!key) continue;
      if (FORBIDDEN_PROFILE_KEYS.test(key)) {
        rejected.push(`${key} (sensitive field names are not stored)`);
        continue;
      }
      if (SENSITIVE_VALUE_PATTERNS.some((re) => re.test(val))) {
        rejected.push(`${key} (value appears to contain credentials, card, or ID number)`);
        continue;
      }
      clean[key] = val;
    }
    return { clean, rejected };
  }

  // =========================================================================
  // Searchable Local Memory Index
  // =========================================================================
  function searchMemorySessions(sessions = [], query = "", limit = 15) {
    const qTokens = String(query || "").toLowerCase().match(/[a-z0-9]{2,}/g) || [];
    if (qTokens.length === 0) return [];
    const results = [];
    for (const s of Array.isArray(sessions) ? sessions : []) {
      const title = String(s?.title || "Untitled");
      const titleLower = title.toLowerCase();
      let score = 0;
      let snippet = "";
      for (const tok of qTokens) {
        if (titleLower.includes(tok)) score += 4;
      }
      for (const msg of Array.isArray(s?.messages) ? s.messages : []) {
        const text = String(msg?.text || "");
        const lower = text.toLowerCase();
        let hits = 0;
        for (const tok of qTokens) {
          if (lower.includes(tok)) hits++;
        }
        if (hits > 0) {
          score += hits * 2;
          if (!snippet) {
            const idx = lower.indexOf(qTokens[0]);
            const start = Math.max(0, idx - 50);
            snippet = text.slice(start, start + 180).replace(/\s+/g, " ").trim();
          }
        }
      }
      if (score > 0) {
        results.push({ id: s.id, title, updatedAt: s.updatedAt || s.createdAt || 0, score, snippet: snippet || title });
      }
    }
    return results.sort((a, b) => b.score - a.score || b.updatedAt - a.updatedAt).slice(0, limit);
  }

  // =========================================================================
  // Recipe Template Renderer
  // =========================================================================
  function extractRecipeVariables(template = "") {
    const vars = new Set();
    const re = /\{\{([a-zA-Z0-9_]+)\}\}/g;
    let m;
    while ((m = re.exec(String(template || ""))) !== null) {
      vars.add(m[1]);
    }
    return Array.from(vars);
  }

  function renderRecipeTemplate(template = "", values = {}) {
    return String(template || "").replace(/\{\{([a-zA-Z0-9_]+)\}\}/g, (_, key) => {
      return values[key] !== undefined && values[key] !== null ? String(values[key]) : "";
    }).trim();
  }

  // Filter strictly non-sensitive keys for optional chrome.storage.sync
  const SYNC_FORBIDDEN_KEY_RE = /(api[_-]?key|proxy[_-]?secret|token|password|credential|snapshot)/i;
  function filterSyncSafePayload(obj = {}) {
    const safe = {};
    for (const [k, v] of Object.entries(obj || {})) {
      if (!SYNC_FORBIDDEN_KEY_RE.test(k)) {
        safe[k] = v;
      }
    }
    return safe;
  }

  // =========================================================================
  // Unified Live Slash Command Registry (29 Commands, Zero Dead Entries)
  // =========================================================================
  const COMMAND_REGISTRY = [
    // Tier 1: Core Essentials
    { id: "summarize", name: "/summarize", aliases: ["/sum", "/brief"], tier: 1, desc: "Summarize the active webpage with verbatim citations", syntax: "/summarize [tldr|bullets|deep]" },
    { id: "cite", name: "/cite", aliases: ["/evidence"], tier: 1, desc: "Find verbatim supporting quotes on the page", syntax: "/cite <topic>" },
    { id: "explain", name: "/explain", aliases: ["/eli5"], tier: 1, desc: "Explain a concept or selected text in plain English", syntax: "/explain [term]" },
    { id: "actions", name: "/actions", aliases: ["/scan"], tier: 1, desc: "List interactive elements and coordinates on the page", syntax: "/actions" },
    { id: "copy", name: "/copy", aliases: ["/export"], tier: 1, desc: "Copy or export chat/tables (last|all|md|json|csv)", syntax: "/copy [last|all|md|json|csv]" },
    { id: "clear", name: "/clear", aliases: ["/reset", "/new"], tier: 1, desc: "Start a fresh chat session", syntax: "/clear" },
    { id: "help", name: "/help", aliases: ["/shortcuts"], tier: 1, desc: "Open the command cheat sheet", syntax: "/help" },
    // Tier 2: Action, Multi-Tab, Data & Media
    { id: "click", name: "/click", aliases: [], tier: 2, desc: "Click an element by label via trusted CDP mouse", syntax: "/click <label>" },
    { id: "fill", name: "/fill", aliases: ["/type"], tier: 2, desc: "Type text into a field (field = value)", syntax: "/fill <field> = <value>" },
    { id: "hover", name: "/hover", aliases: [], tier: 2, desc: "Hover over a menu or tooltip trigger", syntax: "/hover <label>" },
    { id: "key", name: "/key", aliases: ["/shortcut"], tier: 2, desc: "Press a special key or shortcut (e.g. Tab, Ctrl+A)", syntax: "/key <key|Ctrl+Key>" },
    { id: "scroll", name: "/scroll", aliases: [], tier: 2, desc: "Scroll viewport (down|up|top|bottom)", syntax: "/scroll [down|up|top|bottom]" },
    { id: "extract", name: "/extract", aliases: ["/scrape"], tier: 2, desc: "Extract structured tables, links, or JSON", syntax: "/extract [table|links|json|csv]" },
    { id: "compare-tabs", name: "/compare-tabs", aliases: ["/tabs"], tier: 2, desc: "Read and compare all tabs in the active scope", syntax: "/compare-tabs [focus]" },
    { id: "paginate", name: "/paginate", aliases: [], tier: 2, desc: "Crawl Next-page listings and deduplicate rows", syntax: "/paginate [maxPages]" },
    { id: "speak", name: "/speak", aliases: ["/tts"], tier: 2, desc: "Read the last answer aloud", syntax: "/speak [stop]" },
    // Tier 3: Grounding, Memory, Watchers & Native Chrome
    { id: "verify", name: "/verify", aliases: ["/webcheck"], tier: 3, desc: "Verify claims against the live web via Google Search", syntax: "/verify <claim or blank for page>" },
    { id: "factcheck", name: "/factcheck", aliases: [], tier: 3, desc: "Strict on-page claim verification against DOM quotes", syntax: "/factcheck <claim>" },
    { id: "diff", name: "/diff", aliases: [], tier: 3, desc: "Compare current page against last saved snapshot", syntax: "/diff" },
    { id: "sludge-audit", name: "/sludge-audit", aliases: [], tier: 3, desc: "Scan and neutralize predatory web dark patterns", syntax: "/sludge-audit" },
    { id: "cancel-helper", name: "/cancel-helper", aliases: [], tier: 3, desc: "Find and confirm subscription cancellation steps", syntax: "/cancel-helper" },
    { id: "watch", name: "/watch", aliases: [], tier: 3, desc: "Save a scheduled change watcher for this page", syntax: "/watch [minutes]" },
    { id: "recipes", name: "/recipes", aliases: [], tier: 3, desc: "Open saved playbooks & workflows drawer", syntax: "/recipes" },
    { id: "recall", name: "/recall", aliases: ["/search"], tier: 3, desc: "Search past conversations & saved findings", syntax: "/recall <keywords>" },
    { id: "bookmarks", name: "/bookmarks", aliases: [], tier: 3, desc: "Search Chrome bookmarks (opt-in permission)", syntax: "/bookmarks <query>" },
    { id: "history", name: "/history", aliases: [], tier: 3, desc: "Search Chrome browsing history (opt-in permission)", syntax: "/history <query>" },
    { id: "downloads", name: "/downloads", aliases: [], tier: 3, desc: "Inspect recent downloads (opt-in permission)", syntax: "/downloads" },
    { id: "audit", name: "/audit", aliases: [], tier: 3, desc: "Inspect Security Enclave data redaction audit", syntax: "/audit" },
    { id: "stop", name: "/stop", aliases: [], tier: 3, desc: "Emergency stop autonomous agent loop", syntax: "/stop" }
  ];

  return {
    LOCKED_MODEL,
    MODEL_CAPABILITIES,
    THINKING_PROFILES,
    VALID_ACTION_TYPES,
    AGENT_DECISION_RESPONSE_SCHEMA,
    COMMAND_REGISTRY,
    resolveEffectiveModel,
    getModelThinkingForRole,
    sanitizeModelThinkingLevel,
    supportsModelTemperature,
    isSafeHttpUrl,
    normalizeProxyUrl,
    fingerprintApiKey,
    classifyGeminiError,
    detectUnsupportedSurface,
    extractQuotedArgument,
    stripListPrefix,
    parseAgentDecision,
    parseStructuredAgentDecision,
    getThinkingProfile,
    outputTokenCap,
    isBrowserTask,
    toModelTurns,
    formatConversation,
    parseModelJson,
    parsePartialJson,
    readRetryDelaySeconds,
    findUnsupportedNumbers,
    createEnclaveNonce,
    wrapUntrustedContent,
    shouldCaptureScreenshot,
    computeDomDelta,
    createWorkingMemory,
    updateWorkingMemory,
    validateActionInvariants,
    TokenBucketPacer,
    assessConsequentialAction,
    assessActionRisk,
    isCommitLabel,
    getMacroHosts,
    buildProxyAuthHeaders,
    computeLoopSignature,
    evaluateStuckLoop,
    buildAdaptivePageExcerpt,
    matchSubframeToIframe,
    createConversationSession,
    migrateLegacyHistory,
    escapeCsvCell,
    exportTableToCsv,
    exportMessagesToMarkdown,
    hashSnapshotText,
    computeTextDiff,
    findSelfChangingLines,
    diffWatchedText,
    deduplicateTableRows,
    sanitizeUserProfile,
    searchMemorySessions,
    extractRecipeVariables,
    renderRecipeTemplate,
    filterSyncSafePayload
  };
});
