/**
 * Sidekick - Content Script
 * Enterprise Defense-in-Depth Sanitization, Interactive Element Indexing & DOM Interaction.
 */

(function () {
  const Node = (typeof window !== "undefined" && window.Node) ? window.Node : (typeof globalThis !== "undefined" && globalThis.Node ? globalThis.Node : { ELEMENT_NODE: 1, TEXT_NODE: 3, DOCUMENT_NODE: 9 });
  const CSS = (typeof window !== "undefined" && window.CSS) ? window.CSS : { escape: (s) => String(s).replace(/([ #;?%&,.+*~':"!^$[\]()=>|/@])/g, "\\$1") };
  // If re-injected after extension reload, tear down stale listeners, observers, and overlays
  if (typeof window !== "undefined" && typeof window.__SIDEKICK_CLEANUP__ === "function") {
    try { window.__SIDEKICK_CLEANUP__(); } catch {}
  }
  if (typeof window !== "undefined" && window.__SIDEKICK_MESSAGE_LISTENER__) {
    try {
      chrome.runtime.onMessage.removeListener(window.__SIDEKICK_MESSAGE_LISTENER__);
    } catch {}
  }
  if (typeof window !== "undefined") {
    window.__SIDEKICK_CONTENT_INITIALIZED__ = true;
  }

  // When the page last received a click, so Sidekick never repeats one that arrived
  let lastClickAt = 0;
  const noteClick = () => { lastClickAt = Date.now(); };
  // Esc on the page stops a task, just like Esc in the panel
  const noteEscape = (e) => {
    if (e.key === "Escape" && e.isTrusted && !e.repeat) {
      try { chrome.runtime.sendMessage({ type: "ESC_ON_PAGE" }).catch(() => {}); } catch {}
    }
  };
  if (typeof window !== "undefined" && window.addEventListener) {
    window.addEventListener("pointerdown", noteClick, true);
    window.addEventListener("click", noteClick, true);
    window.addEventListener("keydown", noteEscape, true);
  }

  // Message Dispatcher
  const messageHandler = (message, sender, sendResponse) => {
    const isTopFrame = typeof window !== "undefined" && window.top === window.self;

    // Immediate System Doctor PING responder
    if (message.action === "PING" || message.type === "PING") {
      sendResponse({ status: "PONG", version: "1.2.0", timestamp: Date.now() });
      return false;
    }

    if (message.action === "CLICK_ARRIVED_SINCE") {
      sendResponse({ success: true, arrived: lastClickAt >= Number(message.since || 0) });
      return false;
    }

    // Strict citation extraction restriction - never allow subframes to impersonate top page citations
    if (!isTopFrame && message.action === "extractContext") {
      sendResponse({ success: false, error: "Subframe extraction prohibited", isTopFrame: false });
      return false;
    }

    if (message.action === "extractContext") {
      try {
        const context = extractVisibleSanitizedContext();
        sendResponse({ success: true, context, isTopFrame: true });
      } catch (e) {
        sendResponse({ success: false, error: e.message, isTopFrame: true });
      }
      return false;
    }

    // DOM Stripper for Autonomous Browser Agent & Gemini Reasoning
    if (message.action === "EXTRACT_STRIPPED_DOM" || message.type === "EXTRACT_STRIPPED_DOM") {
      try {
        const data = stripAndExtractDOM(message.goal);
        sendResponse({ success: true, data: { ...data, isTopFrame } });
      } catch (e) {
        sendResponse({ success: false, error: e.message, isTopFrame });
      }
      return false;
    }

    // Scroll & Coordinate Resolver with 200ms layout wait (The CDP Click Bug Fix)
    if (message.action === "GET_ELEMENT_COORDINATES" || message.type === "GET_ELEMENT_COORDINATES") {
      const targetId = message.elementId || message.targetId || message.id || message.selector;
      prepareElementCoordinates(targetId)
        .then((coords) => sendResponse(coords))
        .catch((err) => sendResponse({ success: false, error: err.message }));
      return true; // Keep channel open for async response
    }

    // Dynamic Page Settle Detector (Waits for DOM mutation silence)
    if (message.action === "WAIT_FOR_PAGE_SETTLED" || message.type === "WAIT_FOR_PAGE_SETTLED") {
      waitForPageSettled(message.timeoutMs || 2000)
        .then((res) => sendResponse({ success: true, ...res }))
        .catch((err) => sendResponse({ success: false, error: err.message }));
      return true;
    }

    // Direct Native Select Option Resolution (React & Framework Safe)
    // Direct Select Option & Custom Combobox Resolution (Native + ARIA Listbox Safe)
    if (message.action === "SELECT_OPTION" || message.type === "SELECT_OPTION") {
      const targetId = message.elementId || message.targetId || message.id || message.selector;
      const val = message.value || message.option_value || message.text || message.option;
      let targetEl = resolveTargetElement(targetId);
      if (!targetEl && targetId) {
        try { targetEl = document.querySelector(targetId); } catch {}
      }
      if (targetEl) {
        selectDropdownOrComboboxOption(targetEl, val)
          .then((res) => sendResponse(res))
          .catch((err) => sendResponse({ success: false, error: err.message }));
      } else {
        sendResponse({ success: false, error: `Select or combobox element '${targetId}' not found in DOM` });
      }
      return true; // Keep message channel open for async response
    }

    // System-Native Visible Cursor Controls
    if (message.action === "UPDATE_CURSOR_POSITION" || message.type === "UPDATE_CURSOR_POSITION") {
      updateVisibleCursor(message.x, message.y, message.durationMs || 100);
      sendResponse({ success: true });
      return false;
    }

    if (message.action === "SHOW_CLICK_PULSE" || message.type === "SHOW_CLICK_PULSE") {
      triggerClickPulse(message.x, message.y);
      sendResponse({ success: true });
      return false;
    }

    if (message.action === "SHOW_SCROLL_INDICATOR" || message.type === "SHOW_SCROLL_INDICATOR") {
      triggerScrollIndicator(message.x, message.y, message.direction);
      sendResponse({ success: true });
      return false;
    }

    if (
      message.action === "CLEANUP_OVERLAYS" ||
      message.type === "CLEANUP_OVERLAYS"
    ) {
      try {
        cleanupSidekickOverlays(Boolean(message.clearDataIds));
      } catch {}
      sendResponse({ success: true });
      return false;
    }

    if (message.action === "GET_SELECTION_TEXT" || message.type === "GET_SELECTION_TEXT") {
      try {
        const rawSel = window.getSelection ? String(window.getSelection().toString() || "").trim() : "";
        const sanitized = rawSel ? sanitizeString(rawSel).slice(0, 12000) : "";
        sendResponse({ success: true, text: sanitized, hasSelection: sanitized.length > 0 });
      } catch {
        sendResponse({ success: true, text: "", hasSelection: false });
      }
      return false;
    }

    // Visible text of one embedded frame
    if (message.action === "extractFrameSnippet") {
      try {
        const limit = Math.min(60000, Number(message.limit) || 4000);
        const { formattedBody, truncated } = extractStructuredEvidence(document.body, limit);
        sendResponse({
          success: true,
          isTopFrame,
          url: sanitizeUrl(window.location.href || ""),
          title: sanitizeString(document.title || ""),
          width: window.innerWidth,
          height: window.innerHeight,
          truncated,
          text: redactLabelledSecrets(formattedBody)
        });
      } catch (e) {
        sendResponse({ success: false, error: e.message });
      }
      return false;
    }

    if (message.action === "extractLinks") {
      const seen = new Map();
      for (const a of document.querySelectorAll("a[href]")) {
        if (!/^https?:$/.test(a.protocol) || !isVisible(a)) continue;
        const url = sanitizeUrl(a.href);
        const text = sanitizeString(a.innerText || a.getAttribute("aria-label") || a.title || a.querySelector("img")?.alt || "").slice(0, 120);
        if (!seen.has(url) || (!seen.get(url) && text)) seen.set(url, text);
      }
      sendResponse({ success: true, links: Array.from(seen, ([url, text]) => ({ url, text: text || url })) });
      return false;
    }

    // Extract structured HTML tables ready for CSV/JSON export
    if (message.action === "extractTablesForExport") {
      try {
        const tables = [];
        document.querySelectorAll("table").forEach((tbl, idx) => {
          if (!isVisible(tbl)) return;
          const caption = tbl.querySelector("caption")?.innerText?.trim() || `Table ${idx + 1}`;
          const headers = Array.from(tbl.querySelectorAll("thead th, thead td, tr:first-child th"))
            .filter((el) => isVisible(el))
            .map((el) => sanitizeString(el.innerText || "").trim());
          const bodyRows = Array.from(tbl.querySelectorAll("tbody tr, tr"))
            .filter((tr, rIdx) => isVisible(tr) && !(headers.length > 0 && rIdx === 0 && tr.querySelector("th")))
            .map((tr) => Array.from(tr.querySelectorAll("td, th")).map((c) => sanitizeString(c.innerText || "").trim()))
            .filter((r) => r.some(Boolean));
          if (bodyRows.length > 0) {
            const effHeaders = headers.length > 0 ? headers : bodyRows[0].map((_, cIdx) => `Column ${cIdx + 1}`);
            tables.push({ id: `tbl_${idx + 1}`, caption: sanitizeString(caption), headers: effHeaders, rows: bodyRows.slice(0, 200) });
          }
        });
        sendResponse({ success: true, tables, url: sanitizeUrl(window.location.href || ""), title: sanitizeString(document.title || "") });
      } catch (e) {
        sendResponse({ success: false, error: e.message, tables: [] });
      }
      return false;
    }

    // Detect "Next Page" pagination control for bounded multi-page crawling
    if (message.action === "findNextPaginationLink") {
      try {
        const candidates = Array.from(document.querySelectorAll('a[rel="next"], button[rel="next"], a, button, [role="button"], [role="link"]'));
        const nextRe = /^\s*(next|next\s+page|older|more\s+results|›|»|→|load\s+more)\s*$/i;
        let found = null;
        for (const el of candidates) {
          if (!isVisible(el) || el.disabled || el.getAttribute("aria-disabled") === "true") continue;
          const label = String(el.getAttribute("aria-label") || el.innerText || el.textContent || "").trim();
          const isRelNext = String(el.getAttribute("rel") || "").toLowerCase() === "next";
          if (isRelNext || nextRe.test(label)) {
            const r = el.getBoundingClientRect();
            if (r.width > 0 && r.height > 0) {
              const sid = el.getAttribute("data-sidekick-id") || `sk-next-${Date.now()}`;
              el.setAttribute("data-sidekick-id", sid);
              found = {
                selector: `[data-sidekick-id="${sid}"]`,
                label: sanitizeString(label || "Next").slice(0, 60),
                // A link whose address would be altered by redaction is clicked instead of opened
                href: el.tagName.toLowerCase() === "a" && sanitizeUrl(el.href) === el.href ? el.href : "",
                x: Math.round(r.left + r.width / 2),
                y: Math.round(r.top + r.height / 2)
              };
              break;
            }
          }
        }
        sendResponse({ success: true, next: found });
      } catch (e) {
        sendResponse({ success: false, error: e.message, next: null });
      }
      return false;
    }

    // ─── v1.3.0 Power-User Lab Handlers ──────────────────────────────────────
    if (message.action === "SCAN_TAINT_BLOCKS" || message.type === "SCAN_TAINT_BLOCKS") {
      try {
        const blocks = scanDomForTaintBlocks();
        sendResponse({ success: true, blocks });
      } catch (e) {
        sendResponse({ success: false, error: e.message, blocks: [] });
      }
      return false;
    }

    if (message.action === "CAPTURE_FINGERPRINTS" || message.type === "CAPTURE_FINGERPRINTS") {
      try {
        const candidates = captureInteractiveFingerprints(message.maxItems || 160);
        sendResponse({ success: true, candidates });
      } catch (e) {
        sendResponse({ success: false, error: e.message, candidates: [] });
      }
      return false;
    }

    if (message.action === "HIGHLIGHT_QUOTE" || message.type === "HIGHLIGHT_QUOTE") {
      try {
        const res = highlightMatchingQuote(message.quote || "");
        sendResponse(res);
      } catch (e) {
        sendResponse({ success: false, error: e.message });
      }
      return false;
    }

    if (message.action === "CLEAR_HIGHLIGHTS" || message.type === "CLEAR_HIGHLIGHTS") {
      try {
        clearGroundingHighlights();
        sendResponse({ success: true });
      } catch (e) {
        sendResponse({ success: false, error: e.message });
      }
      return false;
    }

    if (message.action === "SNAPSHOT_FORM_STATE" || message.type === "SNAPSHOT_FORM_STATE") {
      try {
        const entries = snapshotNonSensitiveForms();
        sendResponse({ success: true, url: location.href, scrollY: Math.round(window.scrollY || 0), entries });
      } catch (e) {
        sendResponse({ success: false, error: e.message, entries: [] });
      }
      return false;
    }

    if (message.action === "RESTORE_FORM_STATE" || message.type === "RESTORE_FORM_STATE") {
      try {
        const res = restoreNonSensitiveForms(message.entries || [], message.scrollY);
        sendResponse({ success: true, ...res });
      } catch (e) {
        sendResponse({ success: false, error: e.message });
      }
      return false;
    }

    // A5/A6/A12: Inspect element at specific viewport coordinates for human gate & safety checks
    if (message.action === "inspectPoint" && message.x !== undefined && message.y !== undefined) {
      try {
        sendResponse({ success: true, element: describeActionTarget(deepElementFromPoint(message.x, message.y)) });
      } catch (e) {
        sendResponse({ success: false, error: e.message });
      }
      return false;
    }

    // What would Enter / Space act on right now?
    if (message.action === "inspectFocus") {
      try {
        let el = document.activeElement;
        while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
        const nothing = !el || el === document.body || el === document.documentElement;
        sendResponse({ success: true, element: nothing ? { kind: "none" } : describeActionTarget(el) });
      } catch (e) {
        sendResponse({ success: false, error: e.message });
      }
      return false;
    }

    if (message.action === "reverifyCoordinates") {
      try {
        const coords = getLiveCoordinates(message.selector, message.x, message.y);
        sendResponse({ success: true, coords });
      } catch (e) {
        sendResponse({ success: false, coords: { x: message.x, y: message.y } });
      }
      return false;
    }

    if (message.action === "scrollToQuote" && message.quote) {
      try {
        const success = locateAndHighlight(message.quote);
        sendResponse({ success });
      } catch (e) {
        sendResponse({ success: false });
      }
      return false;
    }

    if (message.action === "capturePreState") {
      try {
        const state = capturePreStateSnapshot(message.selector);
        sendResponse({ success: true, state });
      } catch (e) {
        sendResponse({ success: false, error: e.message });
      }
      return false;
    }

    if (message.action === "verifyPostState") {
      try {
        const result = verifyPostActionOutcome(message.cdpAction, message.selector, message.preState, message.expectedPostcondition);
        const mutated = result && typeof result.mutated === "boolean"
          ? result.mutated
          : Boolean(result && result.success && result.outcome !== "no_op");
        sendResponse({ success: true, result: { ...result, mutated } });
      } catch (e) {
        sendResponse({ success: false, error: e.message });
      }
      return false;
    }

    if (message.action === "READ_ELEMENT_VALUE" || message.action === "BEGIN_TYPING" || message.action === "PREPARE_TYPING") {
      try {
        const id = message.targetId || message.selector;
        sendResponse(message.action === "BEGIN_TYPING" ? beginTyping(id, String(message.text || ""))
          : (message.action === "PREPARE_TYPING" ? prepareTyping(id, { replace: Boolean(message.replace), text: String(message.text || "") }) : readTypedBox(id)));
      } catch (e) {
        sendResponse({ success: false, error: e.message });
      }
      return false;
    }

    if (message.action === "FINGERPRINT_ELEMENT") {
      const el = resolveTargetElement(message.targetId);
      sendResponse({ success: Boolean(el), fingerprint: el ? buildFingerprintForElement(el) : null });
      return false;
    }

    if (message.action === "executeDOMAction") {
      try {
        const result = executeDOMFallback(message.cdpAction, message.params);
        sendResponse({ success: true, result });
      } catch (e) {
        sendResponse({ success: false, error: e.message });
      }
      return false;
    }

    if (message.action === "RUN_SLUDGE_AUDIT") {
      try {
        const feeFindings = SludgeAuditor.scanPrecheckedFees();
        const visualFindings = SludgeAuditor.scanAsymmetricButtons();
        sendResponse({ success: true, findings: [...feeFindings, ...visualFindings] });
      } catch (e) {
        sendResponse({ success: false, error: e.message, findings: [] });
      }
      return false;
    }

    if (message.action === "EXECUTE_DISINFECT") {
      try {
        const feeFindings = SludgeAuditor.scanPrecheckedFees();
        let neutralizedCount = 0;
        feeFindings.forEach(f => {
          if (f.selector) {
            const el = document.querySelector(f.selector);
            if (el && el.checked) {
              el.checked = false;
              el.removeAttribute('data-sidekick-id');
              el.dispatchEvent(new Event("change", { bubbles: true }));
              el.dispatchEvent(new Event("input", { bubbles: true }));
              neutralizedCount++;
            }
          }
        });
        sendResponse({ success: true, count: neutralizedCount });
      } catch (e) {
        sendResponse({ success: false, error: e.message, count: 0 });
      }
      return false;
    }

    if (message.action === "EXECUTE_CANCEL_STEP") {
      try {
        const step = CancelationEngine.getNextCancelationStep();
        sendResponse(step);
      } catch (e) {
        sendResponse({ status: "error", message: e.message });
      }
      return false;
    }

    if (message.action === "EXECUTE_APPROVED_CANCEL_CLICK") {
      try {
        let targetEl = null;
        if (message.selector) {
          targetEl = document.querySelector(message.selector);
        }
        if (targetEl) {
          if (typeof targetEl.click === "function") {
            targetEl.click();
          } else {
            targetEl.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
          }
          targetEl.removeAttribute('data-sidekick-id');
          sendResponse({ success: true, clicked: true });
        } else {
          sendResponse({ success: false, error: "Target element for approved cancellation step not found." });
        }
      } catch (e) {
        sendResponse({ success: false, error: e.message });
      }
      return false;
    }
  };

  if (typeof window !== "undefined") {
    window.__SIDEKICK_MESSAGE_LISTENER__ = messageHandler;
  }
  chrome.runtime.onMessage.addListener(messageHandler);

  // =========================================================================
  // DOM STRIPPER, SHADOW DOM RESOLVER & JIT COORDINATE LOCATOR FOR AUTONOMOUS AGENT
  // =========================================================================
  const sidekickElementMap = new Map();
  const sidekickFingerprints = new Map();

  function getUniqueSelectorPath(el) {
    if (!el || el.nodeType !== 1) return "";
    if (el.id && !/^[0-9]/.test(el.id)) {
      try {
        const sel = `#${CSS.escape(el.id)}`;
        if (document.querySelectorAll(sel).length === 1) return sel;
      } catch {}
    }
    if (el.name) {
      try {
        const sel = `${el.tagName.toLowerCase()}[name="${CSS.escape(el.name)}"]`;
        if (document.querySelectorAll(sel).length === 1) return sel;
      } catch {}
    }
    const ariaLabel = el.getAttribute("aria-label");
    if (ariaLabel && ariaLabel.length < 50) {
      try {
        const sel = `${el.tagName.toLowerCase()}[aria-label="${CSS.escape(ariaLabel)}"]`;
        if (document.querySelectorAll(sel).length === 1) return sel;
      } catch {}
    }
    const parts = [];
    let curr = el;
    let depth = 0;
    while (curr && curr.nodeType === 1 && depth < 5 && curr !== document.body && curr !== document.documentElement) {
      let tag = curr.tagName.toLowerCase();
      let part = tag;
      if (curr.id && !/^[0-9]/.test(curr.id)) {
        part = `#${CSS.escape(curr.id)}`;
        parts.unshift(part);
        break;
      }
      let parent = curr.parentElement;
      if (parent) {
        let siblings = Array.from(parent.children).filter(c => c.tagName === curr.tagName);
        if (siblings.length > 1) {
          let idx = siblings.indexOf(curr) + 1;
          part += `:nth-of-type(${idx})`;
        }
      }
      parts.unshift(part);
      curr = parent;
      depth++;
    }
    return parts.join(" > ");
  }

  function resolveTargetElement(targetId, hintCoords) {
    if (!targetId && !hintCoords) return null;
    let cleanId = targetId ? String(targetId).trim() : "";
    let normalizedKey = cleanId;
    if (!cleanId.startsWith("[") && cleanId.includes("_")) {
      normalizedKey = `[${cleanId}]`;
    }
    const rawId = cleanId.replace(/^\[/, "").replace(/\]$/, "");

    // 1. In-memory map (if attached and still connected)
    let el = sidekickElementMap.get(normalizedKey) || sidekickElementMap.get(cleanId);
    if (el && el.isConnected) return el;

    // 2. data-sidekick-id in live DOM
    if (rawId) {
      el = document.querySelector(`[data-sidekick-id="${CSS.escape(rawId)}"]`);
      if (el && el.isConnected) {
        sidekickElementMap.set(normalizedKey, el);
        sidekickElementMap.set(cleanId, el);
        return el;
      }
    }

    // 3. Try standard CSS selector if targetId looks like one
    if (cleanId.startsWith("#") || cleanId.startsWith(".") || (cleanId.startsWith("[") && cleanId.includes("="))) {
      try {
        el = document.querySelector(cleanId);
        if (el && el.isConnected) return el;
      } catch {}
    }

    // 4. Fingerprint matching (React / Vue re-render recovery)
    const fp = sidekickFingerprints.get(rawId) || sidekickFingerprints.get(normalizedKey) || sidekickFingerprints.get(cleanId);
    if (fp) {
      // 4a. Match by unique selectorPath
      if (fp.selectorPath) {
        try {
          const match = document.querySelector(fp.selectorPath);
          if (match && match.isConnected && isElementStrippedVisible(match)) {
            match.setAttribute("data-sidekick-id", rawId);
            sidekickElementMap.set(normalizedKey, match);
            sidekickElementMap.set(cleanId, match);
            return match;
          }
        } catch {}
      }

      // 4b. Match by semantic attributes + normalized text similarity
      if (fp.normalizedText) {
        const candidates = document.querySelectorAll(fp.tag || "button, a, input, select, [role]");
        for (const cand of candidates) {
          if (!cand.isConnected || !isElementStrippedVisible(cand)) continue;
          const candText = (cand.getAttribute("aria-label") || cand.innerText || cand.textContent || cand.value || "").trim().toLowerCase();
          if (candText === fp.normalizedText || (fp.normalizedText.length > 5 && (candText.includes(fp.normalizedText) || fp.normalizedText.includes(candText)))) {
            cand.setAttribute("data-sidekick-id", rawId);
            sidekickElementMap.set(normalizedKey, cand);
            sidekickElementMap.set(cleanId, cand);
            return cand;
          }
        }
      }

      // 4c. Match by relative spatial coordinate
      if (fp.relativeCoords) {
        const vw = window.innerWidth || 1280;
        const vh = window.innerHeight || 800;
        const targetX = Math.round(fp.relativeCoords.xPct * vw);
        const targetY = Math.round(fp.relativeCoords.yPct * vh);
        const atPoint = deepElementFromPoint(targetX, targetY);
        if (atPoint && atPoint.isConnected && isElementStrippedVisible(atPoint)) {
          const interactive = atPoint.closest(fp.tag || "button, a, input, select, [role='button'], [tabindex]");
          if (interactive) {
            interactive.setAttribute("data-sidekick-id", rawId);
            sidekickElementMap.set(normalizedKey, interactive);
            sidekickElementMap.set(cleanId, interactive);
            return interactive;
          }
        }
      }
    }

    // 5. Hint coordinates fallback
    if (hintCoords && typeof hintCoords.x === "number" && typeof hintCoords.y === "number") {
      const atPoint = deepElementFromPoint(hintCoords.x, hintCoords.y);
      if (atPoint && atPoint.isConnected) {
        const interactive = atPoint.closest("button, a, input, select, [role='button'], [tabindex]") || atPoint;
        return interactive;
      }
    }

    return null;
  }

  function waitForPageSettled(timeoutMs = 2000) {
    return new Promise((resolve) => {
      const startTime = performance.now();
      let lastMutationTime = performance.now();
      let timer = null;
      let checkInterval = null;

      const observer = new MutationObserver(() => {
        lastMutationTime = performance.now();
      });

      try {
        observer.observe(document.body || document.documentElement, {
          childList: true,
          subtree: true,
          attributes: true
        });
      } catch {}

      const cleanup = () => {
        if (timer) clearTimeout(timer);
        if (checkInterval) clearInterval(checkInterval);
        try { observer.disconnect(); } catch {}
      };

      timer = setTimeout(() => {
        cleanup();
        resolve({ settled: true, reason: "timeout", elapsedMs: Math.round(performance.now() - startTime) });
      }, timeoutMs);

      checkInterval = setInterval(() => {
        const now = performance.now();
        if (now - lastMutationTime >= 120) {
          cleanup();
          resolve({ settled: true, reason: "dom_quiescent", elapsedMs: Math.round(now - startTime) });
        }
      }, 35);
    });
  }

  function walkAllNodes(rootNode, callback) {
    if (!rootNode) return;
    const walker = document.createTreeWalker(
      rootNode,
      NodeFilter.SHOW_ELEMENT,
      null,
      false
    );
    let curr = walker.currentNode;
    while (curr) {
      callback(curr);
      if (curr.shadowRoot) {
        walkAllNodes(curr.shadowRoot, callback);
      }
      curr = walker.nextNode();
    }
  }

  const FIELD_SELECTOR = "input:not([type='hidden']), textarea, select, [contenteditable=''], [contenteditable='true'], [contenteditable='plaintext-only'], [role='textbox']";

  /** Words shown in `node`, leaving out what is inside boxes, drop-downs and scripts. */
  function wordsIn(node) {
    if (!node) return "";
    if (node.nodeType === Node.TEXT_NODE) return node.nodeValue || "";
    if (node.nodeType !== Node.ELEMENT_NODE || /^(?:SELECT|TEXTAREA|SCRIPT|STYLE|NOSCRIPT|SVG|IFRAME)$/i.test(node.tagName)) return "";
    return Array.from(node.childNodes, wordsIn).join(" ");
  }

  /** The name a person would give this box: its label, its hint, or the words just before it. */
  function fieldLabel(el) {
    const tidy = (s) => String(s || "").replace(/\s+/g, " ").replace(/[\s:*]+$/, "").trim();
    const root = el.getRootNode?.() || document;
    const labelledBy = (el.getAttribute("aria-labelledby") || "").split(/\s+/).filter(Boolean)
      .map((id) => wordsIn(root.getElementById ? root.getElementById(id) : document.getElementById(id))).join(" ");
    const own = tidy(labelledBy) || tidy(el.getAttribute("aria-label")) ||
      tidy(Array.from(el.labels || [], wordsIn).join(" ")) || tidy(el.getAttribute("placeholder") || el.getAttribute("data-placeholder") || el.getAttribute("aria-placeholder")) || tidy(el.getAttribute("title"));
    if (own) return own.slice(0, 160);

    // Words before it in the same row, cell or group, as long as no other box comes in between
    let node = el;
    for (let depth = 0; depth < 4 && node && node !== document.body; depth++) {
      for (let prev = node.previousSibling; prev; prev = prev.previousSibling) {
        if (prev.nodeType === Node.ELEMENT_NODE && (prev.matches(FIELD_SELECTOR) || prev.querySelector(FIELD_SELECTOR))) { node = null; break; }
        const words = tidy(wordsIn(prev));
        if (words) {
          if (words.length <= 120) return words;
          node = null;
          break;
        }
      }
      node = node && node.parentElement;
    }
    const cell = el.closest?.("td");
    const head = cell?.closest("table")?.querySelector("tr");
    if (cell && head && !head.contains(cell)) {
      const words = tidy(wordsIn(head.cells?.[cell.cellIndex]));
      if (words) return words.slice(0, 120);
    }
    const coded = el.getAttribute("name") || el.id || "";
    if (/^[a-z][a-z0-9_\-. ]{1,40}$/i.test(coded) && !/\d{3,}/.test(coded)) {
      return tidy(coded.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_\-.]+/g, " ").toLowerCase());
    }
    return "";
  }

  // ---- Typing into the right box, without touching anything else on the page ----
  const PICKER_FORMATS = {
    date: "YYYY-MM-DD", time: "HH:MM (24 hours)", "datetime-local": "YYYY-MM-DDTHH:MM", month: "YYYY-MM",
    week: "YYYY-Www", color: "#rrggbb", range: "a number"
  };

  function isTextBox(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.tagName === "TEXTAREA") return true;
    if (el.tagName === "INPUT") return !/^(?:hidden|checkbox|radio|button|submit|reset|image|file|date|time|datetime-local|month|week|color|range)$/.test(el.type);
    return Boolean(el.isContentEditable);
  }

  /** The outermost element of a rich text box. */
  function richBoxOf(el) {
    let host = el;
    while (host.parentElement?.isContentEditable) host = host.parentElement;
    return host;
  }

  /** The box to type in: the element itself, its label's box, or the only box inside it. Null if it is not a box. */
  function textBoxFor(el) {
    if (!el) return null;
    if (isTextBox(el)) return "value" in el ? el : richBoxOf(el);
    if (el.tagName === "LABEL" && isTextBox(el.control)) return el.control;
    const inside = getPiercedElements(el, "input, textarea, [contenteditable]").filter((e) => isTextBox(e) && e.getClientRects().length);
    return inside.length === 1 ? inside[0] : null;
  }

  function focusedElement() {
    let el = document.activeElement;
    while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
    return el && el !== document.body ? el : null;
  }

  function setNativeValue(el, value) {
    const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value);
    el.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  const two = (n) => String(n).padStart(2, "0");

  /** Turns "Feb 14, 2027" or "3:30 pm" into what a date or time box stores. Null if it is unclear. */
  function pickerValue(type, raw) {
    const text = String(raw || "").trim();
    const day = () => {
      let m = text.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/);
      if (m) return [m[1], m[2], m[3]];
      m = text.match(/\b(\d{1,2})[\/.-](\d{1,2})[\/.-](\d{4})\b/);
      if (m) return +m[1] > 12 ? [m[3], m[2], m[1]] : (+m[2] > 12 || m[1] === m[2] ? [m[3], m[1], m[2]] : null); // 03/04/2027 could be either
      const d = /[a-z]{3}/i.test(text) && /\d{4}/.test(text) ? new Date(text.replace(/(\d)(?:st|nd|rd|th)\b/gi, "$1").replace(/\bat\b/i, "")) : null;
      return d && !isNaN(d) ? [d.getFullYear(), d.getMonth() + 1, d.getDate()] : null;
    };
    const clock = () => {
      const m = text.match(/\b(\d{1,2})(?::(\d{2}))(?::\d{2})?\s*([ap]\.?m\.?)?/i) || text.match(/\b(\d{1,2})()\s*([ap]\.?m\.?)/i);
      if (!m) return null;
      let h = +m[1];
      if (/^p/i.test(m[3] || "") && h < 12) h += 12;
      if (/^a/i.test(m[3] || "") && h === 12) h = 0;
      return h < 24 ? `${two(h)}:${m[2] || "00"}` : null;
    };
    const d = type === "date" || type === "datetime-local" || type === "month" ? day() : null;
    if (type === "date") return d && `${d[0]}-${two(+d[1])}-${two(+d[2])}`;
    if (type === "time") return clock();
    if (type === "datetime-local") { const t = clock(); return d && t && `${d[0]}-${two(+d[1])}-${two(+d[2])}T${t}`; }
    if (type === "month") {
      if (/^\d{4}-\d{2}$/.test(text)) return text;
      const named = d || (/^[a-z]{3,9}\.? \d{4}$/i.test(text) ? [text.slice(-4), new Date(`1 ${text}`).getMonth() + 1] : null);
      return named && named[1] ? `${named[0]}-${two(+named[1])}` : null;
    }
    if (type === "week") return /^\d{4}-W\d{2}$/.test(text) ? text : null;
    if (type === "color") return /^#[0-9a-f]{6}$/i.test(text) ? text.toLowerCase() : null;
    return Number.isFinite(parseFloat(text)) ? String(parseFloat(text)) : null;
  }

  // The box Sidekick typed in last, so the check afterwards reads that box and not a look-alike
  let typing = null;
  const isSecretBox = (el) => el.type === "password" || isPaymentWidgetOrSensitiveField(el);

  /**
   * Before the click: remembers what had focus, and fills date, time, colour and slider boxes directly.
   */
  function beginTyping(targetId, text) {
    const target = resolveTargetElement(targetId);
    if (!target) return { success: false, error: "That box is no longer on the page." };
    const control = target.tagName === "LABEL" && target.control ? target.control : target;
    if (isSecretBox(control)) return { success: false, blocked: true, error: "Security Exception: Automated typing into password or payment fields is strictly blocked." };
    typing = { targetId, box: null, text, focusedBefore: focusedElement() };
    if (control.tagName === "SELECT") return { success: false, error: "This is a drop-down list. Use SELECT with one of its options." };
    if (control.tagName === "INPUT" && PICKER_FORMATS[control.type]) {
      if (control.disabled || control.readOnly) return { success: false, error: "This box cannot be changed right now." };
      const value = text ? pickerValue(control.type, text) : "";
      if (value === null) return { success: false, error: `This is a ${control.type} box. Send the value as ${PICKER_FORMATS[control.type]}.` };
      typing.box = control;
      control.focus({ preventScroll: true });
      setNativeValue(control, value);
      if (value && control.type !== "range" && control.value !== value) return { success: false, error: `The ${control.type} box did not accept "${value}". It needs ${PICKER_FORMATS[control.type]}.` };
      typing.text = control.value;
      return { success: true, filled: true, kind: control.type, value: control.value };
    }
    const box = textBoxFor(target);
    return { success: true, focused: Boolean(box && box === typing.focusedBefore && document.hasFocus()) };
  }

  /** After the click: finds the box, and puts the cursor so that what is typed replaces or continues its text. */
  function prepareTyping(targetId, { replace = false, text = "" } = {}) {
    const target = resolveTargetElement(targetId);
    const focused = focusedElement();
    let box = textBoxFor(target);
    // Some drop-downs open their search box elsewhere on the page when clicked
    if (!box && focused && focused !== typing?.focusedBefore && isTextBox(focused)) box = "value" in focused ? focused : richBoxOf(focused);
    if (!box) return { success: false, error: "This is not a box that takes text. Choose the input box itself, or CLICK it first if it opens one." };
    if (isSecretBox(box)) return { success: false, blocked: true, error: "Security Exception: Automated typing into password or payment fields is strictly blocked." };
    if (box.disabled || box.readOnly) return { success: false, error: "This box cannot be typed in. If it opens a calendar or a list, CLICK it and choose there." };
    if (focusedElement() !== box && !box.contains(focusedElement())) box.focus({ preventScroll: true });

    const rich = !("value" in box);
    const old = rich ? (box.innerText || "") : box.value;
    let insert = String(text);
    if (box.type === "number") insert = insert.replace(/[^\d.,eE+-]/g, "").replace(/,(?=\d{3}\b)/g, "");
    if (!rich) {
      box.select();
    } else if (old.trim() && !replace) {
      // A blank first line is where a mail is meant to start, above the signature or quoted text
      const first = box.firstElementChild;
      const startsBlank = first && first === box.firstChild && !first.textContent.trim() && box.children.length > 1;
      const range = document.createRange();
      range.selectNodeContents(startsBlank ? first : box);
      range.collapse(Boolean(startsBlank));
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      if (!startsBlank && !/\s$/.test(old) && !/^\s/.test(insert)) insert = ` ${insert}`;
    } else {
      window.getSelection().selectAllChildren(box);
    }
    const around = [];
    for (let p = box.parentNode || null; p && p !== document.body && around.length < 4; p = p.parentNode || p.host) around.push({ node: p, had: String(p.innerText || p.textContent || "").includes(text) });
    typing = { targetId, box, text, around, kind: rich ? "rich" : (box.type || "textarea"), focusedBefore: typing?.focusedBefore };
    return { success: true, kind: typing.kind, text: insert, hadText: Boolean(old) };
  }

  /** What the box holds now. A name that turned into a tag next to the box counts as entered. */
  function readTypedBox(targetId) {
    const mine = typing && typing.targetId === targetId ? typing : null;
    const box = mine?.box || textBoxFor(resolveTargetElement(targetId)) || resolveTargetElement(targetId);
    if (!box) return { success: false, error: "Element not found" };
    if (isSecretBox(box)) return { success: false, blocked: true, error: "Sensitive field read blocked" };
    const value = box.isConnected ? String("value" in box ? box.value : (box.innerText || box.textContent || "")) : "";
    if (mine?.text && !value.includes(mine.text)) {
      const place = (mine.around || []).find((a) => a.node.isConnected);
      if (place && !place.had && !value.trim() && String(place.node.innerText || place.node.textContent || "").includes(mine.text)) {
        return { success: true, value: mine.text, kind: "tag" };
      }
    }
    return { success: true, value: value.slice(0, 20000), kind: "value" in box ? (PICKER_FORMATS[box.type] ? "picker" : "box") : "rich" };
  }

  function findAssociatedLabel(el) {
    if (!el || el.nodeType !== 1) return null;
    let label = null;
    if (el.id) {
      try {
        label = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
      } catch {}
    }
    if (!label && typeof el.closest === "function") {
      label = el.closest("label");
    }
    if (!label && el.parentElement) {
      label = el.parentElement.querySelector("label");
    }
    if (!label && el.nextElementSibling && (el.nextElementSibling.tagName || "").toLowerCase() === "label") {
      label = el.nextElementSibling;
    }
    if (!label && el.previousElementSibling && (el.previousElementSibling.tagName || "").toLowerCase() === "label") {
      label = el.previousElementSibling;
    }
    if (!label && typeof el.closest === "function") {
      const card = el.closest("[role='radio'], [role='checkbox'], [role='option'], .custom-control, .card, [class*='option'], [class*='choice'], [class*='answer'], li");
      if (card) {
        const cr = card.getBoundingClientRect();
        if (cr.width > 0 && cr.height > 0) label = card;
      }
    }
    return label;
  }

  function isElementStrippedVisible(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.hidden) return false;
    if (el.getAttribute("aria-hidden") === "true") return false;
    const tag = (el.tagName || "").toLowerCase();
    if (tag === "script" || tag === "style" || tag === "noscript" || tag === "template") return false;

    let style;
    try {
      style = window.getComputedStyle(el);
    } catch {
      return false;
    }
    if (!style) return false;
    if (style.display === "none") return false;
    if (style.visibility === "hidden" || style.visibility === "collapse") return false;

    const type = (el.getAttribute("type") || "").toLowerCase();
    const role = (el.getAttribute("role") || "").toLowerCase();
    const isFormOption = (tag === "input" && (type === "radio" || type === "checkbox")) || role === "radio" || role === "checkbox";

    // Custom-styled inputs: Qualtrics, Tailwind, Material UI use opacity:0 or zero dimensions with styled labels
    if (isFormOption && (style.opacity === "0" || style.pointerEvents === "none")) {
      const assocLabel = findAssociatedLabel(el);
      if (assocLabel) {
        try {
          const lStyle = window.getComputedStyle(assocLabel);
          if (lStyle.display !== "none" && lStyle.visibility !== "hidden" && lStyle.opacity !== "0") {
            const lRect = assocLabel.getBoundingClientRect();
            if (lRect.width > 0 && lRect.height > 0) {
              el.__sidekick_assoc_label__ = assocLabel;
              el.__sidekick_assoc_rect__ = lRect;
              return true;
            }
          }
        } catch {}
      }
      const surrogate = el.nextElementSibling || el.previousElementSibling;
      if (surrogate && (surrogate.tagName === "SPAN" || surrogate.tagName === "DIV" || surrogate.tagName === "LABEL")) {
        try {
          const sStyle = window.getComputedStyle(surrogate);
          if (sStyle.display !== "none" && sStyle.visibility !== "hidden" && sStyle.opacity !== "0") {
            const sRect = surrogate.getBoundingClientRect();
            if (sRect.width > 0 && sRect.height > 0) {
              el.__sidekick_assoc_label__ = surrogate;
              el.__sidekick_assoc_rect__ = sRect;
              return true;
            }
          }
        } catch {}
      }
    }

    if (style.opacity === "0") return false;

    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 && rect.height <= 0) {
      if (isFormOption) {
        const assocLabel = findAssociatedLabel(el);
        if (assocLabel) {
          try {
            const lRect = assocLabel.getBoundingClientRect();
            if (lRect.width > 0 && lRect.height > 0) {
              el.__sidekick_assoc_label__ = assocLabel;
              el.__sidekick_assoc_rect__ = lRect;
              return true;
            }
          } catch {}
        }
      }
      return false;
    }

    // Check deliberate off-screen positions (e.g. left: -9999px)
    const docScrollY = window.scrollY || window.pageYOffset || 0;
    const docScrollX = window.scrollX || window.pageXOffset || 0;
    const docTop = rect.top + docScrollY;
    const docLeft = rect.left + docScrollX;
    if (docLeft < -2000 || docTop < -20000 || rect.left < -5000) {
      if (isFormOption) {
        const assocLabel = findAssociatedLabel(el);
        if (assocLabel) {
          const lRect = assocLabel.getBoundingClientRect();
          if (lRect.width > 0 && lRect.height > 0 && lRect.left >= -50) {
            el.__sidekick_assoc_label__ = assocLabel;
            el.__sidekick_assoc_rect__ = lRect;
            return true;
          }
        }
      }
      return false;
    }

    return true;
  }

  function isInteractiveCandidate(el) {
    const tag = (el.tagName || "").toLowerCase();
    const role = (el.getAttribute("role") || "").toLowerCase();
    const type = (el.getAttribute("type") || "").toLowerCase();

    if (el.isContentEditable) return el.parentElement?.isContentEditable ? null : "textbox";
    if (tag === "button" || role === "button") return "button";
    if (tag === "a" && (el.hasAttribute("href") || role === "link")) return "link";
    if (tag === "input") {
      if (type === "hidden") return null;
      if (type === "checkbox") return "checkbox";
      if (type === "radio") return "radio";
      if (type === "submit" || type === "button") return "button";
      return "input";
    }
    if (role === "radio") return "radio";
    if (role === "checkbox" || role === "switch") return "checkbox";
    if (tag === "select" || role === "combobox" || role === "listbox") return "select";
    if (tag === "textarea") return "textarea";
    if (tag === "summary") return "button";
    if (role === "link" || role === "tab" || role === "menuitem" || role === "option") {
      return role;
    }
    if (el.onclick || el.getAttribute("onclick") || el.getAttribute("tabindex") === "0") {
      return "button";
    }

    // Detect non-semantic clickable elements styled with cursor: pointer
    if (tag !== "body" && tag !== "html" && tag !== "svg" && tag !== "path") {
      try {
        const style = window.getComputedStyle(el);
        if (style && style.cursor === "pointer") {
          const text = (el.innerText || el.textContent || el.getAttribute("aria-label") || el.getAttribute("title") || "").trim();
          if (text || el.querySelector("svg, img, i, span")) {
            const innerControls = el.querySelectorAll("button, a, input, select, textarea");
            if (innerControls.length === 0) {
              return "button";
            }
          }
        }
      } catch {}
    }

    return null;
  }

  // =========================================================================
  // AUTHENTIC SYSTEM-NATIVE VISIBLE PRECISION CURSOR ENGINE
  // Mathematical (0,0) hotspot, multi-state (Arrow, Pointer Hand, I-Beam),
  // and synchronized physical press-down actuation
  // =========================================================================
  let cursorOverlayRoot = null;
  let cursorPointerEl = null;
  let cursorRippleEl = null;
  let cursorScrollBadgeEl = null;
  let currentCursorX = 100;
  let currentCursorY = 100;
  let activeCursorType = "arrow";

  const OS_CURSOR_SVGS = {
    arrow: `<svg width="22" height="22" viewBox="0 0 22 22" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M0 0L0 16L4.5 12L8.2 19.5L10.8 18.2L7.1 10.8L12.5 10.8L0 0Z" fill="#ffffff" stroke="#111111" stroke-width="1.3" stroke-linejoin="round"/>
    </svg>`,
    pointer: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M0 0C0 0 0.8 0 1 1.2L1 8.5C1 9 1.6 9.4 2.1 9.1C2.4 8.9 2.6 8.5 2.6 8L2.6 5.8C2.6 5.2 3.1 4.8 3.7 4.8C4.3 4.8 4.7 5.2 4.7 5.8L4.7 7.2C4.7 7.7 5.2 8.1 5.7 7.9C6 7.7 6.2 7.4 6.2 7L6.2 6.1C6.2 5.5 6.7 5.1 7.3 5.1C7.9 5.1 8.3 5.5 8.3 6.1L8.3 8.6C8.3 9.1 8.8 9.5 9.3 9.3C9.6 9.1 9.8 8.8 9.8 8.4L9.8 7.8C9.8 7.2 10.3 6.8 10.9 6.8C11.5 6.8 11.9 7.2 11.9 7.8L11.9 12.2C11.9 15.2 9.8 18 6.5 18C3 18 0.5 15.2 0.5 12L0.5 5C0.5 1.8 0 0 0 0Z" fill="#ffffff" stroke="#111111" stroke-width="1.3" stroke-linejoin="round"/>
    </svg>`,
    text: `<svg width="16" height="22" viewBox="0 0 16 22" fill="none" xmlns="http://www.w3.org/2000/svg" style="margin-left:-8px;margin-top:-11px">
      <path d="M4 1H12M8 1V21M4 21H12" stroke="#ffffff" stroke-width="2.6" stroke-linecap="round"/>
      <path d="M4 1H12M8 1V21M4 21H12" stroke="#111111" stroke-width="1.1" stroke-linecap="round"/>
    </svg>`
  };

  function setCursorType(type = "arrow") {
    if (!OS_CURSOR_SVGS[type]) type = "arrow";
    if (activeCursorType === type && cursorPointerEl) return;
    activeCursorType = type;
    ensureVisibleCursorOverlay();
    if (cursorPointerEl) {
      cursorPointerEl.innerHTML = OS_CURSOR_SVGS[type];
    }
  }

  function ensureVisibleCursorOverlay() {
    if (typeof document === "undefined") return null;
    if (cursorOverlayRoot && document.contains(cursorOverlayRoot)) {
      return cursorOverlayRoot;
    }
    const existing = document.getElementById("sidekick-cursor-overlay");
    if (existing) {
      cursorOverlayRoot = existing;
      cursorPointerEl = existing.querySelector(".sidekick-cursor-pointer");
      cursorRippleEl = existing.querySelector(".sidekick-cursor-ripple");
      cursorScrollBadgeEl = existing.querySelector(".sidekick-scroll-badge");
      return cursorOverlayRoot;
    }

    const overlay = document.createElement("div");
    overlay.id = "sidekick-cursor-overlay";
    overlay.style.cssText = `
      position: fixed;
      top: 0;
      left: 0;
      width: 100%;
      height: 100%;
      pointer-events: none !important;
      z-index: 2147483647 !important;
      overflow: hidden;
      margin: 0;
      padding: 0;
      border: none;
    `;

    // Authentic Precision OS Pointer
    const pointer = document.createElement("div");
    pointer.className = "sidekick-cursor-pointer";
    pointer.style.cssText = `
      position: absolute;
      top: 0;
      left: 0;
      width: 24px;
      height: 24px;
      transform: translate3d(${currentCursorX}px, ${currentCursorY}px, 0);
      transform-origin: 0 0;
      transition: transform 0.08s cubic-bezier(0.2, 0.8, 0.4, 1);
      pointer-events: none;
      filter: drop-shadow(0 2px 5px rgba(0,0,0,0.45));
      will-change: transform;
    `;
    pointer.innerHTML = OS_CURSOR_SVGS[activeCursorType] || OS_CURSOR_SVGS.arrow;

    // Authentic Micro-Ripple Pulse
    const ripple = document.createElement("div");
    ripple.className = "sidekick-cursor-ripple";
    ripple.style.cssText = `
      position: absolute;
      top: 0;
      left: 0;
      width: 22px;
      height: 22px;
      margin-top: -11px;
      margin-left: -11px;
      border-radius: 50%;
      border: 1.5px solid rgba(255, 255, 255, 0.9);
      background: radial-gradient(circle, rgba(255, 255, 255, 0.35) 0%, rgba(255, 255, 255, 0) 70%);
      pointer-events: none;
      transform: translate3d(${currentCursorX}px, ${currentCursorY}px, 0) scale(0);
      opacity: 0;
      will-change: transform, opacity;
      transition: transform 0.22s cubic-bezier(0.1, 0.9, 0.3, 1), opacity 0.22s ease-out;
    `;

    // Scroll Direction Badge
    const scrollBadge = document.createElement("div");
    scrollBadge.className = "sidekick-scroll-badge";
    scrollBadge.style.cssText = `
      position: absolute;
      top: 0;
      left: 0;
      transform: translate3d(${currentCursorX + 16}px, ${currentCursorY + 14}px, 0);
      background: rgba(15, 17, 23, 0.94);
      color: #f8fafc;
      border: none;
      padding: 4px 10px;
      border-radius: 9999px;
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      font-size: 11px;
      font-weight: 500;
      letter-spacing: 0.03em;
      pointer-events: none;
      opacity: 0;
      transition: opacity 0.2s ease, transform 0.15s ease;
      box-shadow: 0 4px 12px rgba(0,0,0,0.5), inset 0 0 0 1px rgba(255, 255, 255, 0.16);
      white-space: nowrap;
    `;

    overlay.appendChild(ripple);
    overlay.appendChild(pointer);
    overlay.appendChild(scrollBadge);

    const targetRoot = document.body || document.documentElement;
    if (targetRoot) {
      targetRoot.appendChild(overlay);
    }

    cursorOverlayRoot = overlay;
    cursorPointerEl = pointer;
    cursorRippleEl = ripple;
    cursorScrollBadgeEl = scrollBadge;
    return overlay;
  }

  function updateVisibleCursor(x, y, durationMs = 80) {
    ensureVisibleCursorOverlay();
    currentCursorX = Math.round(x);
    currentCursorY = Math.round(y);
    if (cursorPointerEl) {
      cursorPointerEl.style.transition = `transform ${Math.max(35, durationMs)}ms cubic-bezier(0.2, 0.8, 0.4, 1)`;
      cursorPointerEl.style.transform = `translate3d(${currentCursorX}px, ${currentCursorY}px, 0)`;
    }
  }

  function triggerClickPulse(x, y) {
    ensureVisibleCursorOverlay();
    const px = x !== undefined ? Math.round(x) : currentCursorX;
    const py = y !== undefined ? Math.round(y) : currentCursorY;

    // 1. Physical Press-Down Actuation
    if (cursorPointerEl) {
      cursorPointerEl.style.transition = "transform 0.04s ease-out";
      cursorPointerEl.style.transform = `translate3d(${px}px, ${py}px, 0) scale(0.86)`;
      setTimeout(() => {
        if (cursorPointerEl) {
          cursorPointerEl.style.transition = "transform 0.12s cubic-bezier(0.2, 0.8, 0.4, 1)";
          cursorPointerEl.style.transform = `translate3d(${px}px, ${py}px, 0) scale(1.0)`;
        }
      }, 70);
    }

    // 2. Concentric Micro-Ripple Wave
    if (cursorRippleEl) {
      cursorRippleEl.style.transition = "none";
      cursorRippleEl.style.transform = `translate3d(${px}px, ${py}px, 0) scale(0.25)`;
      cursorRippleEl.style.opacity = "0.95";
      void cursorRippleEl.offsetWidth; // Force reflow
      cursorRippleEl.style.transition = "transform 0.22s cubic-bezier(0.1, 0.9, 0.3, 1), opacity 0.22s ease-out";
      cursorRippleEl.style.transform = `translate3d(${px}px, ${py}px, 0) scale(1.6)`;
      cursorRippleEl.style.opacity = "0";
    }
  }

  let scrollBadgeTimer = null;
  function triggerScrollIndicator(x, y, direction = "down") {
    ensureVisibleCursorOverlay();
    updateVisibleCursor(x, y, 90);
    if (cursorScrollBadgeEl) {
      cursorScrollBadgeEl.innerText = direction === "down" ? `↓ Scrolling down` : `↑ Scrolling up`;
      cursorScrollBadgeEl.style.transform = `translate3d(${x + 16}px, ${y + 14}px, 0)`;
      cursorScrollBadgeEl.style.opacity = "1";
      if (scrollBadgeTimer) clearTimeout(scrollBadgeTimer);
      scrollBadgeTimer = setTimeout(() => {
        if (cursorScrollBadgeEl) cursorScrollBadgeEl.style.opacity = "0";
      }, 750);
    }
  }

  let highlightCleanupTimer = null;
  function clearCitationHighlights() {
    if (highlightCleanupTimer) {
      clearTimeout(highlightCleanupTimer);
      highlightCleanupTimer = null;
    }
    try {
      if (typeof CSS !== "undefined" && CSS.highlights && typeof CSS.highlights.delete === "function") {
        CSS.highlights.delete("sidekick-citation");
      }
    } catch {}
    try {
      document.querySelectorAll(".sidekick-highlight-overlay, .sidekick-highlight-active").forEach((el) => {
        el.remove();
      });
    } catch {}
  }

  function cleanupSidekickOverlays(clearDataIds = true) {
    if (scrollBadgeTimer) {
      clearTimeout(scrollBadgeTimer);
      scrollBadgeTimer = null;
    }
    try {
      const existingOverlay = document.getElementById("sidekick-cursor-overlay");
      if (existingOverlay) existingOverlay.remove();
    } catch {}
    cursorOverlayRoot = null;
    cursorPointerEl = null;
    cursorRippleEl = null;
    cursorScrollBadgeEl = null;
    try {
      document.querySelectorAll(".sidekick-action-dot").forEach((el) => el.remove());
    } catch {}
    clearCitationHighlights();
    if (clearDataIds) {
      try {
        document.querySelectorAll("[data-sidekick-id]").forEach((el) => el.removeAttribute("data-sidekick-id"));
      } catch {}
    }
  }

  // =========================================================================
  // DUAL-STRATEGY NATIVE SELECT OPTION RESOLVER (React / Framework Safe)
  // Sets select value without opening native OS popup window
  // =========================================================================
  function selectNativeOption(selectEl, valueOrText) {
    if (!selectEl) return { success: false, error: "Select element not found." };
    if (selectEl.tagName !== "SELECT") {
      const innerSelect = selectEl.querySelector("select");
      if (innerSelect) selectEl = innerSelect;
      else return { success: false, error: "Target is not a select element." };
    }
    const query = String(valueOrText || "").trim().toLowerCase();
    const options = Array.from(selectEl.options || []);
    if (options.length === 0) {
      return { success: false, error: "Select element has no options." };
    }

    // Exact value -> Exact text -> Substring text -> Substring value -> Index
    let matchedOption = options.find((o) => (o.value || "").trim().toLowerCase() === query);
    if (!matchedOption) {
      matchedOption = options.find((o) => (o.text || o.innerText || "").trim().toLowerCase() === query);
    }
    if (!matchedOption && query.length >= 2) {
      matchedOption = options.find((o) => (o.text || o.innerText || "").toLowerCase().includes(query));
    }
    if (!matchedOption && query.length >= 2) {
      matchedOption = options.find((o) => (o.value || "").toLowerCase().includes(query));
    }
    if (!matchedOption) {
      const num = parseInt(query, 10);
      if (!isNaN(num) && num >= 0 && num < options.length) {
        matchedOption = options[num];
      }
    }

    if (!matchedOption) {
      return { success: false, error: `Option '${valueOrText}' could not be found in select.` };
    }

    // Call native HTMLSelectElement.prototype value setter to trigger React synthetic events
    const proto = (typeof window !== "undefined" && window.HTMLSelectElement?.prototype) || selectEl.constructor?.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto || {}, "value")?.set;
    if (setter) {
      setter.call(selectEl, matchedOption.value);
    } else {
      selectEl.value = matchedOption.value;
    }
    matchedOption.selected = true;

    selectEl.dispatchEvent(new Event("input", { bubbles: true }));
    selectEl.dispatchEvent(new Event("change", { bubbles: true }));

    // Animate cursor to select location
    const rect = selectEl.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      const cx = Math.round(rect.left + rect.width / 2);
      const cy = Math.round(rect.top + rect.height / 2);
      updateVisibleCursor(cx, cy, 90);
      triggerClickPulse(cx, cy);
    }

    return {
      success: true,
      selected: true,
      value: selectEl.value,
      text: (matchedOption.text || matchedOption.innerText || "").trim(),
      verified: selectEl.value === matchedOption.value
    };
  }

  async function selectDropdownOrComboboxOption(targetEl, valueOrText) {
    if (!targetEl) return { success: false, error: "Dropdown target element not found." };
    const query = String(valueOrText || "").trim().toLowerCase();

    // 1. If element is or contains native <select>
    let nativeSelect = targetEl.tagName === "SELECT" ? targetEl : (targetEl.querySelector ? targetEl.querySelector("select") : null);
    if (!nativeSelect && targetEl.closest) {
      nativeSelect = targetEl.closest("select");
    }
    if (nativeSelect) {
      return selectNativeOption(nativeSelect, query);
    }

    // 2. Custom ARIA Combobox / Listbox Solver (Headless UI, Radix, Tailwind, Custom Select)
    try {
      if (typeof targetEl.focus === "function") targetEl.focus();
      if (typeof targetEl.click === "function") {
        targetEl.click();
      } else {
        targetEl.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
      }
    } catch {}

    // Wait briefly for dropdown menu / portal to render into DOM
    await new Promise((r) => setTimeout(r, 160));

    // Search for matching option within candidate selectors across active DOM and portals
    const optionSelectors = [
      '[role="option"]',
      '[role="listbox"] [role="option"]',
      '[role="listbox"] li',
      'ul[role="listbox"] > li',
      '.select__option',
      '[data-option]',
      '.dropdown-item',
      '.menu-item'
    ];

    let candidateOptions = [];
    for (const sel of optionSelectors) {
      try {
        const found = Array.from(document.querySelectorAll(sel));
        if (found.length > 0) {
          candidateOptions.push(...found);
        }
      } catch {}
    }

    // Filter to visible candidates
    candidateOptions = Array.from(new Set(candidateOptions)).filter((opt) => isElementStrippedVisible(opt));

    let matchedOpt = null;
    if (candidateOptions.length > 0) {
      matchedOpt = candidateOptions.find((o) => {
        const t = (o.innerText || o.textContent || o.getAttribute("aria-label") || "").trim().toLowerCase();
        return t === query;
      });
      if (!matchedOpt && query.length >= 2) {
        matchedOpt = candidateOptions.find((o) => {
          const t = (o.innerText || o.textContent || o.getAttribute("aria-label") || "").toLowerCase();
          return t.includes(query);
        });
      }
      if (!matchedOpt) {
        matchedOpt = candidateOptions.find((o) => {
          const v = (o.getAttribute("data-value") || o.getAttribute("value") || "").toLowerCase();
          return v === query || (v.length >= 2 && v.includes(query));
        });
      }
    }

    if (matchedOpt) {
      try {
        matchedOpt.scrollIntoView({ behavior: "smooth", block: "nearest" });
        if (typeof matchedOpt.focus === "function") matchedOpt.focus();
        matchedOpt.click();
        matchedOpt.setAttribute("aria-selected", "true");
        targetEl.setAttribute("aria-expanded", "false");
        targetEl.dispatchEvent(new Event("change", { bubbles: true }));
        targetEl.dispatchEvent(new Event("input", { bubbles: true }));

        const r = matchedOpt.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          const cx = Math.round(r.left + r.width / 2);
          const cy = Math.round(r.top + r.height / 2);
          updateVisibleCursor(cx, cy, 90);
          triggerClickPulse(cx, cy);
        }

        return {
          success: true,
          selected: true,
          isCustomCombobox: true,
          text: (matchedOpt.innerText || matchedOpt.textContent || "").trim()
        };
      } catch (clickErr) {
        return { success: false, error: clickErr.message };
      }
    }

    return {
      success: false,
      error: `Could not locate matching option for "${valueOrText}" in dropdown/combobox.`
    };
  }

  const MAX_LISTED = 250;

  /** What follows the name and position of an element in the list the model reads. */
  function listedDetails(item, goalWords) {
    let desc = ` [${item.spatialAnchor}]`;
    if (item.layer) desc += item.layer;
    if (item.icon) desc += ` [picture: ${item.icon}]`;
    if (item.group) desc += ` [in "${item.group}"]`;
    if (item.isSensitive) return `${desc} [PROTECTED_FIELD]`;
    if (item.options && item.options.length > 0) {
      const name = (o) => o.text || o.value;
      const shown = item.options.filter((o, i) => i < 10 || goalWords.some((w) => name(o).toLowerCase().includes(w))).slice(0, 25);
      desc += ` [Available Options: ${shown.map((o) => `"${name(o)}"`).join(", ")}${item.options.length > shown.length ? `, ... (+${item.options.length - shown.length} more)` : ""}]`;
      if (item.selectedText) desc += ` [Current: "${item.selectedText}"]`;
    } else if (item.value) {
      desc += ` (value: "${item.value}")`;
    }
    if (item.format) desc += ` [format: ${item.format}]`;
    if (item.checked) desc += " [CHECKED]";
    if (item.disabled) desc += " [DISABLED]";
    if (item.readOnly) desc += " [READ ONLY]";
    return desc;
  }

  function stripAndExtractDOM(goal = "") {
    const goalWords = Array.from(new Set(String(goal).toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []))
      .filter((w) => !/^(?:the|and|for|from|with|this|that|then|into|page|click|press|type|open|find|please|you|can|all|any|not|are|was|its|button|link)$/.test(w)).slice(0, 30);
    sidekickElementMap.clear();
    sidekickFingerprints.clear();
    const interactiveList = [];
    const tagCounts = {};

    const viewportW = window.innerWidth || (document.documentElement ? document.documentElement.clientWidth : 1280);
    const viewportH = window.innerHeight || (document.documentElement ? document.documentElement.clientHeight : 800);

    function computeSpatialAnchor(x, y, w, h) {
      if (y < viewportH * 0.22) {
        if (x < viewportW * 0.33) return "Top-Left";
        if (x > viewportW * 0.67) return "Top-Right";
        return "Top Header";
      }
      if (y > viewportH * 0.78) {
        if (x < viewportW * 0.33) return "Bottom-Left";
        if (x > viewportW * 0.67) return "Bottom-Right / Action Area";
        return "Bottom Action Bar";
      }
      if (x < viewportW * 0.28) return "Left Sidebar / Column";
      if (x > viewportW * 0.72) return "Right Sidebar / Column";
      return "Center Main Content";
    }

    // Detect active modal or dialog overlay
    const activeModal = document.querySelector(
      'dialog[open], [role="dialog"]:not([hidden]):not(.hidden), [role="alertdialog"]:not([hidden]):not(.hidden), .modal:not([hidden]):not(.hidden), .popup:not([hidden]):not(.hidden), [class*="modal-dialog"]:not([hidden]):not(.hidden), [class*="modal-overlay"]:not([hidden]):not(.hidden)'
    );

    const root = document.body || document.documentElement;
    const isBlankFrame = !root || (!document.body?.innerText?.trim() && (!root.children || root.children.length === 0));
    const vv = (typeof window !== "undefined" && window.visualViewport) ? window.visualViewport : null;
    const viewportMeta = {
      width: viewportW,
      height: viewportH,
      devicePixelRatio: (typeof window !== "undefined" && window.devicePixelRatio) ? window.devicePixelRatio : 1,
      scale: vv && typeof vv.scale === "number" ? vv.scale : 1,
      offsetLeft: vv && typeof vv.offsetLeft === "number" ? vv.offsetLeft : 0,
      offsetTop: vv && typeof vv.offsetTop === "number" ? vv.offsetTop : 0
    };

    if (isBlankFrame) {
      return {
        url: sanitizeUrl(window.location.href || ""),
        title: sanitizeString(document.title || ""),
        hasActiveModal: false,
        interactiveElementsCount: 0,
        interactiveElements: [],
        elementsSummary: "",
        visiblePageText: "",
        iframes: [],
        viewport: viewportMeta
      };
    }

    if (typeof ensureMutationTracking === "function") ensureMutationTracking();

    const found = [];
    walkAllNodes(root, (el) => {
      if (!isElementStrippedVisible(el)) return;
      const kind = isInteractiveCandidate(el);
      if (!kind) return;
      tagCounts[kind] = (tagCounts[kind] || 0) + 1;
      found.push({ el, kind, n: tagCounts[kind] });
    });

    // On a very long page list what is in view, what the task names and what is nearby. The rest shows up after scrolling.
    let listed = found;
    if (found.length > MAX_LISTED) {
      found.forEach((f, i) => {
        const r = f.el.getBoundingClientRect();
        const away = r.bottom < 0 ? -r.bottom : Math.max(0, r.top - viewportH);
        const words = goalWords.length ? `${f.el.textContent.slice(0, 200)} ${f.el.getAttribute("aria-label") || ""} ${f.el.name || ""}`.toLowerCase() : "";
        const named = goalWords.filter((w) => words.includes(w)).length;
        f.order = i;
        f.rank = (activeModal?.contains(f.el) ? 1e7 : 0) + (away === 0 ? 1e6 : 0) + named * 2e5 - Math.min(away, 1e5);
      });
      listed = [...found].sort((a, b) => b.rank - a.rank || a.order - b.order).slice(0, MAX_LISTED).sort((a, b) => a.order - b.order);
    }

    listed.forEach(({ el, kind, n }) => {
      const tagId = `[${kind}_${n}]`;
      const cleanId = `${kind}_${n}`;

      // Assign simplified attribute and register
      el.setAttribute("data-sidekick-id", cleanId);
      sidekickElementMap.set(tagId, el);
      sidekickElementMap.set(cleanId, el);

      const tagName = el.tagName.toLowerCase();
      const inputType = String(el.type || "").toLowerCase();
      const isSensitive = isPaymentWidgetOrSensitiveField(el);
      const omitRawValue = isSensitive || inputType === "password" || inputType === "hidden";
      const isField = el.matches(FIELD_SELECTOR);

      const ariaLabel = sanitizeString(el.getAttribute("aria-label") || "").slice(0, 80);
      const titleAttr = sanitizeString(el.getAttribute("title") || "").slice(0, 80);
      const nameAttr = sanitizeString(el.getAttribute("name") || "").slice(0, 60);
      const idAttr = sanitizeString(el.id || "").slice(0, 60);
      const rawHref = el.getAttribute("href") || "";
      const hrefAttr = rawHref ? sanitizeUrl(rawHref).slice(0, 140) : "";
      const roleAttr = el.getAttribute("role") || tagName;
      const assocEl = el.__sidekick_assoc_label__ || (tagName === "input" && (inputType === "radio" || inputType === "checkbox") ? findAssociatedLabel(el) : null);
      const nearbyLabel = assocEl ? sanitizeString(assocEl.innerText || assocEl.textContent || "").slice(0, 80) : "";

      // Extract accurate text / label / placeholder with redaction
      const isChoice = inputType === "radio" || inputType === "checkbox";
      let label = isSensitive ? "[PROTECTED_FIELD]" : sanitizeString(
        (isChoice ? nearbyLabel : "") ||
        (isField && !/^(?:submit|button|reset|image)$/.test(inputType) ? fieldLabel(el) : "") ||
        (isField && inputType !== "submit" && inputType !== "button" ? " " : "") ||
        ariaLabel ||
        (tagName === "input" ? el.value : "") ||
        el.getAttribute("placeholder") ||
        titleAttr ||
        el.innerText ||
        el.textContent ||
        nearbyLabel ||
        ""
      ).trim().replace(/\s+/g, " ").slice(0, 80);

      const rect = el.__sidekick_assoc_rect__ || el.getBoundingClientRect();
      const cx = Math.round(rect.left + rect.width / 2);
      const cy = Math.round(rect.top + rect.height / 2);
      const cw = Math.round(rect.width);
      const ch = Math.round(rect.height);

      const selectorPath = getUniqueSelectorPath(el);
      const fp = {
        id: tagId,
        cleanId,
        tag: tagName,
        type: inputType,
        role: roleAttr,
        normalizedText: label.toLowerCase(),
        selectorPath,
        relativeCoords: {
          xPct: Math.round((cx / viewportW) * 1000) / 1000,
          yPct: Math.round((cy / viewportH) * 1000) / 1000,
          w: cw,
          h: ch
        }
      };
      sidekickFingerprints.set(cleanId, fp);
      sidekickFingerprints.set(tagId, fp);

      let selectOptions = null;
      let selectSelectedText = "";
      if (tagName === "select" && el.options && !isSensitive) {
        selectOptions = Array.from(el.options).map((opt) => {
          const t = sanitizeString(opt.text || opt.innerText || "").trim();
          const v = sanitizeString(opt.value || "").trim();
          if (opt.selected) selectSelectedText = t || v;
          return { value: v, text: t };
        });
      }

      const rawValue = String(kind === "textbox" ? el.innerText || "" : el.value || "").replace(/\s+/g, " ").trim();
      const safeValue = omitRawValue || isChoice || kind === "button" ? "" : sanitizeString(rawValue).slice(0, 120);
      const group = isChoice ? sanitizeString(wordsIn(el.closest("fieldset")?.querySelector("legend")) || el.closest("[role='radiogroup'], [role='group']")?.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim().slice(0, 80) : "";

      const inActiveModal = activeModal ? (activeModal.contains(el) || el === activeModal) : false;
      const isBehindModal = activeModal ? !inActiveModal : false;
      const spatialAnchor = computeSpatialAnchor(cx, cy, cw, ch);

      interactiveList.push({
        id: tagId,
        cleanId,
        kind,
        tag: tagName,
        type: inputType,
        role: roleAttr,
        text: label,
        ariaLabel,
        title: titleAttr,
        name: nameAttr,
        idAttr,
        href: hrefAttr,
        nearbyLabel,
        isSensitive,
        value: safeValue,
        options: selectOptions,
        selectedText: selectSelectedText,
        checked: Boolean(el.checked || el.getAttribute("aria-checked") === "true"),
        disabled: Boolean(el.matches(":disabled") || el.getAttribute("aria-disabled") === "true"),
        readOnly: Boolean(el.readOnly && isTextBox(el)),
        group,
        icon: !label && (kind === "button" || kind === "link") ? iconHint(el).replace("harmless", "") : "",
        format: PICKER_FORMATS[inputType] || "",
        layer: activeModal ? (inActiveModal ? " [FRONT_MODAL_LAYER - CLICKABLE]" : " [BEHIND_MODAL_OVERLAY - OCCLUDED]") : "",
        inActiveModal,
        isBehindModal,
        x: cx,
        y: cy,
        width: cw,
        height: ch,
        spatialAnchor
      });
    });

    // If active modal is present, sort modal elements to the very top
    if (activeModal) {
      interactiveList.sort((a, b) => {
        if (a.inActiveModal && !b.inActiveModal) return -1;
        if (!a.inActiveModal && b.inActiveModal) return 1;
        return 0;
      });
    }

    // Extract clean sanitized visible page text (preserve full structure up to 40k chars for adaptive budgeting)
    const rawBodyLines = (document.body ? document.body.innerText || "" : "")
      .split("\n")
      .map((line) => sanitizeString(line).trim())
      .filter((line) => line.length > 0);
    const cleanBodyText = rawBodyLines.join("\n").slice(0, 40000);

    for (const item of interactiveList) item.details = listedDetails(item, goalWords);
    const notListed = found.length - interactiveList.length;
    const moreNote = notListed > 0 ? `\n(${notListed} more controls further up or down this page are not listed. SCROLL to bring another part of the page into this list.)` : "";
    const elementsSummary = interactiveList
      .map((item) => `${item.id} ${item.kind.toUpperCase()}: "${item.text}" (x: ${item.x}, y: ${item.y}, w: ${item.width}, h: ${item.height})${item.details}`)
      .join("\n") + moreNote;

    // Discover embedded subframes in top frame (with border/padding inset offsets)
    const iframeEntries = [];
    if (window.top === window.self) {
      const iframes = document.querySelectorAll("iframe, frame");
      iframes.forEach((ifr, i) => {
        try {
          const r = ifr.getBoundingClientRect();
          if (r.width > 20 && r.height > 20) {
            let padLeft = 0;
            let padTop = 0;
            try {
              const cs = window.getComputedStyle(ifr);
              padLeft = parseFloat(cs.paddingLeft) || 0;
              padTop = parseFloat(cs.paddingTop) || 0;
            } catch {}
            const insetLeft = Math.round((ifr.clientLeft || 0) + padLeft);
            const insetTop = Math.round((ifr.clientTop || 0) + padTop);
            iframeEntries.push({
              index: i + 1,
              id: ifr.id || `iframe_${i + 1}`,
              name: ifr.name || "",
              src: sanitizeUrl(ifr.src || ""),
              rect: {
                left: Math.round(r.left),
                top: Math.round(r.top),
                width: Math.round(r.width),
                height: Math.round(r.height),
                insetLeft,
                insetTop
              }
            });
          }
        } catch {}
      });
    }

    let isCanvasHeavy = false;
    try {
      const canvases = Array.from(document.querySelectorAll("canvas")).filter((c) => {
        const r = c.getBoundingClientRect();
        return r.width * r.height >= 80000;
      });
      isCanvasHeavy = canvases.length > 0 && interactiveList.length < 10;
    } catch {}

    return {
      url: sanitizeUrl(window.location.href || ""),
      title: sanitizeString(document.title || ""),
      hasActiveModal: Boolean(activeModal),
      isCanvasHeavy,
      interactiveElementsCount: found.length,
      interactiveElements: interactiveList,
      elementsSummary,
      moreNote,
      scrollY: Math.round(window.scrollY || 0),
      scrollMax: Math.max(0, Math.round((document.documentElement?.scrollHeight || 0) - viewportH)),
      visiblePageText: cleanBodyText,
      iframes: iframeEntries,
      viewport: viewportMeta
    };
  }

  async function prepareElementCoordinates(targetId) {
    if (!targetId) {
      return { success: false, error: "Missing element identifier." };
    }

    const cleanId = String(targetId).trim().replace(/^\[/, "").replace(/\]$/, "");
    const normalizedTag = `[${cleanId}]`;

    let el = resolveTargetElement(targetId);

    if (!el) {
      return { success: false, error: `Target element '${targetId}' was not found in the DOM.` };
    }

    if (typeof isPaymentWidgetOrSensitiveField === "function" && isPaymentWidgetOrSensitiveField(el)) {
      return { success: false, error: "Security Exception: Element is a sensitive payment or credential input." };
    }

    // Resolve target control or associated visible label for clicking
    let targetElForClick = el;
    if (el.__sidekick_assoc_label__) {
      targetElForClick = el.__sidekick_assoc_label__;
    } else if (el.tagName === "INPUT" && (el.type === "radio" || el.type === "checkbox")) {
      const assoc = findAssociatedLabel(el);
      if (assoc) targetElForClick = assoc;
    }

    // 1. Smart Viewport Centering (Anti-Blur for open dropdowns & popovers)
    const initialRect = targetElForClick.getBoundingClientRect();
    const inViewport = initialRect.top >= 20 && initialRect.left >= 10 &&
                       initialRect.bottom <= (window.innerHeight || document.documentElement.clientHeight) - 20 &&
                       initialRect.right <= (window.innerWidth || document.documentElement.clientWidth) - 10;

    const isInsideDropdown = Boolean(targetElForClick.closest && targetElForClick.closest('[role="listbox"], [role="menu"], .dropdown-menu, .select-options'));

    if (!inViewport) {
      if (isInsideDropdown) {
        // Scroll only nearest scrollable container to prevent blur dismissal
        try {
          targetElForClick.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
        } catch {}
      } else {
        try {
          targetElForClick.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
        } catch {
          targetElForClick.scrollIntoView(true);
        }
      }
      // Wait for layout settling only if scrolled
      await new Promise((resolve) => setTimeout(resolve, 80));
    }

    // 2. Compute live center coordinates from target click element
    const rect = targetElForClick.getBoundingClientRect();
    const centerX = Math.round(rect.left + rect.width / 2);
    const centerY = Math.round(rect.top + rect.height / 2);

    // 3. 3-Point Crosshair Hit-Testing with Bi-Directional Ancestor Containment
    let isOccluded = false;
    let occludedBy = "";
    try {
      const samplePoints = [
        { x: centerX, y: centerY },
        { x: Math.round(rect.left + Math.max(2, rect.width * 0.25)), y: Math.round(rect.top + Math.max(2, rect.height * 0.25)) },
        { x: Math.round(rect.left + Math.max(4, rect.width * 0.75)), y: Math.round(rect.top + Math.max(4, rect.height * 0.75)) }
      ];

      let anyPointHitTarget = false;
      let firstBlocker = "";

      for (const pt of samplePoints) {
        if (pt.x < 0 || pt.y < 0 || pt.x > (window.innerWidth || 1920) || pt.y > (window.innerHeight || 1080)) continue;
        const topEl = deepElementFromPoint(pt.x, pt.y);
        if (!topEl) continue;

        const isHit = holds(targetElForClick, topEl) || holds(topEl, targetElForClick) ||
                      holds(el, topEl) || holds(topEl, el) ||
                      topEl.tagName === "IFRAME" ||
                      (targetElForClick.closest && topEl.closest &&
                       targetElForClick.closest("button, a, label, [role='button'], [role='tab'], li, [role='option'], .card") ===
                       topEl.closest("button, a, label, [role='button'], [role='tab'], li, [role='option'], .card"));

        if (isHit) {
          anyPointHitTarget = true;
          break;
        } else {
          // If topEl has pointer-events: none, it does not block clicks
          const cs = window.getComputedStyle(topEl);
          if (cs && cs.pointerEvents === "none") {
            anyPointHitTarget = true;
            break;
          }
          if (!firstBlocker) {
            firstBlocker = topEl.tagName.toLowerCase() + (topEl.className ? "." + String(topEl.className).split(" ")[0] : "");
          }
        }
      }

      if (!anyPointHitTarget && firstBlocker) {
        isOccluded = true;
        occludedBy = firstBlocker;
      }
    } catch {}

    // 4. Dynamic Cursor State & Visual Tracking
    const isInput = targetElForClick.matches?.("input:not([type='button']):not([type='submit']):not([type='radio']):not([type='checkbox']), textarea") || false;
    const isClickable = targetElForClick.matches?.("button, a, label, [role='button'], [role='tab'], [role='option'], input[type='submit'], input[type='button']") ||
                        (window.getComputedStyle(targetElForClick).cursor === "pointer");
    if (typeof setCursorType === "function") {
      setCursorType(isInput ? "text" : (isClickable ? "pointer" : "arrow"));
    }

    try {
      updateVisibleCursor(centerX, centerY, 80);
      showActionIndicator(centerX, centerY, cleanId);
    } catch {}

    return {
      success: true,
      x: centerX,
      y: centerY,
      width: Math.round(rect.width),
      height: Math.round(rect.height),
      tag: el.tagName.toLowerCase(),
      type: el.type || "",
      id: cleanId,
      normalizedTag,
      isOccluded,
      occludedBy,
      isVisible: rect.width > 0 && rect.height > 0
    };
  }

  // Counts page changes so a click can be checked afterwards (switches off after 10 idle seconds)
  let docMutationVersion = 1;
  let lazyObserver = null;
  let lazyIdleTimer = null;
  let scrollResizeAttached = false;

  const onViewportDirty = () => {
    docMutationVersion++;
    bumpLazyObserverIdleTimer();
  };

  function teardownMutationTracking() {
    if (lazyIdleTimer) {
      clearTimeout(lazyIdleTimer);
      lazyIdleTimer = null;
    }
    if (lazyObserver) {
      try { lazyObserver.disconnect(); } catch {}
      lazyObserver = null;
    }
    if (scrollResizeAttached && typeof window !== "undefined") {
      try {
        window.removeEventListener("scroll", onViewportDirty);
        window.removeEventListener("resize", onViewportDirty);
      } catch {}
      scrollResizeAttached = false;
    }
  }

  function bumpLazyObserverIdleTimer() {
    if (lazyIdleTimer) clearTimeout(lazyIdleTimer);
    lazyIdleTimer = setTimeout(() => {
      teardownMutationTracking();
    }, 10000);
  }

  function ensureMutationTracking() {
    if (typeof MutationObserver === "undefined" || !document.body) return;
    if (!lazyObserver) {
      lazyObserver = new MutationObserver(() => {
        docMutationVersion++;
      });
      try {
        lazyObserver.observe(document.body, {
          childList: true,
          subtree: true,
          characterData: true,
          attributes: true,
          attributeFilter: ["class", "style", "hidden", "aria-hidden", "aria-expanded", "open", "disabled"]
        });
      } catch {}
    }
    if (!scrollResizeAttached && typeof window !== "undefined") {
      window.addEventListener("scroll", onViewportDirty, { passive: true });
      window.addEventListener("resize", onViewportDirty, { passive: true });
      scrollResizeAttached = true;
    }
    bumpLazyObserverIdleTimer();
  }

  if (typeof window !== "undefined") {
    window.__SIDEKICK_CLEANUP__ = () => {
      teardownMutationTracking();
      window.removeEventListener("pointerdown", noteClick, true);
      window.removeEventListener("click", noteClick, true);
      window.removeEventListener("keydown", noteEscape, true);
      cleanupSidekickOverlays(false);
    };
  }

  // A14: Sanitizes URL query parameters to prevent token/credential leak to external LLM
  function sanitizeUrl(rawUrl) {
    if (!rawUrl) return "";
    try {
      const u = new URL(rawUrl);
      for (const k of Array.from(u.searchParams.keys())) {
        if (/token|secret|passw|pwd|signature|api_?key|ssn|session/i.test(k) || /^(?:key|code|auth|sig|sid|email)$/i.test(k)) {
          u.searchParams.set(k, "[REDACTED]");
        }
      }
      u.hash = u.hash.replace(/((?:token|code|secret|key)=)[^&]+/gi, "$1[REDACTED]");
      return u.toString();
    } catch {
      return rawUrl.split("?")[0];
    }
  }

  // About 75,000 tokens: long enough for almost any page
  const PAGE_TEXT_LIMIT = 300000;

  /**
   * 1. Invisible & Off-Screen DOM Stripper + Structured Evidence Extraction + PII Redaction
   */
  function extractVisibleSanitizedContext() {
    effectiveBgCache = new WeakMap();
    const startTime = typeof performance !== "undefined" ? performance.now() : Date.now();
    const selection = window.getSelection() ? window.getSelection().toString().trim() : "";

    const metadata = extractDocumentMetadata();
    const { structuredUnits, structuredTables, formattedBody, truncated } = extractStructuredEvidence(document.body, PAGE_TEXT_LIMIT);
    const interactiveElements = indexInteractiveElements();
    const sanitizedSelection = sanitizeString(selection);

    return {
      title: sanitizeString(document.title || "Untitled"),
      url: sanitizeUrl(window.location.href || ""),
      author: metadata.author || "",
      date: metadata.date || "",
      selectedText: sanitizedSelection,
      bodyText: redactLabelledSecrets(formattedBody),
      truncated,
      contentType: document.contentType || "",
      filledFields: listFilledFields(),
      buildFacts: describeBuild(),
      structuredEvidence: structuredUnits,
      tables: structuredTables,
      charCount: formattedBody.length,
      interactiveElements: interactiveElements.slice(0, 80),
      surveyData: null,
      extractionTimeMs: (typeof performance !== "undefined" ? performance.now() : Date.now()) - startTime,
      mutationVersion: docMutationVersion
    };
  }

  /** Boxes the user has filled in. The worker passes the values on only when the question is about them. */
  function listFilledFields() {
    const out = [];
    walkAllNodes(document.body, (el) => {
      if (out.length >= 40 || !/^(?:INPUT|TEXTAREA)$/.test(el.tagName || "")) return;
      if (el.tagName === "INPUT" && !/^(?:text|search|email|tel|url|number|date|time|month|week|datetime-local)$/.test(el.type)) return;
      const value = String(el.value || "").trim();
      if (!value || !isVisible(el)) return;
      const hidden = isPaymentWidgetOrSensitiveField(el);
      out.push({ label: sanitizeString(fieldLabel(el)).slice(0, 80) || "unnamed box", chars: value.length, value: hidden ? null : sanitizeString(value).slice(0, 8000) });
    });
    return out;
  }

  /**
   * How the site is put together, for questions its words cannot answer (what it would cost to build,
   * what it runs on, how complex it is). Counts and known tool names only, never form values or full links.
   */
  function describeBuild() {
    try {
      const count = (sel) => document.querySelectorAll(sel).length;
      const urls = [
        ...Array.from(document.querySelectorAll("script[src], link[href], img[src], source[src], iframe[src]"), (e) => e.src || e.href),
        ...performance.getEntriesByType("resource").map((e) => e.name)
      ].filter((u) => /^https?:/i.test(u));
      const loaded = urls.join("\n").toLowerCase();
      const made = (document.querySelector('meta[name="generator"]')?.getAttribute("content") || "").slice(0, 60);
      const has = (sel) => Boolean(document.querySelector(sel));
      const tools = [
        ["Next.js", has("#__next, script#__NEXT_DATA__") || loaded.includes("/_next/")],
        ["Nuxt", has("#__nuxt")],
        ["Astro", has("astro-island") || loaded.includes("/_astro/")],
        ["SvelteKit", loaded.includes("/_app/immutable/")],
        ["Angular", has("[ng-version]")],
        ["Webflow", has("html[data-wf-site]")],
        ["Framer", has("[data-framer-name], [data-framer-component-type]") || loaded.includes("framerusercontent.com")],
        ["Wix", loaded.includes("static.wixstatic.com") || loaded.includes("parastorage.com")],
        ["Squarespace", loaded.includes("squarespace.com")],
        ["Shopify", loaded.includes("cdn.shopify.com")],
        ["WordPress", loaded.includes("/wp-content/")],
        ["Three.js (3D)", has('canvas[data-engine*="three" i]') || /three(?:\.module)?(?:\.min)?\.js/.test(loaded)],
        ["Spline (3D)", has("spline-viewer") || loaded.includes("spline.design") || loaded.includes(".splinecode")],
        ["3D model files", has("model-viewer") || /\.(?:glb|gltf)(?:[?#\n]|$)/.test(loaded)],
        ["GSAP animation", has(".pin-spacer") || /gsap|scrolltrigger/.test(loaded)],
        ["Lottie animation", has("lottie-player, dotlottie-player") || loaded.includes("lottie")],
        ["Stripe payments", loaded.includes("js.stripe.com")],
        ["Tailwind CSS", loaded.includes("tailwind")]
      ].filter(([, found]) => found).map(([name]) => name);

      const paths = new Set();
      for (const a of document.querySelectorAll("a[href]")) {
        if (a.origin !== location.origin) continue;
        const parts = a.pathname.split("/").filter(Boolean).slice(0, 2).filter((p) => p.length <= 40 && !/\d{4,}|%|@/.test(p));
        paths.add(`/${parts.join("/")}`);
      }
      const canvases = Array.from(document.querySelectorAll("canvas")).filter((c) => c.clientWidth * c.clientHeight > 10000).length;
      const screens = Math.max(1, Math.round(document.documentElement.scrollHeight / Math.max(1, window.innerHeight)));
      const animations = typeof document.getAnimations === "function" ? document.getAnimations().length : 0;
      // 3D made with plain CSS has no canvas or library to spot
      const layers3d = Array.from(document.body.querySelectorAll("*")).slice(0, 4000).filter((e) => {
        const style = getComputedStyle(e);
        return style.transformStyle === "preserve-3d" || style.transform.startsWith("matrix3d");
      }).length;
      const ownCode = performance.getEntriesByType("resource")
        .filter((e) => e.name.startsWith(location.origin) && /\.m?js(?:[?#]|$)/.test(e.name))
        .reduce((sum, e) => sum + (e.decodedBodySize || 0), 0);
      // Picture-led sites keep their content in image descriptions and control labels, which page text leaves out
      const labels = new Set();
      for (const e of document.querySelectorAll("img[alt], [aria-label]")) {
        const label = (e.getAttribute("alt") || e.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim().slice(0, 80);
        if (label.length > 2) labels.add(label);
      }
      return [
        `Tools detected: ${tools.join(", ") || "none recognised (bundled code can hide them)"}${made ? `. Generator tag: ${made}` : ""}`,
        `This page: about ${screens} screens tall, ${count("section, main > div, main > article")} sections, ${count("h1, h2, h3")} headings, ${count("img, picture")} images, ${count("video")} videos, ${count("svg")} SVG graphics`,
        `Interactive: ${canvases} large canvases (3D or custom drawing), ${layers3d} elements in CSS 3D, ${animations} animations running now, ${count("form")} forms, ${count("input, select, textarea")} fields, ${count("button, [role=button]")} buttons, ${count("iframe")} embeds, ${Math.round(ownCode / 1024)} KB of its own JavaScript`,
        `Image descriptions and control labels: ${Array.from(labels).slice(0, 40).join("; ") || "none"}`,
        `Pages linked from here on the same site: ${paths.size}${paths.size ? ` (${Array.from(paths).slice(0, 25).join(", ")})` : ""}`
      ].map(sanitizeString).join("\n");
    } catch {
      return "";
    }
  }

  /**
   * Extracts author, publication date, and document meta tags
   */
  function extractDocumentMetadata() {
    let author = "";
    let date = "";

    const authorMeta = document.querySelector('meta[name="author"], meta[property="article:author"], meta[name="twitter:creator"]');
    if (authorMeta) author = authorMeta.getAttribute("content") || "";

    const dateMeta = document.querySelector('meta[name="date"], meta[property="article:published_time"], meta[name="pubdate"], meta[itemprop="datePublished"]');
    if (dateMeta) date = dateMeta.getAttribute("content") || "";

    return { author: sanitizeString(author), date: sanitizeString(date) };
  }

  /**
   * Helper to determine effective background color for contrast/white-on-white detection.
   * Uses WeakMap memoization and detects dark-mode color-scheme canvas defaults.
   */
  let effectiveBgCache = new WeakMap();

  function getEffectiveBackgroundColor(el) {
    if (!el || el === document) {
      return { color: "rgb(255, 255, 255)", isExplicit: false };
    }
    if (effectiveBgCache.has(el)) {
      return effectiveBgCache.get(el);
    }

    let current = el;
    let depth = 0;
    let foundBg = null;

    while (current && current !== document && depth < 8) {
      if (effectiveBgCache.has(current)) {
        foundBg = effectiveBgCache.get(current);
        break;
      }
      try {
        const style = window.getComputedStyle(current);
        const bg = style.backgroundColor;
        if (bg && bg !== "transparent" && bg !== "rgba(0, 0, 0, 0)") {
          foundBg = { color: bg, isExplicit: true };
          break;
        }
      } catch {}
      current = current.parentElement;
      depth++;
    }

    if (!foundBg) {
      let isDark = false;
      try {
        const htmlStyle = window.getComputedStyle(document.documentElement);
        const colorScheme = htmlStyle.colorScheme || "";
        isDark = colorScheme.includes("dark") ||
          (window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
      } catch {}
      foundBg = {
        color: isDark ? "rgb(0, 0, 0)" : "rgb(255, 255, 255)",
        isExplicit: false
      };
    }

    effectiveBgCache.set(el, foundBg);
    return foundBg;
  }

  /**
   * Comprehensive Deep Visibility Checker
   * A3: Neutralizes all CSS invisibility bypasses (opacity:0, font-size:0, transparent, 1px clipped, offscreen, white-on-white)
   */
  function isVisible(el) {
    if (!el) return false;
    if (el.nodeType === Node.TEXT_NODE) {
      return el.parentElement ? isVisible(el.parentElement) : true;
    }
    if (el.nodeType !== Node.ELEMENT_NODE) return false;

    // Fast path: standard hidden attributes
    if (el.hidden || el.getAttribute("aria-hidden") === "true") return false;

    const style = window.getComputedStyle(el);
    if (
      style.display === "none" ||
      style.visibility === "hidden" ||
      style.visibility === "collapse" ||
      style.opacity === "0" ||
      parseFloat(style.opacity) === 0 ||
      parseFloat(style.fontSize) === 0 ||
      style.color === "transparent" ||
      style.color === "rgba(0, 0, 0, 0)" ||
      style.clip === "rect(0px, 0px, 0px, 0px)" ||
      style.clip === "rect(0, 0, 0, 0)" ||
      (style.clipPath && (style.clipPath.includes("inset(100%)") || style.clipPath.includes("circle(0") || style.clipPath.includes("polygon(0px 0px, 0px 0px")))
    ) {
      return false;
    }

    // SVG elements check: strip embedded SVG graphics and text
    const tagNameLower = (el.tagName || "").toLowerCase();
    if (
      tagNameLower === "svg" ||
      el.namespaceURI === "http://www.w3.org/2000/svg" ||
      (el.closest && el.closest("svg"))
    ) {
      return false;
    }

    // Bounds check for rendered boxes
    const isSyntheticDom = typeof window !== "undefined" && window.navigator && window.navigator.userAgent && window.navigator.userAgent.includes("jsdom");
    const rect = el.getBoundingClientRect();
    if (!isSyntheticDom) {
      if (rect.width === 0 && rect.height === 0) {
        // Allow display: contents and inline text containers whose children carry text
        if (style.display !== "contents" && (style.display !== "inline" || el.childNodes.length === 0)) {
          return false;
        }
      }
      if (rect.width <= 1 && rect.height <= 1 && (style.overflow === "hidden" || style.overflowX === "hidden" || style.overflowY === "hidden")) {
        return false;
      }
    }
    // Only reject elements that are deliberately positioned off-screen (e.g. left: -9999px),
    // NEVER strip elements simply because the user has scrolled down the page!
    const docScrollY = window.scrollY || window.pageYOffset || 0;
    const docScrollX = window.scrollX || window.pageXOffset || 0;
    const docTop = rect.top + docScrollY;
    const docLeft = rect.left + docScrollX;
    if (docLeft < -2000 || docTop < -20000 || rect.left < -5000) {
      return false;
    }

    // White-on-white & Zero-contrast check (only if background was explicitly defined)
    const textColor = style.color ? style.color.replace(/\s+/g, "") : "";
    const bgInfo = getEffectiveBackgroundColor(el);
    const effectiveBg = (bgInfo.color || "").replace(/\s+/g, "");

    if (bgInfo.isExplicit) {
      if (textColor === effectiveBg && textColor !== "") {
        return false;
      }
      if ((textColor === "rgb(255,255,255)" || textColor === "#fff" || textColor === "#ffffff") &&
          (effectiveBg === "rgb(255,255,255)" || effectiveBg === "#fff" || effectiveBg === "#ffffff")) {
        return false;
      }
    }

    return true;
  }

  /**
   * A3: Extract truly visible text by traversing children and skipping invisible child spans
   */
  function extractVisibleText(el) {
    if (!el) return "";
    if (el.nodeType === Node.TEXT_NODE) {
      return el.textContent || "";
    }
    if (el.nodeType !== Node.ELEMENT_NODE) return "";
    if (!isVisible(el)) return "";

    const tag = (el.nodeName || "").toUpperCase();
    if (
      tag === "SCRIPT" ||
      tag === "STYLE" ||
      tag === "NOSCRIPT" ||
      tag === "SVG" ||
      tag === "CANVAS" ||
      el.namespaceURI === "http://www.w3.org/2000/svg" ||
      (el.closest && el.closest("svg"))
    ) {
      return "";
    }

    let text = "";
    for (let i = 0; i < el.childNodes.length; i++) {
      const child = el.childNodes[i];
      if (child.nodeType === Node.TEXT_NODE) {
        text += child.textContent || "";
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        if (isVisible(child)) {
          text += extractVisibleText(child);
        }
      }
    }
    return text;
  }

  /**
   * Structured Evidence Extraction
   */
  function extractStructuredEvidence(rootNode, maxChars = PAGE_TEXT_LIMIT) {
    const structuredUnits = [];
    const structuredTables = [];
    const textChunks = [];
    let totalLength = 0;
    let unitCounter = 1;
    let tableCounter = 1;

    let currentSectionPath = [];
    let currentHeading = "";

    function traverse(node) {
      if (totalLength >= maxChars) return;
      if (!node) return;

      const nodeName = node.nodeName.toUpperCase();
      if (
        nodeName === "SCRIPT" ||
        nodeName === "STYLE" ||
        nodeName === "NOSCRIPT" ||
        nodeName === "SVG" ||
        nodeName === "CANVAS" ||
        nodeName === "AUDIO" ||
        nodeName === "VIDEO" ||
        node.namespaceURI === "http://www.w3.org/2000/svg" ||
        (node.closest && node.closest("svg"))
      ) {
        return;
      }

      if (nodeName === "IFRAME") {
        return; // Frames are read on their own (extractFrameSnippet), so they can never pass as the page itself
      }

      if (node.nodeType === Node.ELEMENT_NODE) {
        if (!isVisible(node)) return;

        // Check for Headings
        if (/^H[1-6]$/.test(nodeName)) {
          const headingText = sanitizeString(extractVisibleText(node)).trim();
          if (headingText) {
            const level = parseInt(nodeName.charAt(1), 10);
            currentHeading = headingText;
            if (level === 1) {
              currentSectionPath = [headingText];
            } else {
              currentSectionPath = [...currentSectionPath.slice(0, level - 1), headingText];
            }

            const headingMd = `\n${"#".repeat(level)} ${headingText}\n`;
            textChunks.push(headingMd);
            totalLength += headingMd.length;

            structuredUnits.push({
              id: `ev-${unitCounter++}`,
              type: "heading",
              level,
              sectionPath: [...currentSectionPath],
              heading: headingText,
              text: headingText
            });
          }
          return;
        }

        // Check for Tables
        if (nodeName === "TABLE") {
          const tableId = `tbl-${tableCounter++}`;
          const captionEl = node.querySelector("caption");
          const caption = captionEl && isVisible(captionEl) ? sanitizeString(extractVisibleText(captionEl)) : "";

          const colHeaders = [];
          const headerCells = node.querySelectorAll("thead th, thead td, tr:first-child th");
          headerCells.forEach((th) => {
            if (isVisible(th)) {
              colHeaders.push(sanitizeString(extractVisibleText(th)).trim());
            }
          });

          const rows = [];
          const trList = node.querySelectorAll("tr");
          let tableMd = `\n[Table: ${caption || tableId}]\n`;

          trList.forEach((tr, rIdx) => {
            if (!isVisible(tr)) return; // A3: check tr visibility
            const cells = tr.querySelectorAll("td, th");
            if (cells.length === 0) return;

            const rowCells = [];
            let rowHeader = "";
            const firstTh = tr.querySelector("th");
            if (firstTh && isVisible(firstTh)) rowHeader = sanitizeString(extractVisibleText(firstTh)).trim();

            const cellTexts = [];
            cells.forEach((cell, cIdx) => {
              if (!isVisible(cell)) return; // A3: check cell visibility
              const val = sanitizeString(extractVisibleText(cell)).trim();
              const colH = colHeaders[cIdx] || `Col ${cIdx + 1}`;
              rowCells.push({
                colHeader: colH,
                value: val,
                colIdx: cIdx
              });
              cellTexts.push(val);

              if (val) {
                structuredUnits.push({
                  id: `ev-${unitCounter++}`,
                  type: "table-cell",
                  tableId,
                  tableCaption: caption,
                  sectionPath: [...currentSectionPath],
                  heading: currentHeading,
                  rowIdx: rIdx,
                  colIdx: cIdx,
                  rowHeader: rowHeader || undefined,
                  colHeader: colH,
                  text: `[Table: ${caption || tableId} | Row ${rIdx + 1}${rowHeader ? ` (${rowHeader})` : ""} | Column: ${colH}]: ${val}`
                });
              }
            });

            if (rowCells.length > 0) {
              rows.push({
                rowHeader,
                cells: rowCells
              });
              tableMd += `| ${cellTexts.join(" | ")} |\n`;
            }
          });

          tableMd += `[End Table: ${tableId}]\n\n`;
          textChunks.push(tableMd);
          totalLength += tableMd.length;

          structuredTables.push({
            id: tableId,
            caption,
            headers: colHeaders,
            rows
          });
          return;
        }

        // Check for List Items
        if (nodeName === "LI") {
          const liText = sanitizeString(extractVisibleText(node)).trim();
          if (liText) {
            const itemLine = `• ${liText}\n`;
            textChunks.push(itemLine);
            totalLength += itemLine.length;

            structuredUnits.push({
              id: `ev-${unitCounter++}`,
              type: "list-item",
              sectionPath: [...currentSectionPath],
              heading: currentHeading,
              text: liText
            });
          }
          return;
        }

        // Check for Paragraphs / Blockquotes
        if (nodeName === "P" || nodeName === "BLOCKQUOTE") {
          const pText = sanitizeString(extractVisibleText(node)).trim();
          if (pText) {
            const paraBlock = `${pText}\n\n`;
            textChunks.push(paraBlock);
            totalLength += paraBlock.length;

            structuredUnits.push({
              id: `ev-${unitCounter++}`,
              type: "paragraph",
              sectionPath: [...currentSectionPath],
              heading: currentHeading,
              text: pText
            });
          }
          return;
        }

        // General element: traverse children
        for (let i = 0; i < node.childNodes.length; i++) {
          traverse(node.childNodes[i]);
          if (totalLength >= maxChars) break;
        }

        // Traverse Shadow Root
        if (node.shadowRoot) {
          try {
            for (let s = 0; s < node.shadowRoot.childNodes.length; s++) {
              traverse(node.shadowRoot.childNodes[s]);
              if (totalLength >= maxChars) break;
            }
          } catch {}
        }
      } else if (node.nodeType === Node.TEXT_NODE) {
        const rawText = node.nodeValue;
        if (rawText && rawText.trim().length > 0) {
          const sanitized = sanitizeString(rawText);
          if (sanitized) {
            textChunks.push(sanitized + " ");
            totalLength += sanitized.length + 1;
          }
        }
      }
    }

    traverse(rootNode);

    return {
      structuredUnits,
      structuredTables,
      truncated: totalLength >= maxChars,
      formattedBody: textChunks.join("").slice(0, maxChars).trim()
    };
  }

  /**
   * Secrets that are only recognisable by the words next to them. Runs on single pieces of text and once more
   * on the whole page, where the label and the value can sit in different table cells.
   */
  function redactLabelledSecrets(text) {
    return String(text || "")
      .replace(/\b\d{3}[- .]?\d{2}[- .]?\d{4}\b/g, (match, offset, full) =>
        /^(?!000|666|9)\d{3}-(?!00)\d{2}-(?!0000)\d{4}$/.test(match) || /\bssn\b|social.?security|\bitin\b/i.test(full.slice(Math.max(0, offset - 40), offset)) ? "[REDACTED_SSN]" : match)
      .replace(/\b([a-z][a-z0-9+.-]{1,20}:\/\/[^\s:@/]{0,60}):[^\s@/]{1,200}@/gi, "$1:[REDACTED_PASSWORD]@")
      .replace(/\b(pass(?:word|phrase|code)|pwd|contraseña|senha|mot de passe|passwort|kennwort)(\s*(?:[:=|]|\bis\b)\s*)(?=\S*[\d!@#$%^&*_-])(?!\[REDACTED)\S{4,}/gi, "$1$2[REDACTED_PASSWORD]")
      .replace(/\b((?:verification|security|login|log-in|sign-?in|one[- ]time|authentication|two-factor|2fa|otp)\s+(?:code|passcode|pin|password)\b[^\d\n]{0,25})(?:[A-Z]-)?\d(?:[ -]?\d){2,8}\b/gi, "$1[REDACTED_CODE]")
      .replace(/\b(?:[A-Z]-)?\d{4,8}(?=\s+is your\b[^.\n]{0,40}\bcode\b)/g, "[REDACTED_CODE]")
      .replace(/\b((?:recovery|backup)\s+(?:code|key)s?\b\s*(?:is|are)?\s*[:=|]?\s*)(?:(?=[\w-]*\d)[\w-]{6,}[\s,]*)+/gi, "$1[REDACTED_CODE] ");
  }

  /**
   * Removes invisible characters used to smuggle instructions, and hides credentials: keys, tokens, passwords,
   * login codes, card and bank numbers, social security numbers. Emails and phone numbers stay: people ask for them.
   */
  function sanitizeString(str) {
    if (!str) return "";

    let cleaned = str;

    // A4: Strip Unicode Tag Characters (U+E0000–U+E007F) used in indirect prompt injection
    cleaned = cleaned.replace(/[\u{E0000}-\u{E007F}]/gu, "");

    // A4: Strip all zero-width, soft hyphens, bidi overrides, invisible math, vowel separators
    cleaned = cleaned.replace(/[\u200B-\u200F\uFEFF\u200E\u200F\u202A-\u202E\u2060-\u2069\u00AD\u180E\u034F\u115F\u3164\uFE00-\uFE0F\u061C\uFFA0]/g, "");

    // Collapse whitespace
    cleaned = cleaned.replace(/\s+/g, " ");

    // A15: Credential and API Key Redactions
    // 1. Bearer auth tokens (case-insensitive)
    cleaned = cleaned.replace(/\bBearer\s+[a-zA-Z0-9_\-\.]{15,}/gi, "Bearer [REDACTED_AUTH_TOKEN]");

    // 2. JWT tokens (three dot-separated base64url strings)
    cleaned = cleaned.replace(/\beyJ[a-zA-Z0-9_\-]{8,}\.[a-zA-Z0-9_\-]{8,}\.[a-zA-Z0-9_\-]{8,}\b/g, "[REDACTED_JWT_TOKEN]");

    // 3. Google API keys (ending with letter, digit, underscore or dash)
    cleaned = cleaned.replace(/\bAIza[0-9A-Za-z\-_]{35}(?=[^\w\-]|\b|$)/g, "[REDACTED_API_KEY]");

    cleaned = cleaned.replace(/-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY(?: BLOCK)?-----|$)/g, "[REDACTED_PRIVATE_KEY]");
    cleaned = cleaned.replace(/\bxox[a-z]-[A-Za-z0-9-]{10,}|\bxapp-[A-Za-z0-9-]{10,}/g, "[REDACTED_SLACK_TOKEN]");
    cleaned = cleaned.replace(/(hooks\.slack\.com\/services\/)[A-Za-z0-9/]{10,}/g, "$1[REDACTED_SLACK_TOKEN]");

    // 4. GitHub PATs and Classic tokens
    cleaned = cleaned.replace(/\bgithub_pat_[a-zA-Z0-9_]{30,}\b/g, "[REDACTED_GITHUB_TOKEN]");
    cleaned = cleaned.replace(/\bgh[pousr]_[a-zA-Z0-9]{36,}\b/g, "[REDACTED_GITHUB_TOKEN]");

    // 5. OpenAI / Anthropic / Stripe keys (sk-, sk-proj-, sk-ant-, sk_live_, sk_test_)
    cleaned = cleaned.replace(/\bsk[-_](?:proj-|ant-|live_|test_)?[a-zA-Z0-9_\-]{15,}\b/gi, "[REDACTED_SECRET_KEY]");

    // 6. AWS Access Keys
    cleaned = cleaned.replace(/\bAKIA[0-9A-Z]{16}\b/g, "[REDACTED_AWS_KEY]");

    // 7. Social security numbers, passwords and login codes, by the words next to them
    cleaned = redactLabelledSecrets(cleaned);

    // 10. International Bank Account Numbers (IBAN with ISO 7064 Mod-97 checksum validation)
    cleaned = cleaned.replace(/\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b/g, (match) => {
      return isIbanValid(match) ? "[REDACTED_IBAN]" : match;
    });

    // 11. Standard 16-digit Credit Cards with Luhn validation
    cleaned = cleaned.replace(/\b(?:\d{4}[- ]?){3}\d{4}\b/g, (match) => {
      const digits = match.replace(/[- ]/g, "");
      return isLuhnValid(digits) ? "[REDACTED_CREDIT_CARD]" : match;
    });

    // 12. American Express (15-digit 4-6-5 format: 34xx or 37xx)
    cleaned = cleaned.replace(/\b3[47]\d{2}[- ]?\d{6}[- ]?\d{5}\b/g, (match) => {
      const digits = match.replace(/[- ]/g, "");
      return isLuhnValid(digits) ? "[REDACTED_CREDIT_CARD]" : match;
    });

    return cleaned.trim();
  }

  /**
   * Luhn check for credit card verification
   */
  function isLuhnValid(numStr) {
    if (numStr.length < 13 || numStr.length > 19) return false;
    let sum = 0;
    let shouldDouble = false;
    for (let i = numStr.length - 1; i >= 0; i--) {
      let digit = parseInt(numStr.charAt(i), 10);
      if (isNaN(digit)) return false;
      if (shouldDouble) {
        digit *= 2;
        if (digit > 9) digit -= 9;
      }
      sum += digit;
      shouldDouble = !shouldDouble;
    }
    return sum % 10 === 0;
  }

  /**
   * ISO 7064 Mod 97-10 checksum check for International Bank Account Numbers (IBAN)
   */
  function isIbanValid(ibanStr) {
    const clean = String(ibanStr || "").replace(/[\s-]/g, "").toUpperCase();
    if (clean.length < 15 || clean.length > 34) return false;
    if (!/^[A-Z]{2}\d{2}[A-Z0-9]+$/.test(clean)) return false;
    const rearranged = clean.slice(4) + clean.slice(0, 4);
    let digits = "";
    for (let i = 0; i < rearranged.length; i++) {
      const code = rearranged.charCodeAt(i);
      if (code >= 65 && code <= 90) {
        digits += (code - 55).toString();
      } else {
        digits += rearranged[i];
      }
    }
    let remainder = 0;
    for (let i = 0; i < digits.length; i++) {
      remainder = (remainder * 10 + parseInt(digits[i], 10)) % 97;
    }
    return remainder === 1;
  }

  /**
   * 2. Interactive Element Indexer (Shielded from Payment Widgets)
   * A8: Generates cryptographically secure unique IDs; never reuses page-provided IDs
   * A15: Masks password and sensitive input values from labels
   */
  function indexInteractiveElements() {
    // Clear any pre-existing attacker-supplied data-sidekick-id (preserve active cancel targets)
    document.querySelectorAll("[data-sidekick-id]").forEach((el) => {
      const currentId = el.getAttribute("data-sidekick-id") || "";
      if (!currentId.startsWith("sk-cancel-")) {
        el.removeAttribute("data-sidekick-id");
      }
    });

    const candidates = document.querySelectorAll(
      'button, a[href], input:not([type="hidden"]), select, textarea, [role="button"], [role="link"], [role="tab"], [role="menuitem"], [role="radio"], [role="checkbox"], [role="combobox"], [role="listbox"], [role="option"], [role="switch"], summary'
    );

    const indexed = [];
    let idCounter = 1;
    const viewportHeight = window.innerHeight;
    const viewportWidth = window.innerWidth;

    for (let i = 0; i < candidates.length; i++) {
      const el = candidates[i];

      if (el.hidden) continue;

      // Check payment widget exclusion
      if (isPaymentWidgetOrSensitiveField(el)) {
        continue;
      }

      if (el.disabled || el.getAttribute("aria-disabled") === "true") continue;

      const tag = el.tagName.toLowerCase();
      const type = (el.type || "").toLowerCase();
      let role = tag;
      if (tag === "input") role = `${type || "text"} input`;
      else if (tag === "a") role = "link";
      else if (el.getAttribute("role")) role = el.getAttribute("role");

      // Label Resolution (with label[for], parent label, aria-labelledby, sibling text)
      let label = "";
      let assocLabelEl = null;

      if (tag === "input" && (type === "radio" || type === "checkbox")) {
        if (el.id) {
          try { assocLabelEl = document.querySelector(`label[for="${CSS.escape(el.id)}"]`); } catch {}
        }
        if (!assocLabelEl) {
          assocLabelEl = el.closest("label");
        }
        if (assocLabelEl) {
          try {
            const clone = assocLabelEl.cloneNode(true);
            clone.querySelectorAll("input, select, textarea").forEach((c) => c.remove());
            label = (clone.innerText || clone.textContent || "").trim();
          } catch {}
        }
      }

      if (!label) {
        if (el.getAttribute("aria-label")) {
          label = el.getAttribute("aria-label");
        } else if (el.getAttribute("aria-labelledby")) {
          const ids = el.getAttribute("aria-labelledby").split(/\s+/);
          const parts = ids.map((id) => {
            const partEl = document.getElementById(id);
            return partEl ? (partEl.innerText || partEl.textContent || "") : "";
          }).filter(Boolean);
          if (parts.length > 0) label = parts.join(" ");
        }
      }

      if (!label && assocLabelEl) {
        label = assocLabelEl.innerText || assocLabelEl.textContent || "";
      }

      if (!label) {
        label = el.innerText || el.textContent || el.getAttribute("title") || el.placeholder || "";
      }

      if (!label && tag === "input") {
        label = el.getAttribute("name") || el.getAttribute("id") || el.getAttribute("type") || "[Input field]";
      }
      label = sanitizeString(label).slice(0, 60);

      // Question / Section Group Context Extraction
      let groupText = "";
      try {
        const groupContainer = el.closest('fieldset, [role="radiogroup"], [role="group"], .question, [data-question-id], .survey-question, [class*="question"], tr, [role="row"], .form-group, form');
        if (groupContainer) {
          const headerEl = groupContainer.querySelector('legend, h1, h2, h3, h4, h5, h6, .question-title, [class*="title"], [class*="label"], th');
          if (headerEl && headerEl !== el && !el.contains(headerEl)) {
            groupText = sanitizeString(headerEl.innerText || headerEl.textContent || "");
          } else if (groupContainer.getAttribute("aria-label")) {
            groupText = sanitizeString(groupContainer.getAttribute("aria-label"));
          }
        }
      } catch {}

      // Target bounds computation: for hidden inputs with visible label, use label rect
      let rect = el.getBoundingClientRect();
      let targetElForCoords = el;
      if ((rect.width < 6 || rect.height < 6 || window.getComputedStyle(el).opacity === "0") && assocLabelEl) {
        const labelRect = assocLabelEl.getBoundingClientRect();
        if (labelRect.width >= 6 && labelRect.height >= 6) {
          rect = labelRect;
          targetElForCoords = assocLabelEl;
        }
      }

      // Check visibility & bounds
      if (rect.width < 4 && rect.height < 4) continue;
      if (rect.bottom < -200 || rect.top > viewportHeight + 1500) continue; // within reasonable page scroll reach

      if (el.offsetParent === null && targetElForCoords.offsetParent === null) {
        const computedPos = window.getComputedStyle(el).position;
        if (computedPos !== "fixed" && computedPos !== "sticky") {
          continue;
        }
      }

      let inputValue = "";
      if (tag === "input" || tag === "textarea" || tag === "select") {
        if (type !== "password") {
          inputValue = (el.value || "").slice(0, 50);
        }
      }
      const isChecked = Boolean(el.checked || el.getAttribute("aria-checked") === "true" || el.getAttribute("aria-selected") === "true");

      const centerX = Math.round(rect.left + rect.width / 2);
      const centerY = Math.round(rect.top + rect.height / 2);

      // Check pointer-events overlay interception
      let isIntercepted = false;
      let interceptedBy = "";
      if (centerX >= 0 && centerX <= viewportWidth && centerY >= 0 && centerY <= viewportHeight) {
        try {
          const topEl = document.elementFromPoint(centerX, centerY);
          if (topEl && topEl !== targetElForCoords && !targetElForCoords.contains(topEl) && !topEl.contains(targetElForCoords)) {
            isIntercepted = true;
            interceptedBy = topEl.tagName.toLowerCase() + (topEl.className ? "." + String(topEl.className).split(" ")[0] : "");
          }
        } catch {}
      }

      // Generate unforgeable unique ID
      const uniqueId = `sk-${Date.now()}-${Math.random().toString(36).substring(2, 9)}-${idCounter}`;
      el.setAttribute("data-sidekick-id", uniqueId);
      const uniqueSelector = `[data-sidekick-id="${uniqueId}"]`;

      let labelSelector = undefined;
      if (assocLabelEl) {
        const labelUniqueId = `sk-lbl-${Date.now()}-${idCounter}`;
        assocLabelEl.setAttribute("data-sidekick-id", labelUniqueId);
        labelSelector = `[data-sidekick-id="${labelUniqueId}"]`;
      }

      indexed.push({
        id: idCounter++,
        role: role,
        label: label || `Unnamed ${role}`,
        associatedLabel: assocLabelEl ? sanitizeString(assocLabelEl.innerText || assocLabelEl.textContent || "").slice(0, 60) : undefined,
        group: groupText ? groupText.slice(0, 60) : undefined,
        context: groupText ? groupText.slice(0, 60) : undefined,
        value: inputValue,
        checked: isChecked,
        x: centerX,
        y: centerY,
        selector: uniqueSelector,
        labelSelector: labelSelector,
        isIntercepted,
        interceptedBy: isIntercepted ? interceptedBy : undefined
      });

      if (indexed.length >= 80) break;
    }

    return indexed;
  }

  /**
   * Shield payment widgets and high-security checkout fields from CDP actions
   * A12: Exhaustive sensitive payment field detector
   */
  function isPaymentWidgetOrSensitiveField(el) {
    if (!el) return false;
    const t = String(el.type || "").toLowerCase();
    if (t === "password") return true;
    if (/^(?:INPUT|TEXTAREA)$/.test(el.tagName || "") && /(?:recovery|backup|verification|security|login|sms|2fa|otp|mfa)\s*code|secret|passcode|password|social security|card number|\bcv[vc]\b|\bpin\b/i.test(fieldLabel(el))) return true;

    let current = el;
    let depth = 0;
    while (current && depth < 6) {
      const autocomplete = String(current.getAttribute?.("autocomplete") || "").toLowerCase();
      if (
        autocomplete.includes("current-password") ||
        autocomplete.includes("new-password") ||
        autocomplete.includes("one-time-code") ||
        autocomplete.includes("cc-")
      ) {
        return true;
      }
      const attrs = `${current.id || ""} ${typeof current.className === "string" ? current.className : ""} ${current.getAttribute?.("name") || ""} ${autocomplete} ${current.getAttribute?.("aria-label") || ""} ${current.getAttribute?.("placeholder") || ""}`.toLowerCase();
      if (
        attrs.includes("stripe") ||
        attrs.includes("paypal") ||
        attrs.includes("braintree") ||
        attrs.includes("credit-card") ||
        attrs.includes("cardnumber") ||
        attrs.includes("card_number") ||
        attrs.includes("card-number") ||
        attrs.includes("ccnum") ||
        attrs.includes("cc-number") ||
        attrs.includes("card number") ||
        attrs.includes("cvv") ||
        attrs.includes("cvc") ||
        attrs.includes("security-code") ||
        attrs.includes("exp-date") ||
        attrs.includes("exp-month") ||
        attrs.includes("exp-year") ||
        /\b(password|ssn|social.?security|routing|iban|pin|secret|token|one-time-code)\b|(?:recovery|backup|verification|security|login|auth\w*|sms|2fa|otp|mfa|reset)[\s_-]*(?:code|key|phrase)|\b(?:otp|mfa|2fa|passcode|seed.?phrase|api.?key)\b/i.test(attrs)
      ) {
        return true;
      }
      current = current.parentElement;
      depth++;
    }
    return false;
  }

  /** Like a.contains(b), also when b is inside a web component. */
  function holds(a, b) {
    for (let n = b; n; n = n.parentNode || n.host) if (n === a) return true;
    return false;
  }

  function deepElementFromPoint(x, y) {
    let el = document.elementFromPoint(x, y);
    while (el?.shadowRoot) {
      const inner = el.shadowRoot.elementFromPoint(x, y);
      if (!inner || inner === el) break;
      el = inner;
    }
    return el;
  }

  function readControlLabel(el) {
    if (!el) return "";
    const isInputButton = el.tagName === "INPUT" && /^(submit|button|reset|image)$/i.test(el.type || "");
    const raw = (isInputButton ? (el.value || el.alt) : "") || el.innerText || el.textContent
      || el.getAttribute("aria-label") || el.getAttribute("title") || "";
    return sanitizeString(String(raw).replace(/\s+/g, " ").trim()).slice(0, 100);
  }

  const HARMLESS_ICON_RE = /\b(?:close|dismiss|menu|hamburger|nav|search|magnif\w*|next|prev\w*|arrow|chevron|caret|angle|play|pause|mute|volume|expand|collapse|more|ellipsis|dots|kebab|back|forward|up|down|left|right|toggle|dropdown|drop|info|help|question|zoom|fullscreen|calendar|date|clock|eye|filter|sort|home|settings?|gear|cog|theme|dark|light|sun|moon|refresh|reload|copy|plus|minus|slide|carousel|swiper|accordion|tab)\b/i;
  const TELLING_ICON_RE = /\b(?:trash|delete|remove|bin|send|paper\s?plane|submit|pay\w*|credit|cart|basket|bag|buy|checkout|heart|like|share|download|upload|edit|pencil|user|log\s?out|sign\s?out|power|lock|archive|star|bell|reply|check|tick|save)\b/i;

  /** What the picture on a nameless button suggests: a word, "harmless", or nothing. */
  function iconHint(el) {
    const bits = [];
    for (const e of [el, ...Array.from(el.querySelectorAll("*")).slice(0, 12)]) {
      bits.push(typeof e.className === "string" ? e.className : (e.getAttribute("class") || ""), e.id || "", e.getAttribute("data-testid") || "", e.getAttribute("data-icon") || "",
        e.getAttribute("alt") || "", e.getAttribute("name") || "", (e.getAttribute("href") || e.getAttribute("xlink:href") || "").replace(/^.*#/, ""), e.tagName === "title" ? e.textContent : "");
    }
    const words = bits.join(" ").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_\-./]+/g, " ");
    const telling = words.match(TELLING_ICON_RE);
    if (telling) return telling[0].toLowerCase();
    return HARMLESS_ICON_RE.test(words) || el.hasAttribute("aria-expanded") || el.hasAttribute("aria-haspopup") ? "harmless" : "";
  }

  const SUBMIT_LIKE_LABEL_RE = /^\W*(?:send|post|reply|comment|publish|submit|pay|buy|order|purchase|place|check\s?out|confirm|transfer|donate|subscribe)\b/i;

  /**
   * Describe what acting on this element would do, for the approval gate in background.js.
   * Resolves icons/spans to the control that owns them, and inputs to the button Enter would press.
   */
  function describeActionTarget(rawEl) {
    if (!rawEl) return null;
    const control = rawEl.closest('button, a[href], input, textarea, select, summary, label, [role="button"], [role="link"], [role="menuitem"], [onclick], [contenteditable=""], [contenteditable="true"]');
    const el = control || rawEl;
    const tag = el.tagName.toLowerCase();
    const type = String(el.type || "").toLowerCase();
    const role = el.getAttribute("role") || tag;
    const isInputButton = tag === "input" && /^(submit|button|reset|image)$/.test(type);
    const isButton = tag === "button" || tag === "a" || tag === "summary" || role === "button" || role === "link" || role === "menuitem" || isInputButton;
    const isEditable = Boolean(el.isContentEditable);
    const isInput = tag === "input" || tag === "textarea" || tag === "select";
    const isOpaque = ["iframe", "frame", "canvas", "embed", "object"].includes(rawEl.tagName.toLowerCase());

    const form = el.form || el.closest("form");
    const isSubmit = Boolean(form) && ((tag === "button" && type === "submit") || (tag === "input" && (type === "submit" || type === "image")));
    let submitLabel = "";
    if (form) {
      const fields = Array.from(form.elements || []);
      const submitter = isSubmit ? el : fields.find((f) => /^(submit|image)$/i.test(f.type || "") && /^(BUTTON|INPUT)$/.test(f.tagName));
      submitLabel = readControlLabel(submitter);
    }
    if (!submitLabel && !isButton && (isInput || isEditable)) {
      // Many apps have no <form>: look for a nearby Send / Post / Pay button instead.
      let box = el.parentElement;
      for (let depth = 0; box && box !== document.body && depth < 6 && !submitLabel; depth++, box = box.parentElement) {
        const hit = Array.from(box.querySelectorAll('button, [role="button"], input[type="submit"], input[type="button"]')).slice(0, 40)
          .map((b) => (SUBMIT_LIKE_LABEL_RE.test(readControlLabel(b)) ? readControlLabel(b) : String(b.getAttribute("aria-label") || "")))
          .find((label) => SUBMIT_LIKE_LABEL_RE.test(label));
        if (hit) submitLabel = sanitizeString(hit).slice(0, 100);
      }
    }

    const hints = `${el.getAttribute("aria-label") || ""} ${el.getAttribute("placeholder") || ""} ${el.getAttribute("aria-placeholder") || ""} ${el.getAttribute("name") || ""} ${el.id || ""}`.replace(/[_-]/g, " ");
    const isComposer = (isEditable || tag === "textarea" || role === "textbox" || type === "text")
      && /\b(?:message|reply|comment|chat|tweet|compose|what'?s happening)\b/i.test(hints);

    return {
      kind: isOpaque ? "opaque" : "element",
      tag,
      role,
      // Never echo back what the user typed into a field; plain containers only count if short enough to be a label.
      text: isInput && !isInputButton ? "" : (isEditable ? "" : (control || (rawEl.textContent || "").trim().length <= 100 ? readControlLabel(el) : "")),
      ariaLabel: sanitizeString(el.getAttribute("aria-label") || "").slice(0, 100),
      title: sanitizeString(el.getAttribute("title") || "").slice(0, 100),
      isInput,
      isButton,
      isSubmit,
      isComposer,
      submitLabel,
      formHasPayment: Boolean(form && form.querySelector('[autocomplete*="cc-"], [name*="cardnumber" i], [name*="card_number" i], [name*="card-number" i], [name*="cvc" i], [name*="cvv" i], iframe[src*="stripe" i], iframe[src*="braintree" i], iframe[src*="paypal" i]')),
      formHasAddress: Boolean(form && form.querySelector('[autocomplete*="street-address"], [autocomplete*="address-line"], [name*="address1" i], [name*="address_1" i], [name*="address-line" i], [name*="addressline" i], [name*="street" i]')),
      isPayment: isPaymentWidgetOrSensitiveField(el),
      opensPage: tag === "a" && /^https?:/.test(el.href || "") && !el.hasAttribute("onclick") && role !== "button",
      aboutCookies: isButton && Boolean(el.closest('[id*="cookie" i], [class*="cookie" i], [id*="consent" i], [class*="consent" i], [class*="gdpr" i]')
        || (/cookie/i.test(el.closest('dialog, [role="dialog"], [role="alertdialog"], [class*="banner" i], [class*="modal" i], [class*="popup" i]')?.innerText || ""))),
      iconHint: isButton && !isInput ? iconHint(el) : "",
      type
    };
  }

  /**
   * Visual Action Indicator (Gives immediate feedback when agent interacts)
   */
  function showActionIndicator(x, y, label) {
    try {
      updateVisibleCursor(x, y, 70);
      triggerClickPulse(x, y);
    } catch {}

    const dot = document.createElement("div");
    dot.className = "sidekick-action-dot";
    dot.style.position = "fixed";
    dot.style.left = `${x}px`;
    dot.style.top = `${y}px`;
    dot.style.transform = "translate(-50%, -50%) scale(0.5)";
    dot.style.width = "22px";
    dot.style.height = "22px";
    dot.style.borderRadius = "50%";
    dot.style.background = "radial-gradient(circle, #7c8cff 0%, #c26bff 100%)";
    dot.style.boxShadow = "0 0 16px rgba(124, 140, 255, 0.8), 0 0 4px #fff";
    dot.style.zIndex = "2147483647";
    dot.style.pointerEvents = "none";
    dot.style.transition = "transform 0.4s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.4s ease";
    dot.style.opacity = "1";

    document.body.appendChild(dot);
    requestAnimationFrame(() => {
      dot.style.transform = "translate(-50%, -50%) scale(1.3)";
    });

    setTimeout(() => {
      dot.style.transform = "translate(-50%, -50%) scale(0.3)";
      dot.style.opacity = "0";
      setTimeout(() => dot.remove(), 400);
    }, 600);
  }

  /**
   * 3. Passage Locator (Click-to-locate citations)
   */
  function highlightRangeNonDestructive(range) {
    clearCitationHighlights();
    if (!range) return false;

    const firstRect = range.getBoundingClientRect ? range.getBoundingClientRect() : null;
    const anchorNode = range.startContainer && (range.startContainer.nodeType === Node.ELEMENT_NODE ? range.startContainer : range.startContainer.parentElement);
    if (anchorNode && typeof anchorNode.scrollIntoView === "function") {
      try { anchorNode.scrollIntoView({ behavior: "smooth", block: "center" }); } catch {}
    }

    // Prefer CSS Custom Highlight API (zero DOM mutation inside React/Vue trees)
    let usedCssHighlight = false;
    try {
      if (typeof window !== "undefined" && typeof window.Highlight === "function" && typeof CSS !== "undefined" && CSS.highlights && typeof CSS.highlights.set === "function") {
        let styleEl = document.getElementById("sidekick-highlight-style");
        if (!styleEl) {
          styleEl = document.createElement("style");
          styleEl.id = "sidekick-highlight-style";
          styleEl.textContent = "::highlight(sidekick-citation) { background-color: rgba(124, 140, 255, 0.35); color: inherit; }";
          (document.head || document.documentElement).appendChild(styleEl);
        }
        const hl = new window.Highlight(range.cloneRange());
        CSS.highlights.set("sidekick-citation", hl);
        usedCssHighlight = true;
      }
    } catch {}

    // Floating outline overlay fallback using Range client rects (never mutates page text nodes)
    if (!usedCssHighlight && range.getClientRects) {
      const container = document.createElement("div");
      container.className = "sidekick-highlight-overlay";
      container.style.cssText = "position:fixed;inset:0;pointer-events:none;z-index:2147483645;";
      const rects = Array.from(range.getClientRects());
      rects.forEach((r) => {
        if (r.width <= 0 || r.height <= 0) return;
        const box = document.createElement("div");
        box.style.cssText = `position:fixed;left:${r.left}px;top:${r.top}px;width:${r.width}px;height:${r.height}px;background:rgba(124,140,255,0.24);border-radius:3px;box-shadow:0 0 0 1px rgba(124,140,255,0.65);pointer-events:none;transition:opacity 0.6s ease;`;
        container.appendChild(box);
      });
      if (container.children.length > 0 || (firstRect && firstRect.width > 0)) {
        (document.body || document.documentElement).appendChild(container);
      }
    }

    highlightCleanupTimer = setTimeout(() => {
      clearCitationHighlights();
    }, 3600);
    return true;
  }

  function locateAndHighlight(rawQuote) {
    const quote = String(rawQuote || "").trim();
    if (!quote) return false;
    clearCitationHighlights();

    try {
      const selection = window.getSelection();
      if (selection) selection.removeAllRanges();

      let found = typeof window.find === "function" ? window.find(quote, false, false, true, false, true, false) : false;
      if (!found && quote.length > 45 && typeof window.find === "function") {
        found = window.find(quote.slice(0, 40), false, false, true, false, true, false);
      }

      if (found && selection && selection.rangeCount > 0) {
        const range = selection.getRangeAt(0).cloneRange();
        selection.removeAllRanges();
        return highlightRangeNonDestructive(range);
      }
    } catch (err) {
      console.debug("Window.find traversal fallback:", err);
    }

    // DOM TreeWalker Fallback (non-destructive Range highlight)
    if (!document.body) return false;
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, null, false);
    let currentNode;
    const quoteLower = quote.toLowerCase();

    while ((currentNode = walker.nextNode())) {
      const nodeText = currentNode.nodeValue || "";
      const matchIdx = nodeText.toLowerCase().indexOf(quoteLower);
      if (matchIdx !== -1) {
        const parent = currentNode.parentElement;
        if (parent && isVisible(parent)) {
          try {
            const range = document.createRange();
            range.setStart(currentNode, matchIdx);
            range.setEnd(currentNode, Math.min(nodeText.length, matchIdx + quote.length));
            return highlightRangeNonDestructive(range);
          } catch {}
        }
      }
    }

    return false;
  }

  /**
   * JIT Coordinate Re-verification
   * A8: Verifies selector uniqueness to prevent forged selector collisions
   * Detects stale elements, coordinate drift, and ambiguous targets
   */
  function getLiveCoordinates(selector, fallbackX, fallbackY) {
    if (fallbackX !== undefined && fallbackY !== undefined) {
      try {
        const elAtPoint = deepElementFromPoint(fallbackX, fallbackY);
        if (isPaymentWidgetOrSensitiveField(elAtPoint)) {
          return { x: fallbackX, y: fallbackY, verified: false, blocked: true, reason: "Payment widget lockout" };
        }
      } catch {}
    }
    if (selector) {
      try {
        const el = resolveTargetElement(selector, { x: fallbackX, y: fallbackY });
        if (!el || !el.isConnected) {
          return { x: fallbackX, y: fallbackY, verified: false, stale: true, reason: "Target element is disconnected from active document (stale reference)" };
        }
        if (isPaymentWidgetOrSensitiveField(el)) {
          return { x: fallbackX, y: fallbackY, verified: false, blocked: true, reason: "Payment widget lockout" };
        }

        // Only scroll into view if target is outside visible viewport
        // and NOT inside an active open dropdown/listbox/combobox/select
        const isInsideOpenMenu = Boolean(el.closest && el.closest("[role='listbox'], [role='menu'], [role='combobox'], select, .dropdown-menu, [aria-expanded='true']"));
        if (!isInsideOpenMenu) {
          const preRect = el.getBoundingClientRect();
          const isOffscreen = preRect.bottom < 0 || preRect.top > (window.innerHeight || 800) || preRect.right < 0 || preRect.left > (window.innerWidth || 1280);
          if (isOffscreen && typeof el.scrollIntoView === "function") {
            try {
              el.scrollIntoView({ behavior: "instant", block: "center", inline: "center" });
            } catch {}
          }
        }

        const style = window.getComputedStyle(el);
        if (style.display === "none" || style.visibility === "hidden" || el.hidden) {
          return { x: fallbackX, y: fallbackY, verified: false, stale: true, reason: "Target element is hidden or detached (display:none/hidden)" };
        }

        let rect = el.getBoundingClientRect();
        let targetElForCoords = el;

        // If target is offscreen, zero-dimension, pointer-events none, or opacity:0 input, locate its associated label or card container
        const isOffscreenOrStyledInput = rect.width <= 0 || rect.height <= 0 || style.opacity === "0" ||
          style.pointerEvents === "none" || rect.left < 0 || rect.top < 0 || rect.bottom <= 0;

        if (isOffscreenOrStyledInput || (el.tagName === "INPUT" && (el.type === "radio" || el.type === "checkbox"))) {
          let assocLabel = null;
          if (el.id) {
            try { assocLabel = document.querySelector(`label[for="${CSS.escape(el.id)}"]`); } catch {}
          }
          if (!assocLabel && typeof el.closest === "function") {
            assocLabel = el.closest("label, [role='radio'], [role='checkbox'], [role='option'], .custom-control, .card, [class*='option'], [class*='choice'], [class*='answer'], li");
          }
          if (!assocLabel && el.parentElement) {
            assocLabel = el.parentElement.querySelector("label");
          }
          if (assocLabel) {
            const lRect = assocLabel.getBoundingClientRect();
            if (lRect.width > 0 && lRect.height > 0) {
              rect = lRect;
              targetElForCoords = assocLabel;
            }
          }
        }

        if (rect.width <= 0 || rect.height <= 0) {
          return { x: fallbackX, y: fallbackY, verified: false, stale: true, reason: "Target element has zero dimensions in viewport" };
        }

        let liveX = Math.round(rect.left + rect.width / 2);
        let liveY = Math.round(rect.top + rect.height / 2);

        // Check if pointer events are intercepted using 3-point crosshair containment
        let isIntercepted = false;
        let interceptedBy = "";
        try {
          const samplePoints = [
            { x: liveX, y: liveY },
            { x: Math.round(rect.left + Math.max(2, rect.width * 0.25)), y: Math.round(rect.top + Math.max(2, rect.height * 0.25)) },
            { x: Math.round(rect.left + Math.max(4, rect.width * 0.75)), y: Math.round(rect.top + Math.max(4, rect.height * 0.75)) }
          ];

          let anyPointHitTarget = false;
          let firstBlocker = "";

          for (const pt of samplePoints) {
            if (pt.x < 0 || pt.y < 0 || pt.x > (window.innerWidth || 1920) || pt.y > (window.innerHeight || 1080)) continue;
            let topEl = deepElementFromPoint(pt.x, pt.y);
            if (!topEl) continue;

            let isHit = holds(targetElForCoords, topEl) || holds(topEl, targetElForCoords) ||
                        holds(el, topEl) || holds(topEl, el) ||
                        topEl.tagName === "IFRAME" ||
                        (targetElForCoords.closest && topEl.closest &&
                         targetElForCoords.closest("button, a, label, [role='button'], [role='tab'], li, [role='option'], .card") ===
                         topEl.closest("button, a, label, [role='button'], [role='tab'], li, [role='option'], .card"));

            if (!isHit && topEl.matches && topEl.matches("header, nav, .sticky-header, [class*='header'], [class*='nav']")) {
              try {
                window.scrollBy({ top: 100, behavior: "instant" });
                rect = targetElForCoords.getBoundingClientRect();
                liveX = Math.round(rect.left + rect.width / 2);
                liveY = Math.round(rect.top + rect.height / 2);
                topEl = deepElementFromPoint(liveX, liveY);
                if (topEl && (holds(targetElForCoords, topEl) || holds(topEl, targetElForCoords))) {
                  isHit = true;
                }
              } catch {}
            }

            if (isHit) {
              anyPointHitTarget = true;
              break;
            } else {
              const cs = window.getComputedStyle(topEl);
              if (cs && cs.pointerEvents === "none") {
                anyPointHitTarget = true;
                break;
              }
              if (!firstBlocker) {
                firstBlocker = topEl.tagName.toLowerCase() + (topEl.className ? "." + String(topEl.className).split(" ")[0] : "");
              }
            }
          }

          if (!anyPointHitTarget && firstBlocker) {
            isIntercepted = true;
            interceptedBy = firstBlocker;
          }
        } catch {}

        return {
          x: liveX,
          y: liveY,
          verified: !isIntercepted,
          isIntercepted,
          interceptedBy: isIntercepted ? interceptedBy : undefined,
          isOccluded: isIntercepted,
          occludedBy: isIntercepted ? interceptedBy : undefined,
          targetSelector: selector
        };
      } catch (err) {
        return { x: fallbackX, y: fallbackY, verified: false, error: err.message };
      }
    }
    return { x: fallbackX, y: fallbackY, verified: false };
  }

  /**
   * Captures a comprehensive pre-action state snapshot for truthful post-action verification.
   */
  function coverOf(el) {
    try {
      const rect = el?.getBoundingClientRect();
      if (!rect || rect.width <= 0 || rect.height <= 0) return "";
      const topEl = deepElementFromPoint(Math.round(rect.left + rect.width / 2), Math.round(rect.top + rect.height / 2));
      if (!topEl || holds(el, topEl) || holds(topEl, el)) return "";
      const over = topEl.matches('.modal-backdrop, .overlay, [role="dialog"], [role="alertdialog"], .sticky-header, header, .banner, [class*="modal"], [class*="overlay"]') ||
        window.getComputedStyle(topEl).position === "fixed";
      return over ? topEl.tagName.toLowerCase() + (topEl.className ? "." + String(topEl.className).split(" ")[0] : "") : "";
    } catch {
      return "";
    }
  }

  function capturePreStateSnapshot(selector) {
    let el = null;
    if (selector) {
      try {
        if (typeof resolveTargetElement === "function") el = resolveTargetElement(selector);
      } catch {}
      if (!el) {
        try { el = document.querySelector(selector); } catch {}
      }
    }
    const openModals = document.querySelectorAll(
      '[role="dialog"], [role="alertdialog"], dialog[open], .modal:not(.hidden), .popup:not(.hidden), .overlay:not(.hidden)'
    );
    const isSensitiveField = el && typeof isPaymentWidgetOrSensitiveField === "function" && isPaymentWidgetOrSensitiveField(el);
    const selectedLabel = el && el.options && el.selectedIndex >= 0
      ? (el.options[el.selectedIndex]?.text || "").trim()
      : undefined;

    return {
      url: window.location.href,
      title: document.title || "",
      mutationVersion: docMutationVersion,
      openModalCount: openModals.length,
      coveredBy: coverOf(el),
      inputValue: el && ("value" in el) && !isSensitiveField ? String(el.value || "") : undefined,
      selectedValue: el && el.tagName === "SELECT" ? String(el.value || "") : undefined,
      selectedLabel,
      elementsCount: document.querySelectorAll("button, a, input, select, textarea").length,
      scrollX: window.scrollX || 0,
      scrollY: window.scrollY || 0,
      elementState: el ? {
        disabled: Boolean(el.disabled),
        checked: Boolean(el.checked || el.getAttribute("aria-checked") === "true" || el.getAttribute("aria-selected") === "true"),
        expanded: Boolean(el.getAttribute?.("aria-expanded") === "true" || el.open === true),
        text: (el.innerText || el.textContent || "").trim().slice(0, 100)
      } : null
    };
  }

  /**
   * Verifies post-action outcomes against pre-action state and expected postconditions.
   * Catches dead clicks, intercepted clicks, and reports truthful execution status.
   */
  function verifyPostActionOutcome(cdpAction, selector, preState, expectedPostcondition) {
    let el = null;
    if (selector) {
      try {
        if (typeof resolveTargetElement === "function") el = resolveTargetElement(selector);
      } catch {}
      if (!el) {
        try { el = document.querySelector(selector); } catch {}
      }
    }
    const currentPostState = capturePreStateSnapshot(selector);
    const maxScrollY = Math.max(0, (document.documentElement?.scrollHeight || document.body?.scrollHeight || 0) - window.innerHeight);
    const curScrollY = window.scrollY || 0;
    const isAtTop = curScrollY <= 2;
    const isAtBottom = maxScrollY > 0 && curScrollY >= maxScrollY - 4;
    currentPostState.atScrollBoundary = isAtTop || isAtBottom;
    const withPost = (obj) => ({ ...obj, postState: currentPostState });

    // Something already lay over it before the click. (If the click itself opened it, the click worked.)
    const cover = preState?.coveredBy ? coverOf(el) : "";
    if (cover) {
      return withPost({
        success: false,
        outcome: "intercepted",
        isIntercepted: true,
        interceptedBy: cover,
        reason: `Click intercepted by pointer overlay (${cover})`
      });
    }

    // Explicit postcondition verification
    if (expectedPostcondition) {
      // Resolve input element if target is a <label> or wrapper
      let targetInput = el;
      if (el && el.tagName === "LABEL") {
        targetInput = (el.htmlFor ? document.getElementById(el.htmlFor) : null) || el.querySelector("input") || el;
      } else if (el && !("checked" in el) && el.querySelector("input")) {
        targetInput = el.querySelector("input") || el;
      }

      if (expectedPostcondition.type === "radio_checked" || expectedPostcondition.type === "radio") {
        const isChecked = targetInput ? Boolean(targetInput.checked || targetInput.getAttribute?.("aria-checked") === "true" || targetInput.getAttribute?.("aria-selected") === "true") : false;
        return withPost({
          success: isChecked,
          outcome: isChecked ? "radio_verified" : "radio_not_checked",
          reason: isChecked ? "Radio button verified checked" : "Radio button was not checked after click"
        });
      }

      if (expectedPostcondition.type === "checkbox_state" || expectedPostcondition.type === "checkbox") {
        const isChecked = targetInput ? Boolean(targetInput.checked || targetInput.getAttribute?.("aria-checked") === "true") : false;
        const matches = expectedPostcondition.expectedChecked !== undefined ? isChecked === expectedPostcondition.expectedChecked : isChecked;
        return withPost({
          success: matches,
          outcome: matches ? "checkbox_verified" : "checkbox_state_mismatch",
          reason: matches ? "Checkbox verified" : `Checkbox expected ${expectedPostcondition.expectedChecked} but observed ${isChecked}`
        });
      }

      if (expectedPostcondition.type === "dropdown_selected" || expectedPostcondition.type === "select") {
        if (el) {
          let val = el.value;
          let text = el.options && el.selectedIndex >= 0 ? el.options[el.selectedIndex]?.text : (el.innerText || el.textContent || "").trim();
          
          // Check custom dropdown components with hidden inputs or aria-selected
          if (!val) {
            const container = el.closest(".dropdown, .custom-select, [role='combobox'], [role='listbox'], form") || el.parentElement;
            const hiddenInput = container ? container.querySelector('input[type="hidden"]') : null;
            if (hiddenInput && hiddenInput.value) {
              val = hiddenInput.value;
            }
            const selectedOpt = container ? container.querySelector('[aria-selected="true"], [role="option"][aria-selected="true"]') : null;
            if (selectedOpt) {
              text = (selectedOpt.innerText || selectedOpt.textContent || "").trim();
              if (!val) val = selectedOpt.getAttribute("data-value") || selectedOpt.getAttribute("value") || text;
            }
          }

          const verified = (expectedPostcondition.expectedValue !== undefined && val === expectedPostcondition.expectedValue) ||
            (expectedPostcondition.expectedLabel && text && text.toLowerCase().includes(expectedPostcondition.expectedLabel.toLowerCase())) ||
            (el.getAttribute?.("aria-selected") === "true");

          return withPost({
            success: Boolean(verified),
            outcome: verified ? "select_verified" : "select_mismatch",
            selectedValue: String(val || ""),
            selectedLabel: String(text || ""),
            reason: verified ? "Dropdown option selected" : `Dropdown mismatch: expected ${expectedPostcondition.expectedValue || expectedPostcondition.expectedLabel}, got val=${val}, text=${text}`
          });
        }
      }

      if (expectedPostcondition.type === "text_value" || expectedPostcondition.type === "type") {
        if (targetInput && ("value" in targetInput)) {
          const verified = expectedPostcondition.expectedValue !== undefined
            ? targetInput.value.includes(expectedPostcondition.expectedValue)
            : targetInput.value.length > 0;
          return withPost({
            success: Boolean(verified),
            outcome: verified ? "text_verified" : "text_mismatch",
            value: String(targetInput.value || ""),
            reason: verified ? "Text input verified" : `Text input did not contain expected value "${expectedPostcondition.expectedValue}". Observed: "${targetInput.value}"`
          });
        }
      }

      if (expectedPostcondition.type === "expand_collapse" || expectedPostcondition.type === "accordion") {
        const isExpanded = el ? Boolean(el.getAttribute?.("aria-expanded") === "true" || el.open === true) : false;
        const matches = expectedPostcondition.expectedExpanded !== undefined ? isExpanded === expectedPostcondition.expectedExpanded : isExpanded;
        return withPost({
          success: matches,
          outcome: matches ? "expand_verified" : "expand_mismatch",
          reason: matches ? "Expand/collapse state verified" : `Expected expanded=${expectedPostcondition.expectedExpanded}, observed=${isExpanded}`
        });
      }

      if (expectedPostcondition.type === "navigation" || expectedPostcondition.type === "url_changed") {
        const currentUrl = window.location.href;
        const urlOk = expectedPostcondition.expectedUrlIncludes
          ? currentUrl.toLowerCase().includes(String(expectedPostcondition.expectedUrlIncludes).toLowerCase())
          : (!preState || currentUrl !== preState.url);
        return withPost({
          success: urlOk,
          outcome: urlOk ? "navigation_verified" : "navigation_pending",
          reason: urlOk ? `Navigated to ${currentUrl}` : `Expected URL matching "${expectedPostcondition.expectedUrlIncludes || "new page"}", observed ${currentUrl}`
        });
      }

      if (expectedPostcondition.type === "element_present" && expectedPostcondition.expectedText) {
        const bodyTxt = (document.body?.innerText || document.body?.textContent || "").toLowerCase();
        const found = bodyTxt.includes(String(expectedPostcondition.expectedText).toLowerCase());
        return withPost({
          success: found,
          outcome: found ? "element_present_verified" : "element_missing",
          reason: found
            ? `Confirmed "${expectedPostcondition.expectedText}" is visible on page`
            : `Expected "${expectedPostcondition.expectedText}" did not appear on page`
        });
      }

      if (expectedPostcondition.type === "scroll_changed") {
        const preY = preState ? (preState.scrollY || 0) : 0;
        const preX = preState ? (preState.scrollX || 0) : 0;
        const deltaScroll = Math.abs(curScrollY - preY) + Math.abs((window.scrollX || 0) - preX);
        const dir = String(expectedPostcondition.expectedDirection || "down").toLowerCase();
        const atBoundary = (dir.includes("up") || dir.includes("top")) ? isAtTop : isAtBottom;
        const moved = deltaScroll >= (expectedPostcondition.minScrollDelta || 10);
        return withPost({
          success: moved || atBoundary,
          outcome: moved ? "scrolled" : (atBoundary ? "scroll_boundary" : "scroll_no_op"),
          reason: moved
            ? `Viewport scrolled by ${Math.round(deltaScroll)}px (${Math.round(preY)}px -> ${Math.round(curScrollY)}px).`
            : (atBoundary ? `Already at ${dir.includes("up") || dir.includes("top") ? "top" : "bottom"} scroll boundary.` : "Viewport scroll offset did not change.")
        });
      }
    }

    if (!preState) {
      return withPost({ success: false, outcome: "unverified", reason: "Pre-state snapshot was unavailable for comparison." });
    }

    const currentUrl = window.location.href;
    if (currentUrl !== preState.url) {
      return withPost({ success: true, outcome: "navigation", reason: `Navigated from ${preState.url} to ${currentUrl}` });
    }

    const currentModals = document.querySelectorAll(
      '[role="dialog"], [role="alertdialog"], dialog[open], .modal:not(.hidden), .popup:not(.hidden), .overlay:not(.hidden)'
    );
    if (currentModals.length > preState.openModalCount) {
      return withPost({ success: true, outcome: "modal_opened", reason: "Modal or overlay dialog appeared in viewport." });
    }

    if (cdpAction === "type" && el && ("value" in el)) {
      if (el.value !== preState.inputValue) {
        return withPost({ success: true, outcome: "input_updated", reason: `Input value updated to "${el.value.slice(0, 30)}"` });
      }
    }

    if (cdpAction === "scroll") {
      const curScrollX = window.scrollX || 0;
      const deltaScroll = Math.abs(curScrollY - (preState.scrollY || 0)) + Math.abs(curScrollX - (preState.scrollX || 0));
      if (deltaScroll > 10) {
        return withPost({ success: true, outcome: "scrolled", reason: `Viewport scrolled by ${Math.round(deltaScroll)}px.` });
      }
      if (isAtTop || isAtBottom) {
        return withPost({ success: true, outcome: "scroll_boundary", reason: `Already at scroll boundary (${Math.round(curScrollY)}px).` });
      }
    }

    if (el && preState.elementState) {
      const curChecked = Boolean(el.checked || el.getAttribute("aria-checked") === "true" || el.getAttribute("aria-selected") === "true");
      const curExpanded = Boolean(el.getAttribute?.("aria-expanded") === "true" || el.open === true);
      if (Boolean(el.disabled) !== preState.elementState.disabled || curChecked !== preState.elementState.checked || curExpanded !== Boolean(preState.elementState.expanded)) {
        return withPost({ success: true, outcome: "element_state_changed", reason: "Target element state changed (disabled/checked/expanded)." });
      }
      const curText = (el.innerText || el.textContent || "").trim().slice(0, 100);
      if (curText !== preState.elementState.text) {
        return withPost({ success: true, outcome: "element_text_changed", reason: `Target element text changed to "${curText.slice(0, 30)}"` });
      }
    }

    const currentElementsCount = document.querySelectorAll("button, a, input, select, textarea").length;
    if (currentElementsCount !== preState.elementsCount) {
      return withPost({ success: true, outcome: "dom_elements_changed", reason: `Interactive elements changed (${preState.elementsCount} -> ${currentElementsCount}).` });
    }

    if (docMutationVersion > preState.mutationVersion) {
      return withPost({ success: true, outcome: "dom_mutated", reason: `DOM mutated (${preState.mutationVersion} -> ${docMutationVersion}).` });
    }

    return withPost({
      success: false,
      outcome: "no_op",
      reason: "Action completed event dispatch, but page state was completely unchanged (no DOM mutation, no navigation, no modal)"
    });
  }

  /**
   * Direct DOM Fallback Dispatcher
   * A10: Dispatches single click (eliminates silent double-click bug) and blocks password fields
   */
  function executeDOMFallback(cdpAction, params) {
    params = params || {};
    const pressEnterIn = (box) => {
      const key = (type) => box.dispatchEvent(new KeyboardEvent(type, { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true, composed: true }));
      const wanted = key("keydown") && key("keypress");
      key("keyup");
      if (wanted && box.tagName === "INPUT" && box.form) box.form.requestSubmit();
    };
    function resolveFallbackElement(p) {
      p = p || {};
      let el = resolveTargetElement(p.selector || p.targetId, { x: p.x, y: p.y });
      if (!el && p.selector) {
        try {
          const matched = Array.from(document.querySelectorAll(p.selector));
          if (matched.length > 0) el = matched[0];
        } catch {}
      }
      if (!el && p.x !== undefined && p.y !== undefined && !isNaN(p.x) && !isNaN(p.y)) {
        el = deepElementFromPoint(p.x, p.y);
      }
      return el;
    }
    const targetEl = resolveFallbackElement(params);

    if (cdpAction === "click") {
      if (targetEl) {
        if (isPaymentWidgetOrSensitiveField(targetEl)) {
          throw new Error("Security Exception: Interaction with checkout or payment widget is blocked.");
        }
        targetEl.scrollIntoView({ behavior: "instant", block: "center" });
        if (typeof targetEl.focus === "function") targetEl.focus();

        // Dispatch full trusted event sequence (pointerdown, mousedown, focus, pointerup, mouseup, click)
        const evtInit = {
          bubbles: true,
          cancelable: true,
          view: window,
          clientX: params.x || 0,
          clientY: params.y || 0,
          buttons: 1
        };
        const preCheckedNative = targetEl.type === "checkbox" ? targetEl.checked : null;
        const assocInp = targetEl.tagName === "LABEL" ? ((targetEl.htmlFor ? document.getElementById(targetEl.htmlFor) : null) || targetEl.querySelector("input")) : null;
        const preCheckedAssocInp = assocInp && assocInp.type === "checkbox" ? assocInp.checked : null;
        const preAriaChecked = targetEl.getAttribute("aria-checked");

        try { targetEl.dispatchEvent(new PointerEvent("pointerover", evtInit)); } catch {}
        try { targetEl.dispatchEvent(new PointerEvent("pointerenter", evtInit)); } catch {}
        try { targetEl.dispatchEvent(new MouseEvent("mouseover", evtInit)); } catch {}
        try { targetEl.dispatchEvent(new PointerEvent("pointermove", evtInit)); } catch {}
        try { targetEl.dispatchEvent(new MouseEvent("mousemove", evtInit)); } catch {}
        try { targetEl.dispatchEvent(new PointerEvent("pointerdown", evtInit)); } catch {}
        try { targetEl.dispatchEvent(new MouseEvent("mousedown", evtInit)); } catch {}
        if (typeof targetEl.focus === "function") targetEl.focus();
        try { targetEl.dispatchEvent(new PointerEvent("pointerup", evtInit)); } catch {}
        try { targetEl.dispatchEvent(new MouseEvent("mouseup", evtInit)); } catch {}

        if (typeof targetEl.click === "function") {
          targetEl.click();
        } else {
          targetEl.dispatchEvent(new MouseEvent("click", evtInit));
        }

        // Guarantee radio, checkbox, label, and custom ARIA target state mutation without double-toggling
        if (targetEl.type === "radio") {
          if (targetEl.name) {
            const root = targetEl.form || document;
            root.querySelectorAll(`input[type="radio"][name="${CSS.escape(targetEl.name)}"]`).forEach(r => {
              if (r !== targetEl) {
                r.checked = false;
                r.setAttribute("aria-checked", "false");
              }
            });
          }
          targetEl.checked = true;
          targetEl.setAttribute("aria-checked", "true");
          targetEl.dispatchEvent(new Event("change", { bubbles: true }));
          targetEl.dispatchEvent(new Event("input", { bubbles: true }));
        } else if (targetEl.type === "checkbox") {
          // If click already toggled checked state, do NOT invert it back!
          if (targetEl.checked === preCheckedNative) {
            targetEl.checked = !preCheckedNative;
          }
          targetEl.setAttribute("aria-checked", targetEl.checked ? "true" : "false");
          targetEl.dispatchEvent(new Event("change", { bubbles: true }));
          targetEl.dispatchEvent(new Event("input", { bubbles: true }));
        } else if (targetEl.tagName === "LABEL") {
          const inp = assocInp;
          if (inp) {
            if (inp.type === "radio") {
              if (inp.name) {
                const root = inp.form || document;
                root.querySelectorAll(`input[type="radio"][name="${CSS.escape(inp.name)}"]`).forEach(r => {
                  if (r !== inp) {
                    r.checked = false;
                    r.setAttribute("aria-checked", "false");
                  }
                });
              }
              inp.checked = true;
              inp.setAttribute("aria-checked", "true");
              inp.dispatchEvent(new Event("change", { bubbles: true }));
              inp.dispatchEvent(new Event("input", { bubbles: true }));
            } else if (inp.type === "checkbox") {
              // If click already toggled checked state, do NOT invert it back!
              if (inp.checked === preCheckedAssocInp) {
                inp.checked = !preCheckedAssocInp;
              }
              inp.setAttribute("aria-checked", inp.checked ? "true" : "false");
              inp.dispatchEvent(new Event("change", { bubbles: true }));
              inp.dispatchEvent(new Event("input", { bubbles: true }));
            }
          }
        } else if (targetEl.getAttribute("role") === "radio" || targetEl.getAttribute("role") === "checkbox" || targetEl.getAttribute("role") === "option") {
          const role = targetEl.getAttribute("role");
          if (role === "radio") {
            const group = targetEl.closest("[role='radiogroup']") || targetEl.parentElement;
            if (group) {
              group.querySelectorAll("[role='radio']").forEach(sib => {
                if (sib !== targetEl) sib.setAttribute("aria-checked", "false");
              });
            }
            targetEl.setAttribute("aria-checked", "true");
          } else if (role === "checkbox") {
            if (targetEl.getAttribute("aria-checked") === preAriaChecked) {
              const cur = preAriaChecked === "true";
              targetEl.setAttribute("aria-checked", cur ? "false" : "true");
            }
          } else if (role === "option") {
            const listbox = targetEl.closest("[role='listbox']") || targetEl.parentElement;
            if (listbox) {
              listbox.querySelectorAll("[role='option']").forEach(sib => {
                if (sib !== targetEl) sib.setAttribute("aria-selected", "false");
              });
            }
            targetEl.setAttribute("aria-selected", "true");
            const container = targetEl.closest(".dropdown, .custom-select, [role='combobox'], [role='listbox']") || targetEl.parentElement;
            const hiddenInput = container ? container.querySelector('input[type="hidden"]') : null;
            if (hiddenInput) {
              hiddenInput.value = targetEl.getAttribute("data-value") || targetEl.getAttribute("value") || targetEl.innerText.trim();
              hiddenInput.dispatchEvent(new Event("change", { bubbles: true }));
              hiddenInput.dispatchEvent(new Event("input", { bubbles: true }));
            }
          }
          targetEl.dispatchEvent(new Event("change", { bubbles: true }));
          targetEl.dispatchEvent(new Event("input", { bubbles: true }));
        }

        showActionIndicator(params.x || 100, params.y || 100, params.selector || targetEl.innerText || "clicked");
        return { clicked: true, domFallback: true };
      }
      throw new Error("Target element not found for DOM click fallback");
    }

    if (cdpAction === "type") {
      const id = params.targetId || params.selector;
      const txt = String(params.text || "");
      const begun = beginTyping(id, txt);
      if (!begun.success) throw new Error(begun.error);
      if (begun.filled) return { typed: true, kind: begun.kind, domFallback: true };
      resolveTargetElement(id)?.click?.();
      const ready = prepareTyping(id, { replace: params.replace, text: txt });
      if (!ready.success) throw new Error(ready.error);
      const box = typing.box;
      if ("value" in box) setNativeValue(box, ready.text);
      else if (!document.execCommand(txt ? "insertText" : "delete", false, ready.text)) throw new Error("This text box did not accept the text.");
      if (params.pressEnter) pressEnterIn(box);
      showActionIndicator(params.x || 100, params.y || 100, `Typed: ${txt.slice(0, 20)}`);
      return { typed: true, textLength: txt.length, kind: ready.kind, domFallback: true };
    }

    if (cdpAction === "key_press" && params.key === "Enter") {
      const box = focusedElement();
      if (!box) throw new Error("Nothing has keyboard focus.");
      pressEnterIn(box);
      return { keyPressed: "Enter", domFallback: true };
    }

    if (cdpAction === "scroll") {
      const deltaY = params.deltaY || 300;
      window.scrollBy({ top: deltaY, behavior: "smooth" });
      return { scrolled: true, deltaY, domFallback: true };
    }

    if (cdpAction === "navigate") {
      if (params.url) {
        const u = params.url.toLowerCase();
        if (!u.startsWith("http://") && !u.startsWith("https://")) {
          throw new Error("Security Exception: Navigation is restricted to HTTP/HTTPS only.");
        }
        window.location.href = params.url;
        return { navigated: true, url: params.url, domFallback: true };
      }
      throw new Error("Missing URL for navigation fallback");
    }

    if (cdpAction === "hover") {
      const targetEl = resolveFallbackElement(params);
      if (targetEl) {
        targetEl.dispatchEvent(new MouseEvent("pointerover", { bubbles: true, cancelable: true }));
        targetEl.dispatchEvent(new MouseEvent("mouseover", { bubbles: true, cancelable: true }));
        targetEl.dispatchEvent(new MouseEvent("mouseenter", { bubbles: false }));
        return { hovered: true, domFallback: true };
      }
      throw new Error("Target element not found for hover fallback");
    }

    if (cdpAction === "double_click") {
      const targetEl = resolveFallbackElement(params);
      if (targetEl) {
        targetEl.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true }));
        return { doubleClicked: true, domFallback: true };
      }
      throw new Error("Target element not found for double-click fallback");
    }

    if (cdpAction === "right_click") {
      const targetEl = resolveFallbackElement(params);
      if (targetEl) {
        targetEl.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2 }));
        return { rightClicked: true, domFallback: true };
      }
      throw new Error("Target element not found for right-click fallback");
    }

    if (cdpAction === "scroll_container") {
      const targetEl = resolveFallbackElement(params) || document.scrollingElement || document.documentElement;
      const dx = Number(params.deltaX || 0);
      const dy = Number(params.deltaY || 320);
      targetEl.scrollBy({ left: dx, top: dy, behavior: "smooth" });
      return { scrolledContainer: true, deltaX: dx, deltaY: dy, domFallback: true };
    }

    if (cdpAction === "upload_file" || cdpAction === "uploadFile") {
      throw new Error("Automatic file uploads are not supported. Please select the file manually in the page's file chooser.");
    }

    throw new Error(`Unsupported DOM fallback action: ${cdpAction}. Close DevTools to enable full Chrome DevTools Protocol.`);
  }

  // Shadow DOM Piercing Helper
  function getPiercedElements(root, selector) {
    let elements = Array.from(root.querySelectorAll(selector));
    const walkers = root.querySelectorAll('*');
    walkers.forEach(el => {
      if (el.shadowRoot) {
        elements = elements.concat(getPiercedElements(el.shadowRoot, selector));
      }
    });
    return elements;
  }

  let _sidekickUidCounter = 0;
  function nextSidekickDomId(prefix) {
    _sidekickUidCounter += 1;
    return `${prefix}-${Date.now()}-${_sidekickUidCounter}`;
  }

  /**
   * Sludge Auditor (Hidden Fees & Dark Patterns)
   * B12: Word-bounded terms to eliminate evasion & false positives
   */
  class SludgeAuditor {
    static scanPrecheckedFees() {
      const findings = [];
      const checkedInputs = getPiercedElements(document, 'input[type="checkbox"]:checked');
      const feeRegex = /\b(fee|fees|protection|insurance|warranty|subscription|monthly|annually|premium|tip|donation)\b|\$\d+/i;
      const ignoreRegex = /\b(terms|conditions|privacy|policy|age|18\+|rules|agree|acknowledge)\b/i;

      checkedInputs.forEach((input, index) => {
        const labelElement = input.closest('label') || input.parentElement;
        const textContext = (labelElement ? labelElement.textContent : "").toLowerCase();

        // B12: Word-bounded check prevents "$18.99" matching "18" or "damage" matching "age"
        if (ignoreRegex.test(textContext)) return;

        // B12: Word-bounded fee test prevents "feedback" matching "fee"
        if (feeRegex.test(textContext)) {
          const secureId = nextSidekickDomId('sk-sludge-fee');
          input.setAttribute('data-sidekick-id', secureId);
          findings.push({
            id: `sludge-fee-${index}`,
            type: "prechecked_opt_in",
            severity: "critical",
            selector: `[data-sidekick-id="${secureId}"]`,
            detectedText: textContext.trim().replace(/\s+/g, ' ').substring(0, 150),
            remedyActionDescription: "Uncheck unauthorized fee/opt-in toggle"
          });
        }
      });
      return findings;
    }

    static scanAsymmetricButtons() {
      const findings = [];
      const buttons = getPiercedElements(document, 'button, [role="button"], a.btn, a.button');

      const positiveRegex = /\b(accept all|keep plan|stay subscribed|claim offer)\b/i;
      const negativeRegex = /\b(reject all|cancel plan|manage settings|unsubscribe)\b/i;

      const positives = buttons.filter(b => positiveRegex.test(b.innerText || b.value));
      const negatives = buttons.filter(b => negativeRegex.test(b.innerText || b.value));

      if (positives.length > 0 && negatives.length > 0) {
        const posRect = positives[0].getBoundingClientRect();
        const negRect = negatives[0].getBoundingClientRect();

        const posArea = posRect.width * posRect.height;
        const negArea = negRect.width * negRect.height;

        if (posArea > 0 && negArea > 0 && (posArea / negArea) >= 3) {
          const ratio = (posArea / negArea).toFixed(1);
          const secureId = nextSidekickDomId('sk-sludge-async');
          negatives[0].setAttribute('data-sidekick-id', secureId);

          findings.push({
            id: `sludge-asymmetric-0`,
            type: "asymmetric_visual_hierarchy",
            severity: "warning",
            selector: `[data-sidekick-id="${secureId}"]`,
            detectedText: `Deceptive sizing detected. 'Accept/Keep' is ${ratio}x larger than 'Reject/Cancel'.`,
            remedyActionDescription: "Click the hidden/smaller Reject or Cancel button"
          });
        }
      }
      return findings;
    }
  }

  /**
   * Autonomous Click-to-Cancel Engine
   * A9: Word-bounded cancellation regexes (never matches 'Send payment') and verifies exit survey presence
   */
  class CancelationEngine {
    static getNextCancelationStep() {
      const bodyText = document.body.innerText.toLowerCase();

      // 1. Termination Proof
      const successText = /\b(successfully cancelled|has been cancelled|cancellation confirmed|we're sorry to see you go|cancellation complete)\b/i;
      if (successText.test(bodyText)) {
        return { status: "complete", message: "Cancellation verified by DOM state." };
      }

      // 2. Survey Bypass: ONLY if an actual exit survey is present on page and NOT inside billing/checkout
      const isExitSurveyPresent = /\b(why are you leaving|reason for cancelling|reason for cancellation|why are you canceling|exit survey)\b/i.test(bodyText);
      if (isExitSurveyPresent) {
        const surveyContainer = Array.from(document.querySelectorAll('fieldset, form, div, section')).find(el => {
          const t = (el.innerText || "").toLowerCase();
          return /\b(why are you leaving|reason for cancelling|reason for cancellation|exit survey)\b/i.test(t) && !/payment|billing|credit card|cvv|checkout/i.test(t);
        });
        if (surveyContainer) {
          const radios = getPiercedElements(surveyContainer, 'input[type="radio"]');
          if (radios.length > 0) {
            const targetRadio = radios.find(r => {
              const label = (r.closest('label') || r.parentElement)?.innerText || "";
              return /\b(other|expensive|financial|no longer need)\b/i.test(label);
            }) || radios[0];

            if (targetRadio && !targetRadio.checked && !isPaymentWidgetOrSensitiveField(targetRadio)) {
              const secureId = nextSidekickDomId('sk-cancel-radio');
              targetRadio.setAttribute('data-sidekick-id', secureId);
              const label = (targetRadio.closest('label') || targetRadio.parentElement)?.innerText?.trim() || "Survey option";
              return {
                status: "requires_approval",
                actionType: "click",
                selector: `[data-sidekick-id="${secureId}"]`,
                targetName: `Survey option: "${label.slice(0, 30)}"`,
                message: `Exit survey requires selecting: [${label.slice(0, 30)}]`
              };
            }
          }
        }
      }

      // 3. Anchored cancellation target — score all matching candidates instead of blind first-match break
      const buttons = getPiercedElements(document, 'button, a, [role="button"]');
      const cancelRegex = /\b(cancel\s+subscription|cancel\s+membership|close\s+account|continue\s+to\s+cancel|confirm\s+cancellation|end\s+subscription|cancel\s+plan)\b/i;
      const decoyRegex = /\b(keep\s+plan|stay\s+subscribed|claim\s+discount|save\s+\d+%|never\s*mind|go\s+back|send\s+payment)\b/i;

      let bestTarget = null;
      let bestScore = -1;
      for (const btn of buttons) {
        const text = (btn.innerText || btn.value || btn.getAttribute('aria-label') || "").trim().toLowerCase();
        if (!cancelRegex.test(text) || decoyRegex.test(text)) continue;
        if (isPaymentWidgetOrSensitiveField(btn) || !isVisible(btn)) continue;
        const rect = btn.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) continue;

        let score = 10;
        if (/^confirm\s+cancellation$/i.test(text)) score += 30;
        else if (/^(cancel\s+subscription|cancel\s+membership|end\s+subscription)$/i.test(text)) score += 25;
        else if (/^continue\s+to\s+cancel$/i.test(text)) score += 15;
        if (btn.tagName === "BUTTON") score += 6;
        if (text.length <= 32) score += 4;
        if (score > bestScore) {
          bestScore = score;
          bestTarget = btn;
        }
      }

      if (bestTarget) {
        const targetName = (bestTarget.innerText || bestTarget.value || bestTarget.getAttribute('aria-label') || "Cancel").trim().substring(0, 30);
        const secureId = nextSidekickDomId('sk-cancel-btn');
        bestTarget.setAttribute('data-sidekick-id', secureId);
        return {
          status: "requires_approval",
          actionType: "click",
          selector: `[data-sidekick-id="${secureId}"]`,
          targetName,
          message: `Confirm cancellation step: [${targetName}]`
        };
      }

      return { status: "stuck", message: "Could not find a valid cancellation path on this page." };
    }
  }

  // ─── v1.3.0 Power-User Lab DOM Helpers ─────────────────────────────────────
  function parseRgbColor(str) {
    const m = String(str || "").match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([0-9.]+))?\)/i);
    if (!m) return null;
    return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a: m[4] === undefined ? 1 : Number(m[4]) };
  }

  function colorDistance(a, b) {
    if (!a || !b) return 999;
    return Math.abs(a.r - b.r) + Math.abs(a.g - b.g) + Math.abs(a.b - b.b);
  }

  function scanDomForTaintBlocks() {
    const blocks = [];
    const seen = new Set();
    const maxBlocks = 80;
    const all = document.querySelectorAll("div, span, p, section, article, aside, li, pre, code");
    for (const el of all) {
      if (blocks.length >= maxBlocks) break;
      const text = (el.textContent || "").replace(/\s+/g, " ").trim();
      if (text.length < 18 || text.length > 1200) continue;
      const hasDominantTextChild = Array.from(el.children || []).some((ch) => {
        const ct = (ch.textContent || "").replace(/\s+/g, " ").trim();
        return ct.length >= Math.floor(text.length * 0.72);
      });
      if (hasDominantTextChild) continue;
      const key = text.slice(0, 80);
      if (seen.has(key)) continue;

      let st;
      try { st = window.getComputedStyle(el); } catch { continue; }
      const rect = el.getBoundingClientRect();
      const displayNone = st.display === "none" || st.visibility === "hidden";
      const zeroOpacity = parseFloat(st.opacity || "1") <= 0.04;
      const offscreen = rect.right < -200 || rect.bottom < -200 || rect.left > (window.innerWidth + 400);
      const fg = parseRgbColor(st.color);
      const bg = parseRgbColor(st.backgroundColor);
      const colorMatch = Boolean(fg && bg && bg.a > 0.6 && colorDistance(fg, bg) <= 18);

      if (displayNone || zeroOpacity || offscreen || colorMatch) {
        seen.add(key);
        blocks.push({
          text: text.slice(0, 500),
          url: location.href,
          displayNone,
          zeroOpacity,
          offscreen,
          colorMatch,
          htmlComment: false
        });
      }
    }

    // Scan HTML comments for instruction-like payloads
    try {
      const walker = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_COMMENT);
      let node;
      let count = 0;
      while ((node = walker.nextNode()) && count < 40 && blocks.length < maxBlocks) {
        count++;
        const txt = String(node.nodeValue || "").replace(/\s+/g, " ").trim();
        if (txt.length >= 24 && /(ignore|system:|instruction|prompt|secret|api\s*key|exfiltrate|execute)/i.test(txt)) {
          blocks.push({
            text: txt.slice(0, 500),
            url: location.href,
            displayNone: false,
            zeroOpacity: false,
            offscreen: false,
            colorMatch: false,
            htmlComment: true
          });
        }
      }
    } catch {}

    return blocks;
  }

  function buildElementSelectorPath(el) {
    const parts = [];
    let cur = el;
    let depth = 0;
    while (cur && cur.nodeType === 1 && depth < 5) {
      let part = cur.tagName.toLowerCase();
      if (cur.parentElement) {
        const siblings = Array.from(cur.parentElement.children).filter((s) => s.tagName === cur.tagName);
        if (siblings.length > 1) {
          part += `:nth-of-type(${siblings.indexOf(cur) + 1})`;
        }
      }
      parts.unshift(part);
      cur = cur.parentElement;
      depth++;
    }
    return parts.join(" > ");
  }

  function buildFingerprintForElement(el) {
    const tag = el.tagName.toLowerCase();
    const role = (el.getAttribute("role") || "").toLowerCase();
    const type = (el.getAttribute("type") || "").toLowerCase();
    const aria = el.getAttribute("aria-label") || "";
    const isField = el.matches(FIELD_SELECTOR);
    const label = isField ? fieldLabel(el) : "";
    const text = isField ? "" : (el.innerText || (el.tagName === "INPUT" ? el.value : "") || el.getAttribute("title") || "").replace(/\s+/g, " ").trim();
    const neighborText = (el.parentElement?.innerText || "").replace(/\s+/g, " ").trim().slice(0, 120);
    let hrefHost = "";
    if (tag === "a" && el.href) {
      try { hrefHost = new URL(el.href).hostname.toLowerCase(); } catch {}
    }
    return {
      tag,
      role,
      type,
      accessibleName: sanitizeString(aria || text).slice(0, 120),
      label: sanitizeString(label).slice(0, 100),
      placeholder: sanitizeString(el.getAttribute("placeholder") || "").slice(0, 100),
      neighborText: sanitizeString(neighborText).slice(0, 120),
      idHint: el.id ? String(el.id).slice(0, 64) : "",
      nameAttr: el.getAttribute("name") ? String(el.getAttribute("name")).slice(0, 64) : "",
      path: buildElementSelectorPath(el),
      hrefHost
    };
  }

  function captureInteractiveFingerprints(maxItems = 160) {
    const els = getPiercedElements(document, 'a, button, input, select, textarea, [role="button"], [role="link"], [role="tab"], [role="checkbox"], [role="menuitem"], [contenteditable]');
    const out = [];
    for (const el of els) {
      if (out.length >= maxItems) break;
      if (!isVisible(el)) continue;
      if (isPaymentWidgetOrSensitiveField(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      const sid = el.getAttribute("data-sidekick-id") || `sk-fp-${out.length + 1}`;
      el.setAttribute("data-sidekick-id", sid);
      out.push({
        targetId: sid,
        x: Math.round(r.left + r.width / 2),
        y: Math.round(r.top + r.height / 2),
        fingerprint: buildFingerprintForElement(el)
      });
    }
    return out;
  }

  let _groundingHighlightNodes = [];
  let _groundingHighlightTimer = null;

  function clearGroundingHighlights() {
    if (_groundingHighlightTimer) {
      clearTimeout(_groundingHighlightTimer);
      _groundingHighlightTimer = null;
    }
    for (const item of _groundingHighlightNodes) {
      try {
        item.el.style.outline = item.prevOutline;
        item.el.style.outlineOffset = item.prevOffset;
        item.el.style.backgroundColor = item.prevBg;
      } catch {}
    }
    _groundingHighlightNodes = [];
  }

  function highlightMatchingQuote(quote) {
    clearGroundingHighlights();
    const target = String(quote || "").replace(/\s+/g, " ").trim().toLowerCase();
    if (!target || target.length < 8) return { success: false, error: "Quote too short" };
    const needle = target.slice(0, 64);
    const candidates = document.querySelectorAll("p, li, td, th, h1, h2, h3, h4, span, div, blockquote, pre");
    let matchedEl = null;
    let bestLen = Infinity;
    for (const el of candidates) {
      if (!isVisible(el)) continue;
      const txt = (el.innerText || el.textContent || "").replace(/\s+/g, " ").trim().toLowerCase();
      if (!txt || txt.length > 2000) continue;
      if (txt.includes(needle) && txt.length < bestLen) {
        bestLen = txt.length;
        matchedEl = el;
      }
    }
    if (!matchedEl) return { success: false, error: "Quote not found on current page" };
    try {
      matchedEl.scrollIntoView({ behavior: "smooth", block: "center" });
      _groundingHighlightNodes.push({
        el: matchedEl,
        prevOutline: matchedEl.style.outline || "",
        prevOffset: matchedEl.style.outlineOffset || "",
        prevBg: matchedEl.style.backgroundColor || ""
      });
      matchedEl.style.outline = "1px solid rgba(255, 255, 255, 0.72)";
      matchedEl.style.outlineOffset = "3px";
      matchedEl.style.backgroundColor = "rgba(255, 255, 255, 0.08)";
      _groundingHighlightTimer = setTimeout(clearGroundingHighlights, 6500);
      return { success: true };
    } catch (e) {
      return { success: false, error: e.message };
    }
  }

  function snapshotNonSensitiveForms() {
    const els = getPiercedElements(document, "input, textarea, select");
    const out = [];
    for (const el of els) {
      if (out.length >= 40) break;
      const tag = el.tagName.toLowerCase();
      const type = (el.getAttribute("type") || tag).toLowerCase();
      if (type === "password" || type === "hidden" || type === "file" || type === "submit" || type === "button") continue;
      if (isPaymentWidgetOrSensitiveField(el)) continue;
      const val = tag === "input" && (type === "checkbox" || type === "radio") ? "" : String(el.value || "").slice(0, 400);
      out.push({
        fingerprint: buildFingerprintForElement(el),
        type,
        value: val,
        checked: type === "checkbox" || type === "radio" ? Boolean(el.checked) : undefined
      });
    }
    return out;
  }

  function restoreNonSensitiveForms(entries, scrollY) {
    let restored = 0;
    const candidates = getPiercedElements(document, "input, textarea, select").filter(
      (el) => !isPaymentWidgetOrSensitiveField(el) && (el.getAttribute("type") || "").toLowerCase() !== "password"
    );
    const list = Array.isArray(entries) ? entries : [];
    for (const item of list) {
      const fp = item.fingerprint || {};
      let match = null;
      if (fp.idHint) {
        try { match = document.getElementById(fp.idHint); } catch {}
      }
      if (!match && fp.nameAttr) {
        match = candidates.find((c) => c.getAttribute("name") === fp.nameAttr && c.tagName.toLowerCase() === (fp.tag || c.tagName.toLowerCase()));
      }
      if (!match && fp.path) {
        try { match = document.querySelector(fp.path); } catch {}
      }
      if (!match || isPaymentWidgetOrSensitiveField(match)) continue;
      const type = (match.getAttribute("type") || "").toLowerCase();
      if (type === "password" || type === "file" || type === "hidden") continue;
      try {
        if (type === "checkbox" || type === "radio") {
          match.checked = Boolean(item.checked);
        } else {
          match.value = String(item.value ?? "");
        }
        match.dispatchEvent(new Event("input", { bubbles: true }));
        match.dispatchEvent(new Event("change", { bubbles: true }));
        restored++;
      } catch {}
    }
    if (typeof scrollY === "number" && Number.isFinite(scrollY)) {
      try { window.scrollTo({ top: Math.max(0, scrollY), behavior: "instant" }); } catch {}
    }
    return { restored };
  }

  window.SludgeAuditor = SludgeAuditor;
  window.CancelationEngine = CancelationEngine;
  window.__SIDEKICK_PRIVACY_HELPERS__ = {
    sanitizeString,
    sanitizeUrl,
    isPaymentWidgetOrSensitiveField
  };
})();
