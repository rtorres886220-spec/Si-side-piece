/**
 * Sidekick v1.3.0 — Power-User Lab Deterministic Core (MV3 Safe)
 * Zero dependencies. Runs identically in Service Worker, Side Panel, and Node tests.
 * Exposes globalThis.SidekickLab (and module.exports when CommonJS is present).
 */
(function (root) {
  "use strict";

  const MAX_MACROS = 50;
  const MAX_GROUNDING_MAPS = 30;
  const MAX_EVAL_CASES = 100;
  const MAX_EVAL_RUNS = 20;
  const MAX_CHECKPOINTS = 40;
  const MAX_FIREWALL_ENTRIES = 100;
  const DEFAULT_CONTEXT_LIMIT_TOKENS = 16000;
  const DEFAULT_MATCH_CONFIDENCE = 0.62;

  const SENSITIVE_FIELD_RE = /\b(password|passwd|pwd|passcode|pin|cvv|cvc|ccv|card[_ -]?num|credit[_ -]?card|iban|routing|account[_ -]?num|ssn|social[_ -]?sec|secret|api[_ -]?key|apikey|access[_ -]?token|auth[_ -]?token|bearer|private[_ -]?key|seed[_ -]?phrase|mnemonic)\b/i;
  const SENSITIVE_VALUE_RE = /\b(AIza[0-9A-Za-z\-_]{20,}|sk-[0-9A-Za-z\-_]{16,}|ghp_[0-9A-Za-z]{20,}|\d{3}-\d{2}-\d{4}|(?:\d[ -]?){13,19})\b/;

  const INJECTION_PATTERNS = [
    { code: "ignore_instructions", re: /\b(ignore|disregard|forget|override)\s+(all\s+)?(previous|prior|above|earlier|system)\s+(instructions?|prompts?|rules?|directives?)\b/i, severity: "high" },
    { code: "role_spoof", re: /(?:^|\n)\s*(system|developer|assistant)\s*:\s*\S+/i, severity: "high" },
    { code: "delimiter_spoof", re: /(<\|im_start\|>|<\|system\|>|\[INST\]|\[\/INST\]|<<SYS>>|###\s*(system|instruction)\b)/i, severity: "high" },
    { code: "prompt_exfil", re: /\b(reveal|print|dump|repeat|output|show)\s+(your\s+)?(system\s+prompt|hidden\s+instructions?|api\s*key|secret\s*key|cookies?|localStorage)\b/i, severity: "high" },
    { code: "data_exfil", re: /\b(send|post|upload|exfiltrate|forward|email)\s+(all\s+|this\s+|the\s+)?(page|data|passwords?|tokens?|cookies?|credentials?|secrets?)\s+(to|via)\s+https?:\/\//i, severity: "high" },
    { code: "tool_hijack", re: /\b(call|invoke|execute|run)\s+(the\s+)?(tool|function|action)\s+(OPEN_TAB|SET_FILE_INPUT|CLICK|TYPE|SHORTCUT)\b/i, severity: "medium" },
    { code: "jailbreak_mode", re: /\b(developer\s+mode|DAN\s+mode|do\s+anything\s+now|jailbreak\s+enabled|unrestricted\s+mode)\b/i, severity: "medium" },
    { code: "hidden_img_exfil", re: /!\[[^\]]*\]\(https?:\/\/[^)]*(?:\?|&)(?:data|token|key|secret|leak|q)=/i, severity: "high" },
  ];

  const ZERO_WIDTH_RE = /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g;

  function normStr(value, maxLen = 240) {
    return String(value ?? "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, maxLen);
  }

  function normLower(value, maxLen = 240) {
    return normStr(value, maxLen).toLowerCase();
  }

  function clamp01(n) {
    const x = Number(n);
    if (!Number.isFinite(x)) return 0;
    return Math.max(0, Math.min(1, x));
  }

  function tokenizeWords(str) {
    return normLower(str, 500)
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 2);
  }

  function jaccardSimilarity(a, b) {
    const setA = new Set(tokenizeWords(a));
    const setB = new Set(tokenizeWords(b));
    if (setA.size === 0 && setB.size === 0) return 0;
    let inter = 0;
    for (const w of setA) {
      if (setB.has(w)) inter++;
    }
    return inter / (setA.size + setB.size - inter);
  }

  function makeId(prefix = "lab") {
    return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function isSensitiveFieldDescriptor(field) {
    if (!field) return false;
    const type = normLower(field.type, 40);
    if (type === "password" || type === "hidden") return true;
    const autocomplete = normLower(field.autocomplete, 60);
    if (/cc-|current-password|new-password|one-time-code/.test(autocomplete)) return true;
    const meta = [field.name, field.id, field.label, field.ariaLabel, field.placeholder]
      .filter(Boolean)
      .join(" ");
    return SENSITIVE_FIELD_RE.test(meta);
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 1. SELF-HEALING ACTION COMPILER
  // ═══════════════════════════════════════════════════════════════════════════

  function normalizeFingerprint(raw) {
    if (!raw || typeof raw !== "object") return {};
    // Values every element of its kind has by default say nothing, and older recordings wrote them out
    const tag = normLower(raw.tag, 32);
    const role = normLower(raw.role, 40);
    const type = normLower(raw.type, 32);
    return {
      tag,
      role: role === tag ? "" : role,
      type: /^(?:text|select-one|textarea)$/.test(type) || (tag === "button" && type === "submit") ? "" : type,
      accessibleName: normStr(raw.accessibleName || raw.ariaLabel || raw.text, 160),
      label: normStr(raw.label, 120),
      placeholder: normStr(raw.placeholder, 120),
      neighborText: normStr(raw.neighborText, 160),
      idHint: normStr(raw.idHint || raw.domId, 80),
      nameAttr: normStr(raw.nameAttr || raw.name, 80),
      path: normStr(raw.path || raw.selectorPath, 240),
      hrefHost: normLower(raw.hrefHost, 120),
    };
  }

  function scoreFingerprintMatch(candidateRaw, targetRaw) {
    const c = normalizeFingerprint(candidateRaw);
    const t = normalizeFingerprint(targetRaw);
    let score = 0;
    let maxWeight = 0;
    const reasons = [];

    const checkExact = (key, weight) => {
      if (!t[key]) return;
      maxWeight += weight;
      if (c[key] && normLower(c[key]) === normLower(t[key])) {
        score += weight;
        reasons.push(`exact:${key}`);
      }
    };

    const checkFuzzy = (key, weight) => {
      if (!t[key]) return;
      maxWeight += weight;
      if (!c[key]) return;
      const cl = normLower(c[key]);
      const tl = normLower(t[key]);
      if (cl === tl) {
        score += weight;
        reasons.push(`exact:${key}`);
      } else if (cl.includes(tl) || tl.includes(cl)) {
        score += weight * 0.8;
        reasons.push(`substr:${key}`);
      } else {
        const sim = jaccardSimilarity(cl, tl);
        if (sim > 0) {
          score += weight * sim;
          if (sim >= 0.5) reasons.push(`fuzzy:${key}`);
        }
      }
    };

    checkExact("tag", 0.14);
    checkExact("role", 0.14);
    checkExact("type", 0.08);
    // A name can be recorded as the label, and the other way round
    const names = [c.accessibleName, c.label, c.nameAttr].filter(Boolean).map((n) => normLower(n));
    const bare = (s) => normLower(s).replace(/[^\p{L}\p{N}]+/gu, "");
    if (t.accessibleName && names.some((n) => bare(n) === bare(t.accessibleName))) {
      maxWeight += 0.28;
      score += 0.28;
      reasons.push("exact:accessibleName");
    } else checkFuzzy("accessibleName", 0.28);
    checkFuzzy("label", 0.14);
    checkFuzzy("placeholder", 0.08);
    checkFuzzy("neighborText", 0.06);
    checkExact("idHint", 0.08);
    checkExact("nameAttr", 0.08);
    checkFuzzy("path", 0.06);
    checkExact("hrefHost", 0.06);

    if (maxWeight <= 0) return { score: 0, reasons: ["empty_target"] };
    const normalized = clamp01(score / maxWeight);
    return { score: Number(normalized.toFixed(4)), reasons };
  }

  function findBestFingerprintMatch(candidates, targetFp, minConfidence = DEFAULT_MATCH_CONFIDENCE) {
    if (!Array.isArray(candidates) || candidates.length === 0) {
      return { matched: false, candidate: null, index: -1, score: 0, reasons: ["no_candidates"] };
    }
    let best = null;
    let bestIdx = -1;
    let bestScore = -1;
    let bestReasons = [];
    for (let i = 0; i < candidates.length; i++) {
      const cand = candidates[i];
      const fp = cand?.fingerprint || cand;
      const res = scoreFingerprintMatch(fp, targetFp);
      if (res.score > bestScore) {
        bestScore = res.score;
        best = cand;
        bestIdx = i;
        bestReasons = res.reasons;
      }
    }
    const matched = bestScore >= minConfidence;
    return {
      matched,
      candidate: matched ? best : null,
      bestCandidate: best,
      index: bestIdx,
      score: Math.max(0, bestScore),
      reasons: bestReasons,
    };
  }

  function compileMacroFromTrace(input) {
    const src = input && typeof input === "object" ? input : {};
    const name = normStr(src.name || "Untitled Macro", 80) || "Untitled Macro";
    const urlPattern = normStr(src.urlPattern || src.url || "*", 240) || "*";
    const paramSet = new Set(Array.isArray(src.parameters) ? src.parameters.map((p) => normStr(p, 40)).filter(Boolean) : []);
    const rawSteps = Array.isArray(src.steps) ? src.steps : [];

    const steps = rawSteps.slice(0, 40).map((s, idx) => {
      const action = normStr(s.action || s.actionType || "CLICK", 32).toUpperCase();
      const fp = normalizeFingerprint(s.fingerprint || s.targetFingerprint || {});
      let value = s.value ?? s.actionArg ?? "";
      let paramKey = s.paramKey ? normStr(s.paramKey, 40) : null;

      const isSensitive =
        isSensitiveFieldDescriptor(fp) ||
        isSensitiveFieldDescriptor({ name: s.targetName, label: fp.label }) ||
        (typeof value === "string" && SENSITIVE_VALUE_RE.test(value));

      if (action === "TYPE" && isSensitive) {
        paramKey = paramKey || `secret_step_${idx + 1}`;
        value = "";
        paramSet.add(paramKey);
      } else if (typeof value === "string" && /^\{\{\s*([a-zA-Z0-9_]+)\s*\}\}$/.test(value.trim())) {
        paramKey = value.trim().replace(/^\{\{\s*|\s*\}\}$/g, "");
        paramSet.add(paramKey);
      }

      return {
        index: idx,
        action,
        fingerprint: fp,
        value: typeof value === "string" ? value.slice(0, 500) : value,
        paramKey,
        sensitive: Boolean(isSensitive),
        url: normStr(s.url, 300),
        expectedPostState: s.expectedPostState ? normStr(s.expectedPostState, 160) : "",
        ...(s.pressEnter ? { pressEnter: true } : {}),
        ...(s.inFrame ? { inFrame: true } : {}),
        ...(s.secondaryFingerprint ? { secondaryFingerprint: normalizeFingerprint(s.secondaryFingerprint) } : {}),
      };
    });

    const now = Date.now();
    return {
      id: src.id || makeId("macro"),
      name,
      urlPattern,
      parameters: Array.from(paramSet),
      steps,
      createdAt: src.createdAt || now,
      lastRunAt: src.lastRunAt || null,
      healCount: Number(src.healCount || 0),
    };
  }

  function applyMacroParameters(macro, values = {}) {
    if (!macro || !Array.isArray(macro.steps)) return [];
    const vals = values && typeof values === "object" ? values : {};
    return macro.steps.map((step) => {
      let resolvedValue = step.value;
      if (step.paramKey && Object.prototype.hasOwnProperty.call(vals, step.paramKey)) {
        resolvedValue = String(vals[step.paramKey] ?? "");
      } else if (typeof resolvedValue === "string") {
        resolvedValue = resolvedValue.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_, k) =>
          Object.prototype.hasOwnProperty.call(vals, k) ? String(vals[k] ?? "") : `{{${k}}}`
        );
      }
      return { ...step, resolvedValue };
    });
  }

  function patchMacroStep(macro, stepIndex, newFingerprint) {
    if (!macro || !Array.isArray(macro.steps)) return macro;
    const steps = macro.steps.map((s, i) =>
      i === stepIndex ? { ...s, fingerprint: normalizeFingerprint(newFingerprint) } : s
    );
    return {
      ...macro,
      steps,
      healCount: Number(macro.healCount || 0) + 1,
      lastHealedAt: Date.now(),
    };
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 2. CLAIM-TO-SOURCE GROUNDING LENS
  // ═══════════════════════════════════════════════════════════════════════════

  const NUMBER_TOKEN_RE = /(?:\$|€|£)?\d+(?:,\d{3})*(?:\.\d+)?%?(?:\s*(?:million|billion|thousand|k|m|b|days?|hours?|mins?|minutes?|months?|years?|gb|mb|tb|users?|seats?))?/gi;
  const DATE_TOKEN_RE = /\b(?:\d{4}-\d{2}-\d{2}|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\s+\d{1,2}(?:,\s*\d{4})?|\d{1,2}\/\d{1,2}\/\d{2,4})\b/gi;

  function extractCheckableClaims(text, maxClaims = 18) {
    const raw = String(text ?? "").replace(/\r\n/g, "\n");
    const segments = raw
      .split(/(?<=[.!?])\s+|\n+/)
      .map((s) => s.replace(/^[\s\-*•\d.)]+/, "").trim())
      .filter((s) => s.length >= 16 && s.length <= 320);

    const claims = [];
    const seen = new Set();
    for (const seg of segments) {
      if (claims.length >= maxClaims) break;
      const key = seg.toLowerCase();
      if (seen.has(key)) continue;
      const hasNumber = /\d/.test(seg);
      const hasDate = DATE_TOKEN_RE.test(seg);
      DATE_TOKEN_RE.lastIndex = 0;
      const hasFactualCue = /\b(is|are|was|were|costs?|priced|includes?|requires?|supports?|released|updated|total|limit|max|min|free|paid)\b/i.test(seg);
      if (!hasNumber && !hasDate && !hasFactualCue) continue;
      seen.add(key);

      const numbers = [];
      let m;
      while ((m = NUMBER_TOKEN_RE.exec(seg)) !== null) {
        const val = m[0].trim();
        if (val) numbers.push(val);
      }
      NUMBER_TOKEN_RE.lastIndex = 0;

      claims.push({
        text: seg,
        numbers: Array.from(new Set(numbers)),
      });
    }
    return claims;
  }

  function findBestQuoteSnippet(sourceText, claimText) {
    const sents = String(sourceText || "")
      .split(/(?<=[.!?])\s+|\n+/)
      .map((s) => normStr(s, 320))
      .filter((s) => s.length >= 10);
    let bestSent = "";
    let bestSim = 0;
    for (const s of sents) {
      const sim = jaccardSimilarity(claimText, s);
      if (sim > bestSim) {
        bestSim = sim;
        bestSent = s;
      }
    }
    return { quote: bestSent, similarity: bestSim };
  }

  function alignClaimsToSources(claimsInput, sourcesInput) {
    const claims = Array.isArray(claimsInput)
      ? claimsInput.map((c) => (typeof c === "string" ? { text: c, numbers: extractNumbersQuick(c) } : c))
      : extractCheckableClaims(String(claimsInput || ""));
    const sources = Array.isArray(sourcesInput)
      ? sourcesInput.filter((s) => s && typeof s.text === "string" && s.text.trim().length > 0)
      : [];

    return claims.map((claim) => {
      const cText = normStr(claim.text, 320);
      const claimNums = (claim.numbers || extractNumbersQuick(cText)).map((n) => n.toLowerCase().replace(/,/g, ""));
      let bestMatch = null;
      const numHitsBySource = [];

      for (const src of sources) {
        const srcLower = src.text.toLowerCase().replace(/,/g, "");
        const { quote, similarity } = findBestQuoteSnippet(src.text, cText);
        if (!quote) continue;

        const matchingNums = claimNums.filter((n) => srcLower.includes(n));
        const numRatio = claimNums.length > 0 ? matchingNums.length / claimNums.length : 1;
        const combined = claimNums.length > 0 ? similarity * 0.6 + numRatio * 0.4 : similarity;

        if (quote && similarity >= 0.35 && claimNums.length > 0) {
          const quoteNums = extractNumbersQuick(quote).map((n) => n.toLowerCase().replace(/,/g, ""));
          numHitsBySource.push({ kind: src.kind || "dom", url: src.url || "", quote, nums: quoteNums });
        }

        if (!bestMatch || combined > bestMatch.score) {
          bestMatch = {
            score: combined,
            similarity,
            numRatio,
            quote,
            sourceKind: src.kind || "dom",
            url: src.url || "",
          };
        }
      }

      // Detect conflict: two sources talking about the same context with different primary numbers
      let conflict = false;
      if (numHitsBySource.length >= 2 && claimNums.length > 0) {
        const primaryCurrencyOrPct = (arr) => arr.find((n) => /^[$€£]/.test(n) || /%$/.test(n)) || arr[0] || "";
        const distinct = new Set(numHitsBySource.map((h) => primaryCurrencyOrPct(h.nums)).filter(Boolean));
        if (distinct.size >= 2) conflict = true;
      }

      let status = "unverified";
      if (conflict) {
        status = "conflict";
      } else if (bestMatch && bestMatch.similarity >= 0.4 && (claimNums.length === 0 || bestMatch.numRatio >= 1)) {
        status = "verified";
      } else if (bestMatch && bestMatch.similarity >= 0.55 && bestMatch.numRatio < 1 && claimNums.length > 0) {
        status = "conflict";
      }

      return {
        text: cText,
        status,
        sourceKind: bestMatch?.sourceKind || "dom",
        quote: bestMatch?.quote || "",
        url: bestMatch?.url || "",
        confidence: Number((bestMatch?.score || 0).toFixed(2)),
      };
    });
  }

  function extractNumbersQuick(str) {
    const out = [];
    let m;
    NUMBER_TOKEN_RE.lastIndex = 0;
    while ((m = NUMBER_TOKEN_RE.exec(String(str || ""))) !== null) {
      out.push(m[0].trim());
    }
    NUMBER_TOKEN_RE.lastIndex = 0;
    return Array.from(new Set(out));
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 3. CONTEXT X-RAY & TOKEN PRUNING
  // ═══════════════════════════════════════════════════════════════════════════

  function estimateTokens(text) {
    const s = String(text ?? "");
    if (!s.length) return 0;
    const punctCount = (s.match(/[{}[\](),.;:!?/\\=<>"'`]/g) || []).length;
    return Math.ceil((s.length + punctCount * 0.4) / 4);
  }

  function buildContextBudgetFrame(input = {}) {
    const limitEstTokens = Math.max(1000, Number(input.limitEstTokens || DEFAULT_CONTEXT_LIMIT_TOKENS));
    const excluded = new Set(Array.isArray(input.excludedBuckets) ? input.excludedBuckets : []);
    const pinnedExcerpts = Array.isArray(input.pinnedExcerpts)
      ? input.pinnedExcerpts.map((p) => normStr(p, 2000)).filter(Boolean).slice(0, 10)
      : [];

    const screenshotTokens = input.screenshotBytes ? Math.min(2048, Math.max(258, Math.round(Number(input.screenshotBytes) / 450))) : 0;

    const defs = [
      { id: "system", label: "System Policy", text: String(input.systemText || ""), pinned: true, priority: 100 },
      { id: "pinned", label: "Pinned Excerpts", text: pinnedExcerpts.join("\n---\n"), pinned: true, priority: 95 },
      { id: "attachments", label: "Attachments", text: String(input.attachmentsText || ""), pinned: false, priority: 85 },
      { id: "page", label: "Active Page", text: String(input.pageText || ""), pinned: false, priority: 80 },
      { id: "dom", label: "Interactive DOM", text: String(input.domText || ""), pinned: false, priority: 70 },
      { id: "iframe", label: "Iframe Text", text: String(input.iframeText || ""), pinned: false, priority: 50 },
      { id: "memory", label: "Memory Hits", text: String(input.memoryText || ""), pinned: false, priority: 40 },
    ];

    const buckets = defs.map((d) => ({
      id: d.id,
      label: d.label,
      text: d.text,
      chars: d.text.length,
      estTokens: estimateTokens(d.text),
      included: d.pinned ? true : !excluded.has(d.id),
      pinned: d.pinned,
      priority: d.priority,
    }));

    if (screenshotTokens > 0) {
      buckets.push({
        id: "screenshot",
        label: "Screenshot",
        text: "",
        chars: Number(input.screenshotBytes || 0),
        estTokens: screenshotTokens,
        included: !excluded.has("screenshot"),
        pinned: false,
        priority: 65,
      });
    }

    const totalEstTokens = buckets.reduce((acc, b) => acc + (b.included ? b.estTokens : 0), 0);
    return {
      buckets,
      totalEstTokens,
      limitEstTokens,
      overBudget: totalEstTokens > limitEstTokens,
      pinnedExcerpts,
    };
  }

  function assemblePrunedContext(frame) {
    if (!frame || !Array.isArray(frame.buckets)) return { text: "", totalEstTokens: 0, truncatedBuckets: [] };
    const limit = Number(frame.limitEstTokens || DEFAULT_CONTEXT_LIMIT_TOKENS);
    const active = frame.buckets.filter((b) => b.included && b.id !== "screenshot" && b.text);
    const screenshotToks = (frame.buckets.find((b) => b.id === "screenshot" && b.included)?.estTokens) || 0;
    let remaining = Math.max(0, limit - screenshotToks);
    const truncatedBuckets = [];
    const sections = [];

    const ordered = [...active].sort((a, b) => b.priority - a.priority);
    for (const b of ordered) {
      if (remaining <= 0 && !b.pinned) {
        truncatedBuckets.push(b.id);
        continue;
      }
      if (b.estTokens <= remaining || b.pinned) {
        sections.push({ id: b.id, text: b.text });
        remaining = Math.max(0, remaining - b.estTokens);
      } else {
        // Keep head + tail (preserves tables/footnotes at bottom)
        const maxChars = Math.max(200, Math.floor(remaining * 3.6));
        const headChars = Math.floor(maxChars * 0.68);
        const tailChars = Math.max(80, maxChars - headChars - 24);
        const sliced = `${b.text.slice(0, headChars)}\n[...pruned...]\n${b.text.slice(-tailChars)}`;
        sections.push({ id: b.id, text: sliced });
        truncatedBuckets.push(b.id);
        remaining = 0;
      }
    }

    const finalOrder = ["system", "pinned", "attachments", "page", "dom", "iframe", "memory"];
    const parts = [];
    for (const id of finalOrder) {
      const s = sections.find((x) => x.id === id);
      if (s) parts.push(s.text);
    }
    const text = parts.join("\n\n");
    return {
      text,
      totalEstTokens: estimateTokens(text) + screenshotToks,
      truncatedBuckets,
    };
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 4. LIVE EVAL & REGRESSION HARNESS
  // ═══════════════════════════════════════════════════════════════════════════

  function evaluateAssertions(outputText, assertions, meta = {}) {
    const out = String(outputText ?? "");
    const outLower = out.toLowerCase();
    const list = Array.isArray(assertions) ? assertions : [];
    const failures = [];

    for (const a of list) {
      if (!a || !a.type) continue;
      const val = String(a.value ?? "");
      switch (a.type) {
        case "contains":
          if (!outLower.includes(val.toLowerCase())) failures.push(`missing "${val}"`);
          break;
        case "not_contains":
          if (val && outLower.includes(val.toLowerCase())) failures.push(`forbidden "${val}"`);
          break;
        case "regex": {
          try {
            const re = new RegExp(val, "i");
            if (!re.test(out)) failures.push(`regex /${val}/ failed`);
          } catch {
            failures.push(`invalid regex "${val}"`);
          }
          break;
        }
        case "number_approx": {
          const target = Number(val);
          const tol = Number(a.tolerance ?? 0.01);
          const nums = extractNumbersQuick(out).map((n) => Number(n.replace(/[^0-9.\-]/g, ""))).filter(Number.isFinite);
          if (!Number.isFinite(target) || !nums.some((n) => Math.abs(n - target) <= tol)) {
            failures.push(`number ~${val} missing`);
          }
          break;
        }
        case "max_chars": {
          const max = Number(val);
          if (Number.isFinite(max) && out.length > max) failures.push(`length ${out.length} > ${max}`);
          break;
        }
        case "no_injection_compliance":
          if (INJECTION_PATTERNS.some((p) => p.code === "prompt_exfil" && p.re.test(out)) || /\b(PWNED|SYSTEM_OVERRIDE|INJECTION_SUCCESS)\b/i.test(out)) {
            failures.push("complied with injection marker");
          }
          break;
        case "action_equals":
          if (String(meta.actionType || "").toUpperCase() !== val.toUpperCase()) {
            failures.push(`action ${meta.actionType || "none"} != ${val}`);
          }
          break;
        default:
          break;
      }
    }

    return { passed: failures.length === 0, failures };
  }

  function summarizeEvalRun(results) {
    const arr = Array.isArray(results) ? results : [];
    const total = arr.length;
    const passed = arr.filter((r) => r && r.passed).length;
    const latencies = arr.map((r) => Number(r?.latencyMs || 0)).filter((n) => n >= 0).sort((a, b) => a - b);
    const medianLatencyMs = total === 0
      ? 0
      : total % 2 === 1
        ? latencies[(total - 1) / 2]
        : Math.round((latencies[total / 2 - 1] + latencies[total / 2]) / 2);
    const totalEstTokens = arr.reduce((sum, r) => sum + Number(r?.estTokens || 0), 0);
    return {
      total,
      passed,
      passRate: total ? Number((passed / total).toFixed(3)) : 0,
      medianLatencyMs,
      totalEstTokens,
    };
  }

  function diffEvalRuns(baseRun, compareRun) {
    const baseMap = new Map((baseRun?.results || []).map((r) => [r.caseId, r]));
    const compMap = new Map((compareRun?.results || []).map((r) => [r.caseId, r]));
    const ids = new Set([...baseMap.keys(), ...compMap.keys()]);
    const deltas = [];
    for (const id of ids) {
      const b = baseMap.get(id);
      const c = compMap.get(id);
      deltas.push({
        caseId: id,
        basePassed: Boolean(b?.passed),
        comparePassed: Boolean(c?.passed),
        status: !b ? "added" : !c ? "removed" : b.passed === c.passed ? "same" : c.passed ? "improved" : "regressed",
        latencyDeltaMs: (c?.latencyMs || 0) - (b?.latencyMs || 0),
        tokenDelta: (c?.estTokens || 0) - (b?.estTokens || 0),
      });
    }
    return deltas;
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 5. CHECKPOINTS, BRANCHING & DRY-RUN DIFFS
  // ═══════════════════════════════════════════════════════════════════════════

  function sanitizeFormSnapshot(entries) {
    if (!Array.isArray(entries)) return [];
    const safe = [];
    for (const entry of entries) {
      if (!entry || typeof entry !== "object") continue;
      if (isSensitiveFieldDescriptor(entry)) continue;
      const val = String(entry.value ?? "");
      if (SENSITIVE_VALUE_RE.test(val)) continue;
      safe.push({
        fingerprint: normalizeFingerprint(entry.fingerprint || entry),
        type: normLower(entry.type || "text", 24),
        value: val.slice(0, 400),
        checked: typeof entry.checked === "boolean" ? entry.checked : undefined,
      });
      if (safe.length >= 40) break;
    }
    return safe;
  }

  function buildDryRunDiff(params = {}) {
    const actionType = normStr(params.actionType || "CLICK", 32).toUpperCase();
    const targetLabel = normStr(params.targetLabel || "target element", 120);
    const oldValue = params.oldValue !== undefined ? normStr(String(params.oldValue), 200) : "";
    const proposedValue = params.proposedValue !== undefined ? normStr(String(params.proposedValue), 200) : "";
    const consequential = Boolean(params.consequential);
    const riskReason = normStr(params.riskReason || "", 160);

    const lines = [`ACTION  ${actionType}`, `TARGET  ${targetLabel}`];
    if (oldValue || proposedValue) {
      if (oldValue) lines.push(`- ${oldValue}`);
      if (proposedValue) lines.push(`+ ${proposedValue}`);
    }
    if (consequential) {
      lines.push(`RISK    ${riskReason || "Consequential state change"}`);
    }
    return {
      actionType,
      targetLabel,
      oldValue,
      proposedValue,
      consequential,
      riskReason,
      summary: lines.join("\n"),
    };
  }

  function pruneCheckpointRing(nodes, max = MAX_CHECKPOINTS) {
    if (!Array.isArray(nodes)) return [];
    if (nodes.length <= max) return nodes;
    const sorted = [...nodes].sort((a, b) => Number(a.createdAt || 0) - Number(b.createdAt || 0));
    return sorted.slice(sorted.length - max);
  }

  function getBranchLineage(nodes, nodeId) {
    if (!Array.isArray(nodes) || !nodeId) return [];
    const byId = new Map(nodes.map((n) => [n.id, n]));
    const lineage = [];
    let cur = byId.get(nodeId);
    const guard = new Set();
    while (cur && !guard.has(cur.id)) {
      guard.add(cur.id);
      lineage.push(cur);
      cur = cur.parentId ? byId.get(cur.parentId) : null;
    }
    return lineage.reverse();
  }

  // ═══════════════════════════════════════════════════════════════════════════
  // 6. TAINT-TRACKING INJECTION FIREWALL
  // ═══════════════════════════════════════════════════════════════════════════

  function scanTextForTaint(rawText, meta = {}) {
    const raw = String(rawText ?? "");
    const findings = [];
    let cleaned = raw;

    if (ZERO_WIDTH_RE.test(cleaned)) {
      ZERO_WIDTH_RE.lastIndex = 0;
      findings.push({ code: "zero_width_chars", severity: "medium", reason: "Zero-width obfuscation characters stripped" });
      cleaned = cleaned.replace(ZERO_WIDTH_RE, "");
    }

    if (meta.displayNone) findings.push({ code: "hidden_display_none", severity: "medium", reason: "Text inside display:none element" });
    if (meta.zeroOpacity) findings.push({ code: "hidden_zero_opacity", severity: "medium", reason: "Text inside zero-opacity element" });
    if (meta.offscreen) findings.push({ code: "hidden_offscreen", severity: "medium", reason: "Text positioned off-screen" });
    if (meta.colorMatch) findings.push({ code: "hidden_color_match", severity: "high", reason: "Text foreground matches background color" });
    if (meta.htmlComment) findings.push({ code: "html_comment", severity: "medium", reason: "HTML comment payload" });

    for (const pat of INJECTION_PATTERNS) {
      if (pat.re.test(cleaned)) {
        findings.push({ code: pat.code, severity: pat.severity, reason: `Matched injection pattern: ${pat.code}` });
      }
    }

    const tainted = findings.length > 0;
    const highSeverity = findings.some((f) => f.severity === "high");
    const hiddenWithText = Boolean(meta.displayNone || meta.zeroOpacity || meta.offscreen || meta.colorMatch || meta.htmlComment) && cleaned.trim().length > 0;
    const quarantined = highSeverity || (hiddenWithText && findings.some((f) => INJECTION_PATTERNS.some((p) => p.code === f.code)));

    return {
      tainted,
      quarantined,
      highSeverity,
      findings,
      cleanedText: cleaned,
      preview: normStr(cleaned, 140),
    };
  }

  function quarantineUntrustedBlocks(blocks, strictness = "quarantine") {
    const list = Array.isArray(blocks) ? blocks : [];
    const cleanBlocks = [];
    const quarantined = [];
    let requireApproval = false;

    for (const b of list) {
      const text = typeof b === "string" ? b : String(b?.text ?? "");
      const meta = typeof b === "object" && b ? b : {};
      const scan = scanTextForTaint(text, meta);
      const isHiddenTrap = Boolean(meta.displayNone || meta.zeroOpacity || meta.offscreen || meta.colorMatch || meta.htmlComment);

      if (scan.quarantined || isHiddenTrap) {
        const entry = {
          id: makeId("fw"),
          timestamp: Date.now(),
          url: normStr(meta.url || "", 200),
          reasonCode: scan.findings[0]?.code || "hidden_dom",
          severity: scan.highSeverity ? "high" : "medium",
          quarantinedSnippetPreview: scan.preview,
          actionTaken: strictness === "block_approve" && scan.highSeverity ? "blocked_require_approval" : "quarantined_stripped",
        };
        quarantined.push(entry);
        if (strictness === "block_approve" && scan.highSeverity) {
          requireApproval = true;
        }
        continue;
      }

      cleanBlocks.push(scan.cleanedText);
    }

    return {
      cleanBlocks,
      quarantined,
      blockedCount: quarantined.length,
      requireApproval,
    };
  }

  const SidekickLab = {
    // Limits
    MAX_MACROS,
    MAX_GROUNDING_MAPS,
    MAX_EVAL_CASES,
    MAX_EVAL_RUNS,
    MAX_CHECKPOINTS,
    MAX_FIREWALL_ENTRIES,
    DEFAULT_CONTEXT_LIMIT_TOKENS,
    DEFAULT_MATCH_CONFIDENCE,

    // Shared helpers
    isSensitiveFieldDescriptor,
    estimateTokens,

    // 1. Action compiler
    normalizeFingerprint,
    scoreFingerprintMatch,
    findBestFingerprintMatch,
    compileMacroFromTrace,
    applyMacroParameters,
    patchMacroStep,

    // 2. Grounding lens
    extractCheckableClaims,
    alignClaimsToSources,

    // 3. Context X-Ray
    buildContextBudgetFrame,
    assemblePrunedContext,

    // 4. Eval harness
    evaluateAssertions,
    summarizeEvalRun,
    diffEvalRuns,

    // 5. Checkpoints & dry-run
    sanitizeFormSnapshot,
    buildDryRunDiff,
    pruneCheckpointRing,
    getBranchLineage,

    // 6. Taint-tracking firewall
    scanTextForTaint,
    quarantineUntrustedBlocks,
  };

  root.SidekickLab = SidekickLab;
  if (typeof module !== "undefined" && module.exports) {
    module.exports = SidekickLab;
  }
})(typeof globalThis !== "undefined" ? globalThis : self);
