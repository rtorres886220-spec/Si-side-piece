/**
 * Sidekick - Chrome Side Panel Controller (Manifest V3)
 * Dumb UI Client for Background Autonomous Browser Agent
 * 
 * Features:
 * 1. Decoupled Dumb UI - All thinking & multi-agent execution runs in background.js
 * 2. CPU Throttling Optimizer - Pauses WebGL & CSS animations during active AI thinking/CDP
 * 3. Session Persistence - Reconnects instantly to running agent state on open
 * 4. Human-In-The-Loop Safety Gate - Interactive approval for consequential actions
 * 5. Strict MV3 Compliance - Zero eval(), zero new Function()
 */

// Fallback chrome mock for web preview environment
if (typeof chrome === "undefined" || !chrome.runtime) {
  const mockStorageStore = new Map();
  window.chrome = {
    runtime: {
      connect: () => ({ onMessage: { addListener: () => {} }, onDisconnect: { addListener: () => {} }, postMessage: () => {} }),
      onMessage: { addListener: () => {} },
      sendMessage: (msg, cb) => {
        if (msg?.type === "START_AGENT_LOOP") {
          const key = mockStorageStore.get("gemini_sidekick_api_key") || (typeof localStorage !== "undefined" ? localStorage.getItem("gemini_sidekick_api_key") : null);
          if (!key) {
            if (cb) cb({
              success: false,
              error: "CONFIG_ERROR: No Gemini API Key configured. Please set your API key in System Doctor [🩺] or Settings [⚙].",
              issue: "MISSING_KEY"
            });
            return;
          }
        }
        if (msg?.type === "LAB_SETTINGS_GET") {
          if (cb) cb({ success: true, settings: { autoGround: false, dryRun: false, firewallStrictness: "quarantine", excludedBuckets: [], pinnedExcerpts: [] } });
          return;
        }
        if (msg?.type === "LAB_SETTINGS_SAVE") {
          if (cb) cb({ success: true, settings: msg.patch || {} });
          return;
        }
        if (msg?.type === "LAB_MACROS_GET") {
          if (cb) cb({ success: true, macros: [], lastTraceCount: 0 });
          return;
        }
        if (msg?.type === "LAB_EVALS_GET") {
          if (cb) cb({ success: true, cases: [], runs: [] });
          return;
        }
        if (msg?.type === "LAB_CHECKPOINTS_GET") {
          if (cb) cb({ success: true, checkpoints: [] });
          return;
        }
        if (msg?.type === "LAB_FIREWALL_GET") {
          if (cb) cb({ success: true, entries: [] });
          return;
        }
        if (msg?.type === "LAB_CONTEXT_BUDGET") {
          if (cb) cb({ success: true, frame: { totalEstTokens: 0, limitEstTokens: 16000, overBudget: false, pinnedExcerpts: [], buckets: [] } });
          return;
        }
        if (cb) cb({ success: true, state: null });
      },
      id: "mock-sidekick-id"
    },
    storage: {
      local: {
        get: (keys, cb) => {
          const res = {};
          const keyList = Array.isArray(keys) ? keys : (typeof keys === "string" ? [keys] : Object.keys(keys || {}));
          keyList.forEach((k) => { res[k] = mockStorageStore.get(k) || (typeof localStorage !== "undefined" ? localStorage.getItem(k) : null); });
          if (cb) cb(res);
          return Promise.resolve(res);
        },
        set: (items, cb) => {
          Object.entries(items || {}).forEach(([k, v]) => {
            mockStorageStore.set(k, v);
            if (typeof localStorage !== "undefined") localStorage.setItem(k, String(v));
          });
          if (cb) cb();
          return Promise.resolve();
        },
        remove: (keys, cb) => {
          (Array.isArray(keys) ? keys : [keys]).forEach((k) => {
            mockStorageStore.delete(k);
            if (typeof localStorage !== "undefined") localStorage.removeItem(k);
          });
          if (cb) cb();
          return Promise.resolve();
        }
      },
      session: {
        get: (_k, cb) => { if (cb) cb({}); return Promise.resolve({}); },
        set: (_items, cb) => { if (cb) cb(); return Promise.resolve(); },
        onChanged: { addListener: () => {} }
      }
    },
    tabs: {
      query: (_q, cb) => {
        const dummyTab = [{ id: 1, title: "Google", url: "https://www.google.com" }];
        if (cb) cb(dummyTab);
        return Promise.resolve(dummyTab);
      },
      create: (opts, cb) => {
        const tab = { id: 2, title: "New Tab", url: opts.url || "about:blank" };
        if (cb) cb(tab);
        return Promise.resolve(tab);
      },
      update: (_id, _opts, cb) => { if (cb) cb({}); return Promise.resolve({}); },
      sendMessage: (_tabId, msg, _opts, cb) => {
        const callback = typeof _opts === "function" ? _opts : cb;
        if (msg?.action === "PING") {
          if (callback) callback({ status: "PONG", version: "1.3.0" });
        } else if (callback) {
          callback({ success: true });
        }
        return Promise.resolve({ status: "PONG" });
      },
      onActivated: { addListener: () => {} },
      onUpdated: { addListener: () => {} }
    },
    scripting: {
      executeScript: () => Promise.resolve([])
    },
    debugger: {
      attach: (_t, _v, cb) => { if (cb) cb(); },
      detach: (_t, cb) => { if (cb) cb(); }
    }
  };
}

// Storage Keys
const STORAGE_KEY_API_KEY = "gemini_sidekick_api_key";
const STORAGE_KEY_MODEL = "gemini_sidekick_model";
const STORAGE_KEY_SESSIONS = "gemini_sidekick_sessions";
const STORAGE_KEY_CONVERSATIONS = "sidekickConversations";
const STORAGE_KEY_ACTIVE_CONV = "sidekickActiveConversationId";
const STORAGE_KEY_PROXY_URL = "gemini_sidekick_proxy_url";
const STORAGE_KEY_PROXY_SECRET = "gemini_sidekick_proxy_secret";
const STORAGE_KEY_KEY_VALIDATION = "sidekickApiKeyValidation";
const STORAGE_KEY_CUSTOM_TITLE = "sidekickCustomTitle";

function coreHelper() {
  return (typeof globalThis !== "undefined" && globalThis.SidekickCore) ? globalThis.SidekickCore : null;
}

function normalizeProxy(raw) {
  const core = coreHelper();
  if (core && typeof core.normalizeProxyUrl === "function") {
    return core.normalizeProxyUrl(raw);
  }
  const trimmed = String(raw || "").trim().replace(/\/+$/, "");
  return { ok: true, url: trimmed, empty: !trimmed };
}

function cacheKeyValidation(apiKey, valid, extra = {}) {
  const core = coreHelper();
  const fp = core && typeof core.fingerprintApiKey === "function" ? core.fingerprintApiKey(apiKey) : "";
  if (!fp) return Promise.resolve();
  const isOk = Boolean(valid);
  const { error, ...rest } = extra || {};
  return chrome.storage.local.set({
    [STORAGE_KEY_KEY_VALIDATION]: {
      keyFingerprint: fp,
      ok: isOk,
      valid: isOk,
      model: DEFAULT_MODEL,
      checkedAt: Date.now(),
      ...(error ? { message: error } : {}),
      ...rest
    }
  }).catch(() => {});
}

// Current Model (Single-model policy: gemini-3.5-flash-lite only)
const DEFAULT_MODEL = "gemini-3.5-flash-lite";

const VERIFY_ERROR_CATEGORIES = {
  AUTH_INVALID: "AUTH_INVALID",
  TIMEOUT: "TIMEOUT",
  NETWORK_ERROR: "NETWORK_ERROR",
  QUOTA_EXCEEDED: "QUOTA_EXCEEDED",
  MODEL_UNAVAILABLE: "MODEL_UNAVAILABLE",
  ABORTED: "ABORTED",
  UNKNOWN: "UNKNOWN"
};

function sanitizeKeyFromError(errorText) {
  if (!errorText) return "";
  return String(errorText).replace(/AIza[0-9A-Za-z_\-]+/g, "[REDACTED_API_KEY]");
}

let state = {
  apiKey: "",
  model: DEFAULT_MODEL
};

async function verifyApiKey(apiKey, modelName = DEFAULT_MODEL, externalSignal = null) {
  if (!apiKey || typeof apiKey !== 'string' || apiKey.trim() === '') {
    return { valid: false, category: VERIFY_ERROR_CATEGORIES.AUTH_INVALID, error: "API key cannot be empty" };
  }

  const targetModel = String(modelName || DEFAULT_MODEL).trim() || DEFAULT_MODEL;
  const models = targetModel === DEFAULT_MODEL ? [DEFAULT_MODEL] : [targetModel, DEFAULT_MODEL];
  let lastError = null;
  let lastCategory = VERIFY_ERROR_CATEGORIES.UNKNOWN;

  for (const m of models) {
    const controller = new AbortController();
    let signal = controller.signal;
    let cleanupAbortListeners = () => {};

    if (externalSignal) {
      if (externalSignal.aborted) {
        return { valid: false, category: VERIFY_ERROR_CATEGORIES.ABORTED, error: "Request aborted" };
      }
      const combinedController = new AbortController();
      const onExternalAbort = () => combinedController.abort(externalSignal.reason);
      const onTimeoutAbort = () => combinedController.abort(controller.signal.reason);
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
      controller.signal.addEventListener('abort', onTimeoutAbort, { once: true });
      cleanupAbortListeners = () => {
        externalSignal.removeEventListener('abort', onExternalAbort);
        controller.signal.removeEventListener('abort', onTimeoutAbort);
      };
      signal = combinedController.signal;
    }

    const timeoutId = setTimeout(() => {
      controller.abort(new DOMException('Request timed out', 'TimeoutError'));
    }, 15000);

    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`;
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'x-goog-api-key': apiKey,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          contents: [{ parts: [{ text: 'hi' }] }]
        }),
        signal
      });
      clearTimeout(timeoutId);

      if (res.ok) {
        const data = await res.json();
        if (data && (data.candidates || data.text)) {
          return { valid: true, model: m };
        }
      }

      const status = res.status;
      let errorBody = {};
      try {
        errorBody = await res.json();
      } catch {}

      const errMessage = errorBody.error?.message || `HTTP error ${status}`;
      const reason = errorBody.error?.details?.[0]?.reason || errorBody.error?.status || '';

      if (status === 400 || status === 401 || status === 403 || reason === 'API_KEY_INVALID' || errMessage.toLowerCase().includes('api key') || errMessage.toLowerCase().includes('api_key_invalid')) {
        return { valid: false, category: VERIFY_ERROR_CATEGORIES.AUTH_INVALID, error: sanitizeKeyFromError(`Invalid Gemini API key: ${errMessage}`) };
      }
      if (status === 429 || reason === 'RESOURCE_EXHAUSTED' || errMessage.toLowerCase().includes('quota') || errMessage.toLowerCase().includes('exhausted')) {
        return { valid: false, category: VERIFY_ERROR_CATEGORIES.QUOTA_EXCEEDED, error: sanitizeKeyFromError(`Quota exceeded: ${errMessage}`) };
      }
      if (status === 404 || reason === 'NOT_FOUND' || errMessage.toLowerCase().includes('not found')) {
        lastCategory = VERIFY_ERROR_CATEGORIES.MODEL_UNAVAILABLE;
        lastError = sanitizeKeyFromError(`Model ${m} not found: ${errMessage}`);
        continue;
      }

      return { valid: false, category: VERIFY_ERROR_CATEGORIES.UNKNOWN, error: sanitizeKeyFromError(errMessage) };

    } catch (err) {
      clearTimeout(timeoutId);
      if (err.name === 'AbortError' || (externalSignal && externalSignal.aborted)) {
        return { valid: false, category: VERIFY_ERROR_CATEGORIES.ABORTED, error: "Request aborted" };
      }
      if (err.name === 'TimeoutError' || (err.message && err.message.toLowerCase().includes('timeout'))) {
        return { valid: false, category: VERIFY_ERROR_CATEGORIES.TIMEOUT, error: sanitizeKeyFromError(`Request timed out: ${err.message}`) };
      }
      return { valid: false, category: VERIFY_ERROR_CATEGORIES.NETWORK_ERROR, error: sanitizeKeyFromError(`Network connection failed: ${err.message}`) };
    } finally {
      clearTimeout(timeoutId);
      cleanupAbortListeners();
    }
  }

  return { valid: false, category: lastCategory || VERIFY_ERROR_CATEGORIES.MODEL_UNAVAILABLE, error: lastError || "All models unavailable" };
}

(function () {
  // DOM Element References
  const panel = document.getElementById("sidekickPanel");
  const threadContainer = document.getElementById("threadContainer");
  const emptyState = document.getElementById("emptyState");
  const messagesList = document.getElementById("messagesList");
  const promptInput = document.getElementById("promptInput");
  const chatForm = document.getElementById("chatForm");
  const sendBtn = document.getElementById("sendBtn");
  const sendIconSvg = document.getElementById("sendIconSvg");
  const stopIconSquare = document.getElementById("stopIconSquare");
  const emergencyStopBtn = document.getElementById("emergencyStopBtn");
  const resumePausedBtn = document.getElementById("resumePausedBtn");

  // Safety Gate Modal Elements
  const safetyModal = document.getElementById("safetyModal");
  const safetyStepBadge = document.getElementById("safetyStepBadge");
  const safetyActionDesc = document.getElementById("safetyActionDesc");
  const approveActionBtn = document.getElementById("approveActionBtn");
  const denyActionBtn = document.getElementById("denyActionBtn");

  // Drawers & Modals
  const settingsDrawer = document.getElementById("settingsDrawer");
  const settingsBtn = document.getElementById("settingsBtn");
  const closeSettingsBtn = document.getElementById("closeSettingsBtn");
  const saveSettingsBtn = document.getElementById("saveSettingsBtn");
  const saveStatus = document.getElementById("saveStatus");
  const apiKeyInput = document.getElementById("apiKeyInput");
  const proxyUrlInput = document.getElementById("proxyUrlInput");
  const proxySecretInput = document.getElementById("proxySecretInput");
  const modelSelect = document.getElementById("modelSelect");
  const composerBox = document.getElementById("composerBox");
  const toggleKeyVisibilityBtn = document.getElementById("toggleKeyVisibilityBtn");

  const historyDrawer = document.getElementById("historyDrawer");
  const historyBtn = document.getElementById("historyBtn");
  const closeHistoryBtn = document.getElementById("closeHistoryBtn");
  const historyList = document.getElementById("historyList");
  const clearAllHistoryBtn = document.getElementById("clearAllHistoryBtn");

  const newChatBtn = document.getElementById("newChatBtn");
  const helpBtn = document.getElementById("helpBtn");
  const helpModal = document.getElementById("helpModal");
  const closeHelpModalBtn = document.getElementById("closeHelpModalBtn");
  const helpSearchInput = document.getElementById("helpSearchInput");
  const helpModalList = document.getElementById("helpModalList");
  const auditModal = document.getElementById("auditModal");
  const closeAuditModalBtn = document.getElementById("closeAuditModalBtn");
  const auditModalBody = document.getElementById("auditModalBody");

  // Tab Groups Bar
  const tabGroupBar = document.getElementById("tabGroupBar");
  const groupBadgeBtn = document.getElementById("groupBadgeBtn");
  const groupTitleLabel = document.getElementById("groupTitleLabel");
  const groupTabCount = document.getElementById("groupTabCount");
  const newGroupTabBtn = document.getElementById("newGroupTabBtn");
  const tabGroupDrawer = document.getElementById("tabGroupDrawer");
  const closeGroupDrawerBtn = document.getElementById("closeGroupDrawerBtn");
  const isolationToggle = document.getElementById("isolationToggle");
  const isolationWarningBanner = document.getElementById("isolationWarningBanner");

  // Slash Menu
  const slashMenu = document.getElementById("slashMenu");
  const slashList = document.getElementById("slashList");
  const toggleSlashBtn = document.getElementById("toggleSlashBtn");

  // Toast
  const toastNotification = document.getElementById("toastNotification");

  // Preflight Banner & Doctor Elements
  const preflightAlertBanner = document.getElementById("preflightAlertBanner");
  const preflightBannerText = document.getElementById("preflightBannerText");
  const preflightActionBtn = document.getElementById("preflightActionBtn");
  const preflightDoctorBtn = document.getElementById("preflightDoctorBtn");

  const doctorBtn = document.getElementById("doctorBtn");
  const doctorBadgeDot = document.getElementById("doctorBadgeDot");
  const doctorDrawer = document.getElementById("doctorDrawer");
  const closeDoctorBtn = document.getElementById("closeDoctorBtn");
  const doctorOverallBadge = document.getElementById("doctorOverallBadge");
  const doctorSummaryHeadline = document.getElementById("doctorSummaryHeadline");
  const doctorSummarySub = document.getElementById("doctorSummarySub");
  const doctorChecksList = document.getElementById("doctorChecksList");
  const doctorAutoFixBtn = document.getElementById("doctorAutoFixBtn");
  const doctorRunTestBtn = document.getElementById("doctorRunTestBtn");
  const doctorQuickKeySection = document.getElementById("doctorQuickKeySection");
  const doctorKeyInput = document.getElementById("doctorKeyInput");
  const doctorSaveKeyBtn = document.getElementById("doctorSaveKeyBtn");

  // Onboarding, Selection Quote, Speech & Wordmark Rename Elements
  const onboardingCard = document.getElementById("onboardingCard");
  const onboardingKeyInput = document.getElementById("onboardingKeyInput");
  const onboardingSaveBtn = document.getElementById("onboardingSaveBtn");
  const onboardingStatus = document.getElementById("onboardingStatus");

  const selectionBanner = document.getElementById("selectionBanner");
  const pausedQuestionStrip = document.getElementById("pausedQuestionStrip");
  const pausedQuestionText = document.getElementById("pausedQuestionText");
  const pausedQuestionOptions = document.getElementById("pausedQuestionOptions");
  const skipPausedStepBtn = document.getElementById("skipPausedStepBtn");

  function sendAgentReply(answerText, skipped = false) {
    chrome.runtime.sendMessage({ type: "REPLY_TO_AGENT", answer: answerText, skipped: Boolean(skipped) }, (res) => {
      if (chrome.runtime.lastError || !res?.success) {
        showToast(chrome.runtime.lastError?.message || res?.error || "Could not deliver reply. Please try again.");
        return;
      }
      if (pausedQuestionStrip) pausedQuestionStrip.classList.add("hidden");
      if (res?.state) renderAgentState(res.state);
    });
  }

  if (skipPausedStepBtn) {
    skipPausedStepBtn.addEventListener("click", () => {
      appendUserMessage("Skip this step");
      sendAgentReply("", true);
    });
  }
  const selectionQuoteText = document.getElementById("selectionQuoteText");
  const clearSelectionBtn = document.getElementById("clearSelectionBtn");

  const speechBar = document.getElementById("speechBar");
  const stopSpeechBtn = document.getElementById("stopSpeechBtn");

  const wordmarkWrapper = document.getElementById("wordmarkWrapper");
  const renameInput = document.getElementById("renameInput");
  const defaultWordmarkHtml = wordmarkWrapper ? wordmarkWrapper.innerHTML : "";

  let activePreflightReport = null;
  let activeSelectedQuote = "";
  let dismissedQuoteText = "";
  let msgSeqCounter = 0;

  // Local State
  let currentAgentState = null;
  let isLocalRequestBusy = false;
  let isThrottlingActive = false;
  let lastHandledTerminalKey = "";
  let savedProxyUrl = "";

  function setSendBusy(active) {
    const busy = Boolean(active);
    if (panel) {
      panel.classList.toggle("busy", busy);
      panel.dataset.busy = busy ? "true" : "false";
    }
    if (composerBox) {
      composerBox.dataset.active = busy ? "true" : "false";
    }
    if (sendBtn) {
      sendBtn.classList.toggle("busy-pulse", busy);
      sendBtn.dataset.busy = busy ? "true" : "false";
      sendBtn.setAttribute("aria-label", busy ? "Processing (click to stop)" : "Send");
      sendBtn.title = busy ? "Processing… (Click to stop)" : "Send";
    }
    if (sendIconSvg) sendIconSvg.classList.toggle("hidden", busy);
    if (stopIconSquare) stopIconSquare.classList.toggle("hidden", !busy);
  }

  if (resumePausedBtn) {
    resumePausedBtn.addEventListener("click", () => {
      chrome.runtime.sendMessage({ type: "RESUME_AGENT_LOOP" }, (res) => {
        if (res?.state) renderAgentState(res.state);
        else if (res?.error) showToast(res.error);
      });
    });
  }

  // ==========================================================================
  // 1. KEEP-ALIVE PORT CONNECTION (pings only while agent is actively running)
  // ==========================================================================
  let bgPort = null;
  let bgPingInterval = null;
  let bgReconnectTimer = null;

  function isAgentActivelyRunning(st = currentAgentState) {
    return Boolean(st && (st.status === "RUNNING" || st.status === "PAUSED_429"));
  }

  function syncKeepAlivePing() {
    if (isAgentActivelyRunning() && bgPort) {
      if (!bgPingInterval) {
        bgPingInterval = setInterval(() => {
          if (bgPort && isAgentActivelyRunning()) {
            try { bgPort.postMessage({ type: "PING" }); } catch {}
          } else {
            clearInterval(bgPingInterval);
            bgPingInterval = null;
          }
        }, 15000);
      }
    } else if (bgPingInterval) {
      clearInterval(bgPingInterval);
      bgPingInterval = null;
    }
  }

  function connectBackgroundPort() {
    try {
      if (bgReconnectTimer) {
        clearTimeout(bgReconnectTimer);
        bgReconnectTimer = null;
      }
      bgPort = chrome.runtime.connect({ name: "sidekick-sidepanel" });
      bgPort.onDisconnect.addListener(() => {
        bgPort = null;
        if (bgPingInterval) {
          clearInterval(bgPingInterval);
          bgPingInterval = null;
        }
        if (isAgentActivelyRunning()) {
          bgReconnectTimer = setTimeout(connectBackgroundPort, 2000);
        }
      });
      syncKeepAlivePing();
    } catch {}
  }
  connectBackgroundPort();

  // ==========================================================================
  // 2. CPU THROTTLING CONTROLLER
  // ==========================================================================
  function setCpuThrottling(active) {
    if (isThrottlingActive === active) return;
    isThrottlingActive = active;

    if (active) {
      document.body.classList.add("ai-active-throttling");
      if (panel) panel.classList.add("ai-active-throttling");
    } else {
      document.body.classList.remove("ai-active-throttling");
      if (panel) panel.classList.remove("ai-active-throttling");
    }
  }

  // ==========================================================================
  // 3. UI RENDERING: AGENT STATE & TASK LEDGER
  // ==========================================================================
  function renderAgentState(state) {
    if (!state) return;
    currentAgentState = state;
    syncKeepAlivePing();

    const isRunning = state.status === "RUNNING";
    const isPaused429 = state.status === "PAUSED_429";
    const isWaitingApproval = state.status === "WAITING_APPROVAL";
    const isPausedForUser = state.status === "PAUSED_FOR_USER";
    const isActive = isRunning || isPaused429 || isWaitingApproval;

    if (isActive && !bgPort) {
      connectBackgroundPort();
    }

    // Apply CPU Throttling
    setCpuThrottling(isActive);

    // Active processing is shown strictly through the send button ECG pulse (no popup ledger box)
    if (isActive || isPausedForUser) {
      if (emptyState) emptyState.classList.add("hidden");
      if (emergencyStopBtn) emergencyStopBtn.classList.toggle("hidden", !isActive);
      if (resumePausedBtn) resumePausedBtn.classList.toggle("hidden", !isPausedForUser);
      setSendBusy(isActive);
    } else {
      if (emergencyStopBtn) emergencyStopBtn.classList.add("hidden");
      if (resumePausedBtn) resumePausedBtn.classList.add("hidden");
      setSendBusy(isLocalRequestBusy);
    }

    // Surface paused question strictly via minimal hairline strip above existing composer
    if (pausedQuestionStrip && pausedQuestionText && pausedQuestionOptions) {
      const pq = isPausedForUser ? state.pendingQuestion : null;
      const questionStr = pq?.question || (isPausedForUser ? state.pauseReason : "");
      if (isPausedForUser && questionStr) {
        pausedQuestionText.textContent = questionStr;
        pausedQuestionOptions.innerHTML = "";
        const opts = Array.isArray(pq?.options) ? pq.options : [];
        if (opts.length > 0) {
          opts.forEach((opt) => {
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "paused-option-link";
            btn.textContent = String(opt);
            btn.addEventListener("click", () => {
              const isSkip = /^skip/i.test(String(opt));
              appendUserMessage(String(opt));
              sendAgentReply(String(opt), isSkip);
            });
            pausedQuestionOptions.appendChild(btn);
          });
          pausedQuestionOptions.classList.remove("hidden");
        } else {
          pausedQuestionOptions.classList.add("hidden");
        }
        pausedQuestionStrip.classList.remove("hidden");
      } else {
        pausedQuestionStrip.classList.add("hidden");
      }
    }

    // Surface rate-limit notice quietly via toast
    if (isPaused429 && state.rateLimitNotice) {
      showToast(state.rateLimitNotice);
    }

    // Consequential Safety Gate Modal (rich real-target details)
    if (safetyModal) {
      if (isWaitingApproval && state.pendingApproval) {
        safetyModal.classList.remove("hidden");
        if (safetyStepBadge) safetyStepBadge.textContent = `Step ${state.currentStep || 1}`;
        if (safetyActionDesc) {
          const app = state.pendingApproval;
          const details = [];
          details.push(`Action: ${app.actionType || "ACTION"}`);
          if (app.targetLabel) details.push(`Target: "${app.targetLabel}" (${app.targetId || ""})`);
          else if (app.targetId) details.push(`Target: ${app.targetId}`);
          if (app.domain) details.push(`Site: ${app.domain}`);
          if (app.textToType) details.push(`Text to type: "${String(app.textToType).slice(0, 120)}"${app.pressEnter ? " [+ Enter]" : ""}`);
          if (app.reason) details.push(`Reason: ${app.reason}`);
          safetyActionDesc.textContent = details.join(" · ");
        }
      } else {
        safetyModal.classList.add("hidden");
      }
    }

    // Run-scoped unique terminal message key so later tasks on the same step number never drop
    const runScope = state.runId || state.startTime || Date.now();
    if (state.status === "COMPLETED" && state.resultSummary) {
      const termKey = `COMPLETED_${runScope}_${state.currentStep || 0}`;
      if (lastHandledTerminalKey !== termKey) {
        lastHandledTerminalKey = termKey;
        const rawSummary = String(state.resultSummary);
        const splitIdx = rawSummary.indexOf("\n\nCould not confirm:");
        const mainText = splitIdx >= 0 ? rawSummary.slice(0, splitIdx) : rawSummary;
        const unconfirmedText = splitIdx >= 0 ? rawSummary.slice(splitIdx + 2) : "";
        const msgNode = appendAssistantMessage(mainText, `${runScope}_${state.currentStep || 999}_done`);
        if (unconfirmedText) {
          const bubble = msgNode?.querySelector(".assistant-bubble");
          if (bubble) {
            const note = document.createElement("div");
            note.className = "assistant-unconfirmed-note";
            note.textContent = unconfirmedText;
            bubble.appendChild(note);
          }
        }
      }
    } else if (state.status === "ERROR" && state.error) {
      const termKey = `ERROR_${runScope}_${state.currentStep || 0}_${state.error}`;
      if (lastHandledTerminalKey !== termKey) {
        lastHandledTerminalKey = termKey;
        const err = state.error;
        const errCode = state.errorCode || "";
        const isRateLimited = errCode === "RATE_LIMITED" || /RATE_LIMITED|429/i.test(err);
        const isProxyErr = !isRateLimited && (errCode.startsWith("PROXY_") || /proxy/i.test(err));
        if (isRateLimited) {
          appendDiagnosticCard(
            "Rate Limit Reached",
            err,
            "Open Doctor",
            () => openDoctorDrawer(),
            true
          );
        } else if (isProxyErr) {
          appendDiagnosticCard(
            "Server Proxy Error",
            err,
            "Open Settings",
            () => handleDoctorAction("OPEN_SETTINGS_KEY")
          );
        } else if (err.includes("CONFIG_ERROR") || err.includes("Gemini API Key") || errCode === "MISSING_KEY" || errCode === "INVALID_KEY") {
          appendDiagnosticCard(
            errCode === "INVALID_KEY" ? "Gemini API Key Rejected" : "Gemini API Key Missing",
            err,
            "Configure API Key",
            () => handleDoctorAction("OPEN_SETTINGS_KEY")
          );
        } else if (errCode === "MODEL_UNAVAILABLE") {
          appendDiagnosticCard(
            "Model Unavailable",
            err,
            "Open Doctor",
            () => openDoctorDrawer()
          );
        } else if (err.includes("SECURITY_RESTRICTION") || err.includes("Security Exception") || err.includes("internal browser pages") || err.includes("Web Store") || err.includes("PDF viewer")) {
          appendDiagnosticCard(
            "Target Webpage Inaccessible",
            err,
            "Open Test Webpage (Wikipedia)",
            () => handleDoctorAction("OPEN_TEST_PAGE")
          );
        } else {
          appendAssistantMessage(`Error: ${state.error}`, `${runScope}_${state.currentStep || 999}_err`, true);
        }
      }
    } else if (state.status === "RUNNING") {
      lastHandledTerminalKey = "";
    }
  }

  // ==========================================================================
  // 4. MESSAGE BUBBLES & MULTI-SESSION CHAT HISTORY
  // ==========================================================================
  let conversations = [];
  let activeConversationId = null;

  function makeSession(title = "New conversation") {
    const core = coreHelper();
    if (core && typeof core.createConversationSession === "function") {
      return core.createConversationSession(title);
    }
    const now = Date.now();
    return {
      id: `conv_${now}_${Math.random().toString(36).slice(2, 8)}`,
      title: String(title || "New conversation").slice(0, 60),
      createdAt: now,
      updatedAt: now,
      messages: []
    };
  }

  function getActiveConversation(createIfMissing = false) {
    let conv = conversations.find((c) => c.id === activeConversationId);
    if (!conv && createIfMissing) {
      conv = makeSession("New conversation");
      conversations.push(conv);
      activeConversationId = conv.id;
    }
    return conv || null;
  }

  function persistChatHistory() {
    try {
      const trimmed = conversations
        .filter((c) => c && Array.isArray(c.messages) && c.messages.length > 0)
        .slice(-30)
        .map((c) => ({ ...c, messages: c.messages.slice(-80) }));
      chrome.storage.local.set({
        [STORAGE_KEY_CONVERSATIONS]: trimmed,
        [STORAGE_KEY_ACTIVE_CONV]: activeConversationId || ""
      }).catch(() => {});
    } catch {}
  }

  function renderConversationMessages(conv) {
    if (!messagesList) return;
    messagesList.innerHTML = "";
    if (!conv || !Array.isArray(conv.messages) || conv.messages.length === 0) {
      if (emptyState) emptyState.classList.remove("hidden");
      syncOnboardingVisibility();
      return;
    }
    if (emptyState) emptyState.classList.add("hidden");
    conv.messages.forEach((entry, idx) => {
      if (entry.role === "user") {
        appendUserMessage(entry.text, true);
      } else {
        appendAssistantMessage(entry.text, entry.msgId || `hist_${conv.id}_${idx}_${entry.ts || idx}`, Boolean(entry.isError), true, { citations: entry.citations || null });
      }
    });
  }

  function renderHistoryList() {
    if (!historyList) return;
    historyList.innerHTML = "";
    const withMessages = conversations.filter((c) => c && Array.isArray(c.messages) && c.messages.length > 0);
    if (!withMessages.length) {
      const empty = document.createElement("div");
      empty.className = "modal-empty-notice";
      empty.textContent = "No saved conversations yet.";
      historyList.appendChild(empty);
      return;
    }
    withMessages.slice().sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).forEach((conv) => {
      const row = document.createElement("div");
      row.className = "slash-item";
      const timeStr = conv.updatedAt ? new Date(conv.updatedAt).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
      const isCurrent = conv.id === activeConversationId;
      row.innerHTML = `
        <div class="slash-item-top">
          <span class="slash-item-name">${escapeHtml((conv.title || "Conversation").slice(0, 56))}${isCurrent ? " •" : ""}</span>
        </div>
        <div class="slash-item-desc">${escapeHtml(timeStr)} · ${conv.messages.length} msgs</div>
      `;
      row.addEventListener("click", () => {
        activeConversationId = conv.id;
        lastHandledTerminalKey = "";
        renderConversationMessages(conv);
        if (historyDrawer) historyDrawer.classList.add("hidden");
        persistChatHistory();
      });
      historyList.appendChild(row);
    });
  }

  function loadChatHistory() {
    try {
      chrome.storage.local.get([STORAGE_KEY_CONVERSATIONS, STORAGE_KEY_ACTIVE_CONV, STORAGE_KEY_SESSIONS], (res) => {
        const core = coreHelper();
        const storedConvs = Array.isArray(res?.[STORAGE_KEY_CONVERSATIONS]) ? res[STORAGE_KEY_CONVERSATIONS] : [];
        if (storedConvs.length > 0) {
          conversations = storedConvs;
        } else if (Array.isArray(res?.[STORAGE_KEY_SESSIONS]) && res[STORAGE_KEY_SESSIONS].length > 0) {
          conversations = core && typeof core.migrateLegacyHistory === "function"
            ? core.migrateLegacyHistory(res[STORAGE_KEY_SESSIONS])
            : [Object.assign(makeSession("Previous conversation"), { messages: res[STORAGE_KEY_SESSIONS].slice(-80) })];
          persistChatHistory();
        } else {
          conversations = [];
        }

        const savedActive = res?.[STORAGE_KEY_ACTIVE_CONV];
        const found = savedActive ? conversations.find((c) => c.id === savedActive) : null;
        if (found) {
          activeConversationId = found.id;
          renderConversationMessages(found);
        } else if (conversations.length > 0) {
          const latest = conversations[conversations.length - 1];
          activeConversationId = latest.id;
          renderConversationMessages(latest);
        } else {
          activeConversationId = null;
          syncOnboardingVisibility();
        }
        renderHistoryList();
      });
    } catch {}
  }

  function appendUserMessage(text, skipPersist = false) {
    if (emptyState) emptyState.classList.add("hidden");
    const msg = document.createElement("div");
    msg.className = "message-row user";
    msg.innerHTML = `
      <div class="message-bubble user-bubble">
        <div class="message-content">${escapeHtml(text)}</div>
      </div>
    `;
    messagesList.appendChild(msg);
    if (!skipPersist) {
      const conv = getActiveConversation(true);
      if (conv.messages.length === 0) {
        conv.title = String(text || "New conversation").slice(0, 60);
      }
      conv.messages.push({ role: "user", text, ts: Date.now() });
      conv.updatedAt = Date.now();
      persistChatHistory();
      renderHistoryList();
    }
    scrollToBottom(true);
  }

  function appendAssistantMessage(text, stepKey, isError = false, skipPersist = false, extras = {}) {
    if (emptyState) emptyState.classList.add("hidden");
    msgSeqCounter++;
    const msgId = extras?.msgId || (skipPersist ? String(stepKey) : `${String(stepKey || "msg")}_${msgSeqCounter}`);
    if (skipPersist) {
      const existing = messagesList.querySelector(`[data-msg-id="${CSS.escape ? CSS.escape(msgId) : msgId}"]`);
      if (existing) return;
    }

    const msg = document.createElement("div");
    msg.className = `message-row assistant${isError ? " is-error" : ""}`;
    msg.setAttribute("data-msg-id", String(msgId));

    msg.innerHTML = `
      <div class="message-bubble assistant-bubble">
        <div class="message-content">${escapeHtml(text)}</div>
      </div>
    `;

    const bubble = msg.querySelector(".assistant-bubble");
    if (bubble && Array.isArray(extras?.citations) && extras.citations.length > 0) {
      const citeWrap = document.createElement("div");
      citeWrap.className = "message-citations-row";
      extras.citations.forEach((c, idx) => {
        if (c?.url && /^https?:\/\//i.test(String(c.url))) {
          const a = document.createElement("a");
          a.className = "web-citation-link";
          a.href = String(c.url);
          a.target = "_blank";
          a.rel = "noopener noreferrer";
          a.textContent = String(c.title || c.url).slice(0, 42);
          citeWrap.appendChild(a);
          return;
        }
        if (!c?.quote) return;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "citation-inline-link";
        btn.textContent = `Locate source ${idx + 1}`;
        btn.title = String(c.quote).slice(0, 120);
        btn.addEventListener("click", async () => {
          try {
            const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
            if (!tab?.id) return showToast("No active tab found");
            chrome.tabs.sendMessage(tab.id, { action: "scrollToQuote", quote: c.quote }, (res) => {
              if (chrome.runtime.lastError || !res?.success) {
                showToast("Could not locate that exact quote on the current tab.");
              }
            });
          } catch {
            showToast("Could not locate quote on this tab.");
          }
        });
        citeWrap.appendChild(btn);
      });
      if (citeWrap.children.length > 0) bubble.appendChild(citeWrap);
    }

    if (bubble && !isError && typeof text === "string" && text.trim()) {
      const actionsRow = document.createElement("div");
      actionsRow.className = "message-micro-actions";
      const addBtn = (label, onClick) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "micro-action-btn";
        b.textContent = label;
        b.addEventListener("click", onClick);
        actionsRow.appendChild(b);
      };
      addBtn("Copy", () => copyTextToClipboard(text, "Copied response"));
      addBtn("MD", () => downloadTextFile(`sidekick-${Date.now()}.md`, formatMarkdownExport([{ role: "assistant", text, citations: extras?.citations }]), "text/markdown"));
      addBtn("CSV", () => exportActivePageTables("csv"));
      addBtn("JSON", () => downloadTextFile(`sidekick-${Date.now()}.json`, JSON.stringify({ text, citations: extras?.citations || [], exportedAt: new Date().toISOString() }, null, 2), "application/json"));
      addBtn("Verify", () => {
        openWorkflowsDrawer("lab");
        const acc = document.getElementById("labGroundingAcc");
        if (acc) acc.open = true;
        runLabGrounding(text, extras?.citations || [], msgId);
      });
      addBtn("Listen", () => speakTextAloud(text));
      bubble.appendChild(actionsRow);
    }
    if (!isError && typeof text === "string" && text.trim()) {
      _lastLabAssistantReply = { text, citations: extras?.citations || [], msgId };
      if (_labAutoGroundEnabled && !skipPersist && text.length >= 24) {
        runLabGrounding(text, extras?.citations || [], msgId);
      }
    }

    messagesList.appendChild(msg);
    if (!skipPersist) {
      const conv = getActiveConversation(true);
      conv.messages.push({
        role: "assistant",
        text,
        msgId,
        isError,
        citations: Array.isArray(extras?.citations) ? extras.citations : undefined,
        ts: Date.now()
      });
      conv.updatedAt = Date.now();
      persistChatHistory();
      renderHistoryList();
    }
    scrollToBottom(false);
    return msg;
  }

  function appendDiagnosticCard(title, description, actionText, onActionClick, isWarn = false) {
    if (emptyState) emptyState.classList.add("hidden");
    const existingCards = messagesList.querySelectorAll(".diagnostic-card");
    for (const c of existingCards) {
      if (c.getAttribute("data-diag-title") === title) return;
    }
    const card = document.createElement("div");
    card.setAttribute("data-diag-title", title);
    card.className = `diagnostic-card ${isWarn ? "warn" : ""}`;
    card.innerHTML = `
      <div class="diagnostic-card-header">
        <span class="diagnostic-card-badge">Doctor Diagnostic</span>
      </div>
      <div class="diagnostic-card-title">${escapeHtml(title)}</div>
      <div class="diagnostic-card-desc">${escapeHtml(description)}</div>
      <div class="diagnostic-card-actions">
        ${actionText ? `<button type="button" class="diagnostic-card-btn primary">${escapeHtml(actionText)}</button>` : ""}
        <button type="button" class="diagnostic-card-btn secondary">Open Doctor</button>
      </div>
    `;

    const primaryBtn = card.querySelector(".diagnostic-card-btn.primary");
    if (primaryBtn && typeof onActionClick === "function") {
      primaryBtn.addEventListener("click", onActionClick);
    }
    const secondaryBtn = card.querySelector(".diagnostic-card-btn.secondary");
    if (secondaryBtn) {
      secondaryBtn.addEventListener("click", () => {
        openDoctorDrawer();
      });
    }

    messagesList.appendChild(card);
    scrollToBottom(false);
  }

  function isNearBottom() {
    if (!threadContainer) return true;
    const distance = threadContainer.scrollHeight - threadContainer.scrollTop - threadContainer.clientHeight;
    return distance < 120;
  }

  function scrollToBottom(force = false) {
    if (!threadContainer) return;
    if (force || isNearBottom()) {
      threadContainer.scrollTop = threadContainer.scrollHeight;
    }
  }

  // ==========================================================================
  // 5. EVENT LISTENERS & USER INPUT DISPATCH
  // ==========================================================================
  // Form Submit
  chatForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (composerBox) composerBox.classList.remove("focused");
    promptInput.blur();
    // Check busy state BEFORE empty text so clicking the pulsing send button always stops cleanly
    if (isLocalRequestBusy || (currentAgentState && (currentAgentState.status === "RUNNING" || currentAgentState.status === "PAUSED_429"))) {
      isLocalRequestBusy = false;
      setSendBusy(false);
      stopAgentLoop();
      return;
    }

    const text = (promptInput.value || "").trim();
    if (!text) return;

    // Route reply straight back into the paused agent run via existing composer!
    if (currentAgentState && currentAgentState.status === "PAUSED_FOR_USER" && currentAgentState.pendingQuestion && !text.startsWith("/")) {
      appendUserMessage(text);
      promptInput.value = "";
      promptInput.style.height = "auto";
      sendAgentReply(text, false);
      return;
    }

    if (text.startsWith("/")) {
      const handledSlash = await dispatchSlashCommand(text);
      if (handledSlash) {
        promptInput.value = "";
        promptInput.style.height = "auto";
        if (slashMenu) slashMenu.classList.add("hidden");
        return;
      }
    }

    const attachmentSuffix = activeAttachment
      ? `\n\n[ATTACHED FILE: ${activeAttachment.name} (${activeAttachment.kind})]\n${String(activeAttachment.text || "").slice(0, 20000)}`
      : "";
    const attachedImage = activeAttachment?.dataUrl || undefined;
    const selectedQuoteForRoute = activeSelectedQuote || "";
    const quotePrefix = activeSelectedQuote ? `Selected page text:\n"${activeSelectedQuote}"\n\nUser request:\n` : "";
    const effectivePrompt = quotePrefix + text + attachmentSuffix;
    const hadAttachment = Boolean(activeAttachment);
    if (activeSelectedQuote) {
      clearActiveSelectionQuote(false);
    }

    appendUserMessage(activeAttachment ? `${text} [${activeAttachment.name}]` : text);
    promptInput.value = "";
    promptInput.style.height = "auto";
    if (hadAttachment) clearActiveAttachment();

    if (hadAttachment) {
      runStreamingAnswer({
        prompt: effectivePrompt,
        systemInstruction: "You are Sidekick. Answer concisely and accurately using the attached document or image content.",
        screenshotDataUrl: attachedImage,
        verifyWeb: Boolean(document.getElementById("verifyWebToggle")?.checked)
      });
      return;
    }

    const launchAgentLoop = () => {
      chrome.runtime.sendMessage({ type: "START_AGENT_LOOP", prompt: effectivePrompt }, (res) => {
        if (res?.state) {
          isLocalRequestBusy = false;
          renderAgentState(res.state);
        } else if (res?.error) {
          isLocalRequestBusy = false;
          setSendBusy(false);
          const errMsg = res.error;
          const issue = res?.issue || "";
          const isRateLimited = issue === "RATE_LIMITED" || /RATE_LIMITED|429/i.test(errMsg);
          if (isRateLimited) {
            appendDiagnosticCard(
              "Rate Limit Reached",
              errMsg,
              "Open Doctor",
              () => openDoctorDrawer(),
              true
            );
          } else if (issue.startsWith("PROXY_") || /proxy/i.test(errMsg)) {
            appendDiagnosticCard(
              "Server Proxy Error",
              errMsg,
              "Open Settings",
              () => handleDoctorAction("OPEN_SETTINGS_KEY")
            );
          } else if (errMsg.includes("CONFIG_ERROR") || errMsg.includes("Gemini API Key") || issue === "MISSING_KEY" || issue === "INVALID_KEY") {
            appendDiagnosticCard(
              issue === "INVALID_KEY" ? "Gemini API Key Rejected" : "Gemini API Key Missing",
              errMsg,
              "Configure API Key",
              () => handleDoctorAction("OPEN_SETTINGS_KEY")
            );
          } else if (errMsg.includes("SECURITY_RESTRICTION") || errMsg.includes("internal browser pages") || errMsg.includes("Web Store") || errMsg.includes("PDF viewer")) {
            appendDiagnosticCard(
              "Target Webpage Inaccessible",
              errMsg,
              "Open Test Webpage (Wikipedia)",
              () => handleDoctorAction("OPEN_TEST_PAGE")
            );
          } else {
            appendDiagnosticCard(
              "Agent Paused",
              errMsg,
              "Run System Doctor",
              () => openDoctorDrawer()
            );
          }
        } else if (!res?.state) {
          isLocalRequestBusy = false;
          setSendBusy(false);
          appendDiagnosticCard(
            "System Preflight Notice",
            "No active browser agent state received. Check your Gemini API key and active tab permissions in System Doctor.",
            "Open System Doctor",
            () => openDoctorDrawer()
          );
        }
      });
    };

    isLocalRequestBusy = true;
    setSendBusy(true);
    chrome.runtime.sendMessage(
      { type: "ROUTE_AND_ANSWER", prompt: text, selectedQuote: selectedQuoteForRoute },
      (routeRes) => {
        if (chrome.runtime.lastError || !routeRes || routeRes.useAgentLoop || !routeRes.handled) {
          launchAgentLoop();
          return;
        }
        isLocalRequestBusy = false;
        setSendBusy(false);
        if (routeRes.success && routeRes.text) {
          appendAssistantMessage(routeRes.text, `route_${Date.now()}`, false, false, {
            citations: Array.isArray(routeRes.citations) ? routeRes.citations : []
          });
        } else {
          appendAssistantMessage(routeRes.error || "Could not answer this request.", `route_err_${Date.now()}`, true);
        }
      }
    );
  });

  // Core Wired Commands: /summarize, /sludge-audit, /cancel-helper
  async function getActiveTabSafe() {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    return tabs && tabs[0] ? tabs[0] : null;
  }

  async function ensureContentScriptOnTab(tabId) {
    if (typeof globalThis.SidekickDoctor?.autoInjectContentScript === "function") {
      try { await globalThis.SidekickDoctor.autoInjectContentScript(tabId); } catch {}
    }
  }

  async function runGroundedSummarize() {
    const tab = await getActiveTabSafe();
    if (!tab?.id) {
      appendAssistantMessage("No active webpage tab found to summarize.", "sum_err", true);
      return;
    }
    showToast("Extracting page content for summary…");
    const askExtract = () => new Promise((resolve) => {
      chrome.tabs.sendMessage(tab.id, { action: "extractContext" }, { frameId: 0 }, (res) => {
        if (chrome.runtime.lastError) return resolve(null);
        resolve(res || null);
      });
    });

    let extracted = await askExtract();
    if (!extracted) {
      await ensureContentScriptOnTab(tab.id);
      extracted = await askExtract();
    }
    if (!extracted?.success || !extracted?.context) {
      appendAssistantMessage("Could not read this webpage. Open a standard http/https page and try again.", "sum_err", true);
      return;
    }
    const ctx = extracted.context;
    const bodyExcerpt = String(ctx.bodyText || "").slice(0, 28000);
    const prompt = `Summarize this webpage concisely with verbatim citations copied exactly from the text.\n\nTITLE: ${ctx.title || ""}\nURL: ${ctx.url || ""}\nCONTENT:\n${bodyExcerpt}\n\nRespond ONLY with valid JSON:\n{"summary":"2-3 sentence overview","bullets":[{"text":"key takeaway","quote":"short verbatim quote from CONTENT"}]}`;
    const activeSummarizeModel = state.model || DEFAULT_MODEL;
    const sys = `You are Sidekick running on ${activeSummarizeModel}. Ground every bullet in the provided CONTENT and copy each quote verbatim.`;

    isLocalRequestBusy = true;
    setSendBusy(true);
    chrome.runtime.sendMessage({
      type: "DIRECT_GEMINI_REQUEST",
      role: "summarize",
      prompt,
      systemInstruction: sys,
      responseMimeType: "application/json",
      maxOutputTokens: 4096
    }, (res) => {
      isLocalRequestBusy = false;
      setSendBusy(false);
      if (!res?.success || !res.text) {
        appendAssistantMessage(`Summary failed: ${res?.error || "Check your API key or proxy URL in Settings."}`, "sum_err", true);
        return;
      }
      try {
        const cleaned = String(res.text).replace(/^```json\s*/i, "").replace(/```$/i, "").trim();
        const parsed = JSON.parse(cleaned);
        const bullets = Array.isArray(parsed.bullets) ? parsed.bullets : [];
        const lines = [parsed.summary || "Summary:"];
        bullets.forEach((b, i) => {
          lines.push(`${i + 1}. ${b.text || ""}`);
        });
        appendAssistantMessage(lines.join("\n"), `sum_${Date.now()}`, false, false, {
          citations: bullets.filter((b) => b && b.quote).map((b) => ({ quote: String(b.quote).trim() }))
        });
      } catch {
        appendAssistantMessage(String(res.text), `sum_${Date.now()}`);
      }
    });
  }

  async function runSludgeAuditCommand() {
    const tab = await getActiveTabSafe();
    if (!tab?.id) {
      appendAssistantMessage("No active webpage tab found to audit.", "sludge_err", true);
      return;
    }
    const runScan = () => new Promise((resolve) => {
      chrome.tabs.sendMessage(tab.id, { action: "RUN_SLUDGE_AUDIT" }, (res) => {
        if (chrome.runtime.lastError) return resolve(null);
        resolve(res || null);
      });
    });
    let res = await runScan();
    if (!res) {
      await ensureContentScriptOnTab(tab.id);
      res = await runScan();
    }
    if (!res?.success) {
      appendAssistantMessage("Could not scan this page for dark patterns.", "sludge_err", true);
      return;
    }
    const findings = Array.isArray(res.findings) ? res.findings : [];
    if (findings.length === 0) {
      appendAssistantMessage("No pre-checked fees or asymmetric dark-pattern buttons were detected on this page.", `sludge_${Date.now()}`);
      return;
    }
    const formatFindingLabel = (type) => {
      if (type === "prechecked_opt_in" || type === "prechecked_fee") return "Pre-checked fee / opt-in";
      if (type === "asymmetric_visual_hierarchy") return "Asymmetric button hierarchy";
      return type || "Pattern";
    };
    const summaryText = findings.map((f, i) => {
      const title = f.label || formatFindingLabel(f.type);
      const detail = f.detectedText || f.description || f.message || "Potential dark pattern detected.";
      const remedy = f.remedyActionDescription ? ` (${f.remedyActionDescription})` : "";
      return `${i + 1}. ${title}: ${detail}${remedy}`;
    }).join("\n");
    const hasFeeCheckboxes = findings.some((f) => f.type === "prechecked_opt_in" || f.type === "prechecked_fee");
    appendAssistantMessage(`Detected ${findings.length} potential dark-pattern item(s):\n${summaryText}`, `sludge_${Date.now()}`);
    if (hasFeeCheckboxes) {
      appendDiagnosticCard(
        "Confirm Disinfect Action",
        "Review the findings above. Confirming will uncheck detected pre-checked optional fee boxes on this page (you still control checkout).",
        "Disinfect (Uncheck Fees)",
        () => {
          chrome.tabs.sendMessage(tab.id, { action: "EXECUTE_DISINFECT" }, (disRes) => {
            if (chrome.runtime.lastError || !disRes?.success) {
              showToast(`Disinfect failed: ${disRes?.error || "page unavailable"}`);
              return;
            }
            appendAssistantMessage(`Disinfected page: unchecked ${disRes.count || 0} pre-checked fee option(s).`, `disinfect_${Date.now()}`);
          });
        },
        true
      );
    }
  }

  async function runCancelHelperCommand() {
    const tab = await getActiveTabSafe();
    if (!tab?.id) {
      appendAssistantMessage("No active webpage tab found.", "cancel_err", true);
      return;
    }
    const askStep = () => new Promise((resolve) => {
      chrome.tabs.sendMessage(tab.id, { action: "EXECUTE_CANCEL_STEP" }, (res) => {
        if (chrome.runtime.lastError) return resolve(null);
        resolve(res || null);
      });
    });
    let step = await askStep();
    if (!step) {
      await ensureContentScriptOnTab(tab.id);
      step = await askStep();
    }
    if (!step || step.status === "stuck" || step.status === "error") {
      appendAssistantMessage(step?.message || "No cancellation step was detected on this page.", `cancel_${Date.now()}`);
      return;
    }
    if (step.status === "complete" || step.status === "completed") {
      appendAssistantMessage(step.message || "Cancellation appears complete on this page.", `cancel_${Date.now()}`);
      return;
    }
    appendDiagnosticCard(
      "Confirm Cancellation Step",
      step.message || `Sidekick found candidate step "${step.targetName || "Continue"}". Confirm to click it.`,
      "Approve & Click Step",
      () => {
        chrome.tabs.sendMessage(tab.id, { action: "EXECUTE_APPROVED_CANCEL_CLICK", selector: step.selector }, (clickRes) => {
          if (chrome.runtime.lastError || !clickRes?.success) {
            appendAssistantMessage(`Could not click step: ${clickRes?.error || "element unavailable"}`, `cancel_err_${Date.now()}`, true);
            return;
          }
          appendAssistantMessage(`Clicked approved cancellation step: ${step.targetName || "Step"}. Review the updated page before continuing.`, `cancel_ok_${Date.now()}`);
        });
      },
      true
    );
  }

  // Emergency Stop Buttons
  function stopAgentLoop() {
    chrome.runtime.sendMessage({ type: "STOP_AGENT_LOOP" }, (res) => {
      if (res?.state) renderAgentState(res.state);
    });
    showToast("Autonomous loop stopped");
  }

  if (emergencyStopBtn) emergencyStopBtn.addEventListener("click", stopAgentLoop);

  // Consequential Approval & JS Dialog Actions
  if (approveActionBtn) {
    approveActionBtn.addEventListener("click", () => {
      if (activePendingJsDialog) {
        chrome.runtime.sendMessage({ type: "RESPOND_TO_DIALOG", tabId: activePendingJsDialog.tabId, accept: true }, () => {
          activePendingJsDialog = null;
          safetyModal?.classList.add("hidden");
        });
        return;
      }
      chrome.runtime.sendMessage({ type: "APPROVE_CONSEQUENTIAL_ACTION" });
    });
  }

  if (denyActionBtn) {
    denyActionBtn.addEventListener("click", () => {
      if (activePendingJsDialog) {
        chrome.runtime.sendMessage({ type: "RESPOND_TO_DIALOG", tabId: activePendingJsDialog.tabId, accept: false }, () => {
          activePendingJsDialog = null;
          safetyModal?.classList.add("hidden");
        });
        return;
      }
      chrome.runtime.sendMessage({ type: "DENY_CONSEQUENTIAL_ACTION" });
    });
  }

  // Onboarding Card & Settings Drawer Handling
  function syncOnboardingVisibility() {
    if (!onboardingCard) return;
    const hasConfig = Boolean((state.apiKey && state.apiKey.trim()) || (savedProxyUrl && savedProxyUrl.trim()));
    if (hasConfig) {
      onboardingCard.classList.add("hidden");
    } else {
      onboardingCard.classList.remove("hidden");
    }
  }

  const verifyModelsBtn = document.getElementById("verifyModelsBtn");
  const verifyModelsSummary = document.getElementById("verifyModelsSummary");
  const verifyModelsResults = document.getElementById("verifyModelsResults");

  function syncFlashLatestOption(isVerified, desiredSelection = "") {
    if (!modelSelect) return;
    let aliasOpt = modelSelect.querySelector('option[value="gemini-flash-latest"]');
    if (isVerified) {
      if (!aliasOpt) {
        aliasOpt = document.createElement("option");
        aliasOpt.value = "gemini-flash-latest";
        aliasOpt.textContent = "gemini-flash-latest (Verified Alias · high thinking)";
        modelSelect.appendChild(aliasOpt);
      }
      if (desiredSelection === "gemini-flash-latest") {
        modelSelect.value = "gemini-flash-latest";
      }
    } else if (aliasOpt) {
      if (modelSelect.value === "gemini-flash-latest") {
        modelSelect.value = DEFAULT_MODEL;
        state.model = DEFAULT_MODEL;
      }
      aliasOpt.remove();
    }
  }

  function hasVerifiedAlias(verifiedAliases, aliasId) {
    if (!verifiedAliases) return false;
    if (Array.isArray(verifiedAliases)) return verifiedAliases.includes(aliasId);
    return Boolean(verifiedAliases[aliasId]);
  }

  function renderModelVerificationReport(report) {
    if (!report) return;
    const list = Array.isArray(report.results) ? report.results : [];
    const summary = report.summary || {};
    const passedCount = typeof summary.passed === "number" ? summary.passed : summary.verified;
    if (verifyModelsSummary && typeof passedCount === "number") {
      verifyModelsSummary.textContent = `${passedCount}/${summary.total || list.length} verified`;
    }
    if (verifyModelsResults) {
      verifyModelsResults.innerHTML = "";
      if (list.length > 0) {
        verifyModelsResults.classList.remove("hidden");
        list.forEach((item) => {
          const modelLabel = item.model || item.id || "unknown";
          const httpStatus = item.httpStatus ?? item.status;
          const row = document.createElement("div");
          row.className = "verify-model-row";
          const idSpan = document.createElement("span");
          idSpan.className = "verify-model-id";
          idSpan.textContent = `${modelLabel}${item.latencyMs ? ` (${item.latencyMs}ms)` : ""}`;
          const stSpan = document.createElement("span");
          stSpan.className = `verify-model-status ${item.ok ? "ok" : "fail"}`;
          stSpan.textContent = item.ok ? "verified" : (httpStatus ? `err ${httpStatus}` : "failed");
          stSpan.title = item.errorMessage || item.detail || "";
          row.appendChild(idSpan);
          row.appendChild(stSpan);
          verifyModelsResults.appendChild(row);
        });
      }
    }
    const aliasVerified = hasVerifiedAlias(report?.summary?.verifiedAliases ?? report?.verifiedAliases, "gemini-flash-latest");
    syncFlashLatestOption(aliasVerified, state.model);
  }

  async function syncServerModelsCatalog(proxyUrlOverride = "") {
    try {
      const proxyUrl = proxyUrlOverride || await resolveDiagnosticProxyUrl();
      let data = null;
      if (chrome?.runtime?.id && chrome.runtime.id !== "mock-sidekick-id") {
        data = await new Promise((resolve) => {
          chrome.runtime.sendMessage({ type: "GET_SERVER_MODELS", proxyUrl }, (res) => {
            if (chrome.runtime.lastError) return resolve(null);
            resolve(res || null);
          });
        });
      } else {
        const r = await fetchWithTimeout(`${proxyUrl}/api/models`, {}, 5000);
        if (r.ok) data = await r.json();
      }
      if (data?.verifiedAliases) {
        syncFlashLatestOption(hasVerifiedAlias(data.verifiedAliases, "gemini-flash-latest"), state.model);
      }
    } catch {}
  }

  if (verifyModelsBtn) {
    verifyModelsBtn.addEventListener("click", async () => {
      verifyModelsBtn.disabled = true;
      if (verifyModelsSummary) verifyModelsSummary.textContent = "Probing all free-tier models…";
      try {
        const proxyUrl = await resolveDiagnosticProxyUrl();
        const apiKey = (apiKeyInput?.value || state.apiKey || "").trim();
        let res = null;
        if (chrome?.runtime?.id && chrome.runtime.id !== "mock-sidekick-id") {
          res = await new Promise((resolve) => {
            chrome.runtime.sendMessage({ type: "VERIFY_FREE_TIER_MODELS", proxyUrl, apiKey }, (r) => {
              if (chrome.runtime.lastError) return resolve({ success: false, error: chrome.runtime.lastError.message });
              resolve(r || { success: false, error: "No response from worker" });
            });
          });
        } else {
          const r = await fetchWithTimeout(`${proxyUrl}/api/models/verify`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(apiKey ? { apiKey } : {})
          }, 45000);
          const payload = await r.json().catch(() => ({}));
          res = r.ok ? { success: true, ...payload } : { success: false, error: payload.error || `HTTP ${r.status}` };
        }
        if (!res?.success) {
          if (verifyModelsSummary) verifyModelsSummary.textContent = res?.error || "Probe failed";
          showToast(res?.error || "Free-tier verification failed");
          return;
        }
        renderModelVerificationReport(res);
        const passed = typeof res.summary?.passed === "number" ? res.summary.passed : (res.summary?.verified || 0);
        showToast(`Verified ${passed}/${res.summary?.total || 0} free-tier models`);
      } catch (err) {
        if (verifyModelsSummary) verifyModelsSummary.textContent = sanitizeKeyFromError(err?.message || "Verification error");
      } finally {
        verifyModelsBtn.disabled = false;
      }
    });
  }

  async function loadSettings() {
    const storage = await chrome.storage.local.get([
      STORAGE_KEY_API_KEY,
      STORAGE_KEY_MODEL,
      STORAGE_KEY_PROXY_URL,
      STORAGE_KEY_PROXY_SECRET,
      STORAGE_KEY_CUSTOM_TITLE,
      "gemini_sidekick_escalation_model",
      "gemini_sidekick_verify_web",
      "sidekickVerifiedAliases",
      "sidekickModelVerifyReport"
    ]);
    const savedKey = (storage[STORAGE_KEY_API_KEY] || "").trim();
    const rawProxy = (storage[STORAGE_KEY_PROXY_URL] || "").trim();
    const norm = normalizeProxy(rawProxy);
    savedProxyUrl = norm.ok ? norm.url : rawProxy;
    state.apiKey = savedKey;
    const aliasVerifiedLocal = hasVerifiedAlias(storage?.sidekickVerifiedAliases, "gemini-flash-latest");
    const allowedModels = new Set(["gemini-3.5-flash-lite", "gemini-helium", "gemini-4-hydrogen", "gemini-flash-latest"]);
    const savedModel = String(storage.gemini_sidekick_escalation_model || "").trim();
    const selectedModel = allowedModels.has(savedModel) ? savedModel : DEFAULT_MODEL;
    state.model = selectedModel;
    syncFlashLatestOption(aliasVerifiedLocal || selectedModel === "gemini-flash-latest", selectedModel);
    if (apiKeyInput) apiKeyInput.value = savedKey;
    if (proxyUrlInput) proxyUrlInput.value = savedProxyUrl;
    if (proxySecretInput) proxySecretInput.value = String(storage[STORAGE_KEY_PROXY_SECRET] || "");
    if (modelSelect && allowedModels.has(selectedModel)) modelSelect.value = selectedModel;
    const verifyToggle = document.getElementById("verifyWebToggle");
    if (verifyToggle) verifyToggle.checked = Boolean(storage.gemini_sidekick_verify_web);
    if (storage[STORAGE_KEY_CUSTOM_TITLE] && wordmarkWrapper) {
      wordmarkWrapper.textContent = String(storage[STORAGE_KEY_CUSTOM_TITLE]).slice(0, 32);
    }
    if (storage.sidekickModelVerifyReport) {
      renderModelVerificationReport(storage.sidekickModelVerifyReport);
    }
    syncOnboardingVisibility();
    syncServerModelsCatalog(savedProxyUrl);
  }

  async function saveSettings() {
    const key = (apiKeyInput?.value || "").trim();
    const rawProxy = (proxyUrlInput?.value || "").trim();
    const normProxy = normalizeProxy(rawProxy);
    const allowedModels = new Set(["gemini-3.5-flash-lite", "gemini-helium", "gemini-4-hydrogen", "gemini-flash-latest"]);
    const pickedModel = String(modelSelect?.value || "").trim();
    const chosenModel = allowedModels.has(pickedModel) ? pickedModel : DEFAULT_MODEL;
    const verifyWeb = Boolean(document.getElementById("verifyWebToggle")?.checked);

    if (!normProxy.ok) {
      if (saveStatus) saveStatus.textContent = normProxy.error;
      showToast(normProxy.error);
      return;
    }
    const proxy = normProxy.url;

    if (!key && !proxy) {
      if (saveStatus) saveStatus.textContent = "API key or Proxy URL required";
      if (typeof showToast === 'function') showToast("Enter a Gemini API key (or an optional proxy URL)");
      return;
    }

    if (saveSettingsBtn) saveSettingsBtn.disabled = true;
    if (saveStatus) saveStatus.textContent = "Verifying...";

    try {
      if (key) {
        const verification = await verifyApiKey(key, chosenModel);
        await cacheKeyValidation(key, verification.valid, verification.valid ? { model: verification.model || chosenModel } : { error: verification.error, category: verification.category, model: chosenModel });
        if (!verification.valid) {
          if (saveStatus) saveStatus.textContent = `Invalid: ${verification.error}`;
          if (typeof showToast === 'function') showToast(`API key verification failed: ${verification.error}`);
          return;
        }
      } else {
        await chrome.storage.local.remove([STORAGE_KEY_KEY_VALIDATION]).catch(() => {});
      }

      await chrome.storage.local.set({
        [STORAGE_KEY_API_KEY]: key,
        [STORAGE_KEY_PROXY_URL]: proxy,
        [STORAGE_KEY_PROXY_SECRET]: (proxySecretInput?.value || "").trim(),
        [STORAGE_KEY_MODEL]: DEFAULT_MODEL,
        gemini_sidekick_escalation_model: chosenModel,
        gemini_sidekick_verify_web: verifyWeb
      });

      state.apiKey = key;
      savedProxyUrl = proxy;
      state.model = chosenModel;
      if (proxyUrlInput) proxyUrlInput.value = proxy;
      syncOnboardingVisibility();
      syncServerModelsCatalog(proxy);

      if (saveStatus) {
        saveStatus.textContent = "Verified & Saved ✓";
        setTimeout(() => { saveStatus.textContent = ""; }, 2000);
      }
      if (typeof showToast === 'function') showToast("Settings verified and updated successfully");
      runPreflight({ forceLive: false, allowLiveDebuggerProbe: false });
    } catch (err) {
      if (saveStatus) saveStatus.textContent = `Error: ${sanitizeKeyFromError(err.message)}`;
    } finally {
      if (saveSettingsBtn) saveSettingsBtn.disabled = false;
    }
  }

  if (onboardingSaveBtn && onboardingKeyInput) {
    onboardingSaveBtn.addEventListener("click", async () => {
      const key = onboardingKeyInput.value.trim();
      if (!key) {
        if (onboardingStatus) onboardingStatus.textContent = "Paste a Gemini API key first.";
        return;
      }
      onboardingSaveBtn.disabled = true;
      if (onboardingStatus) onboardingStatus.textContent = "Verifying key…";
      try {
        const verification = await verifyApiKey(key, state.model || DEFAULT_MODEL);
        await cacheKeyValidation(key, verification.valid, verification.valid ? { model: verification.model || state.model || DEFAULT_MODEL } : { error: verification.error, category: verification.category });
        if (!verification.valid) {
          if (onboardingStatus) onboardingStatus.textContent = verification.error || "Key rejected.";
          return;
        }
        await chrome.storage.local.set({
          [STORAGE_KEY_API_KEY]: key,
          [STORAGE_KEY_MODEL]: DEFAULT_MODEL
        });
        state.apiKey = key;
        if (apiKeyInput) apiKeyInput.value = key;
        onboardingKeyInput.value = "";
        if (onboardingStatus) onboardingStatus.textContent = "Connected ✓";
        syncOnboardingVisibility();
        showToast("Gemini key verified & connected!");
        runPreflight({ forceLive: false, allowLiveDebuggerProbe: false });
      } catch (err) {
        if (onboardingStatus) onboardingStatus.textContent = sanitizeKeyFromError(err.message);
      } finally {
        onboardingSaveBtn.disabled = false;
      }
    });
  }

  if (settingsBtn) {
    settingsBtn.addEventListener("click", () => {
      loadSettings();
      settingsDrawer.classList.toggle("hidden");
    });
  }
  if (closeSettingsBtn) closeSettingsBtn.addEventListener("click", () => settingsDrawer.classList.add("hidden"));
  if (saveSettingsBtn) saveSettingsBtn.addEventListener("click", saveSettings);

  if (toggleKeyVisibilityBtn && apiKeyInput) {
    toggleKeyVisibilityBtn.addEventListener("click", () => {
      if (apiKeyInput.type === "password") {
        apiKeyInput.type = "text";
        toggleKeyVisibilityBtn.textContent = "hide";
      } else {
        apiKeyInput.type = "password";
        toggleKeyVisibilityBtn.textContent = "show";
      }
    });
  }

  // History Drawer
  if (historyBtn) {
    historyBtn.addEventListener("click", () => {
      renderHistoryList();
      historyDrawer.classList.toggle("hidden");
    });
  }
  if (closeHistoryBtn) closeHistoryBtn.addEventListener("click", () => historyDrawer.classList.add("hidden"));
  if (clearAllHistoryBtn) {
    clearAllHistoryBtn.addEventListener("click", () => {
      conversations = [];
      activeConversationId = null;
      chrome.storage.local.remove([STORAGE_KEY_CONVERSATIONS, STORAGE_KEY_ACTIVE_CONV, STORAGE_KEY_SESSIONS]).catch(() => {});
      renderHistoryList();
      messagesList.innerHTML = "";
      if (emptyState) emptyState.classList.remove("hidden");
      syncOnboardingVisibility();
      historyDrawer.classList.add("hidden");
      showToast("All chat history cleared");
    });
  }

  // New Chat Button (saves current session and opens a fresh empty conversation)
  if (newChatBtn) {
    newChatBtn.addEventListener("click", () => {
      if (isAgentActivelyRunning() || currentAgentState?.status === "WAITING_APPROVAL") {
        stopAgentLoop();
      }
      persistChatHistory();
      const next = makeSession("New conversation");
      activeConversationId = next.id;
      conversations.push(next);
      lastHandledTerminalKey = "";
      messagesList.innerHTML = "";
      if (emptyState) emptyState.classList.remove("hidden");
      isLocalRequestBusy = false;
      setSendBusy(false);
      syncOnboardingVisibility();
      showToast("Fresh session started");
    });
  }

  // Help Modal
  function renderHelpModal(filter = "") {
    if (!helpModalList) return;
    helpModalList.innerHTML = "";
    const term = filter.trim().toLowerCase();
    const filtered = SLASH_COMMANDS.filter((cmd) =>
      !term || cmd.name.toLowerCase().includes(term) || cmd.desc.toLowerCase().includes(term)
    );
    if (filtered.length === 0) {
      const empty = document.createElement("div");
      empty.className = "modal-empty-notice";
      empty.textContent = "No matching commands found.";
      helpModalList.appendChild(empty);
      return;
    }
    filtered.forEach((cmd) => {
      const row = document.createElement("div");
      row.className = "slash-item";
      row.innerHTML = `
        <div class="slash-item-top">
          <span class="slash-item-name">${escapeHtml(cmd.name)}</span>
        </div>
        <div class="slash-item-desc">${escapeHtml(cmd.desc)}</div>
      `;
      row.addEventListener("click", () => {
        if (helpModal) helpModal.classList.add("hidden");
        if (cmd.name === "/audit") {
          openAuditModal();
        } else if (cmd.name === "/stop") {
          stopAgentLoop();
        } else if (cmd.name !== "/help") {
          promptInput.value = cmd.name;
          chatForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
        }
      });
      helpModalList.appendChild(row);
    });
  }

  function openHelpModal() {
    if (!helpModal) return;
    if (helpSearchInput) helpSearchInput.value = "";
    renderHelpModal("");
    helpModal.classList.remove("hidden");
  }

  if (helpBtn) helpBtn.addEventListener("click", () => {
    if (!helpModal) return;
    if (helpModal.classList.contains("hidden")) {
      openHelpModal();
    } else {
      helpModal.classList.add("hidden");
    }
  });
  if (closeHelpModalBtn) closeHelpModalBtn.addEventListener("click", () => helpModal?.classList.add("hidden"));
  if (helpSearchInput) {
    helpSearchInput.addEventListener("input", () => renderHelpModal(helpSearchInput.value));
  }

  // Security Enclave Audit Modal (/audit)
  async function openAuditModal() {
    if (!auditModal || !auditModalBody) return;
    const hasKey = Boolean(state.apiKey);
    const activeModel = state.model || DEFAULT_MODEL;
    let activeTabUrl = "Unavailable";
    try {
      const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tabs?.[0]?.url) activeTabUrl = tabs[0].url;
    } catch (err) {
      console.debug("[AuditModal] Unable to query active tab:", err);
    }
    auditModalBody.innerHTML = `
      <div class="doctor-check-item pass">
        <div class="doctor-check-header">
          <span class="doctor-check-title">Active Tab Scope</span>
          <span class="doctor-check-status-pill">Scoped</span>
        </div>
        <div class="doctor-check-msg">${escapeHtml(activeTabUrl)}</div>
      </div>
      <div class="doctor-check-item ${hasKey ? "pass" : "warn"}">
        <div class="doctor-check-header">
          <span class="doctor-check-title">API Key Mode</span>
          <span class="doctor-check-status-pill">${hasKey ? "Local" : "Proxy"}</span>
        </div>
        <div class="doctor-check-msg">${hasKey ? "Stored locally in Chrome extension storage on this device profile (not encrypted with a custom passphrase) and redacted from error logs." : "No local key saved. Requests route through the configured proxy endpoint."}</div>
      </div>
      <div class="doctor-check-item pass">
        <div class="doctor-check-header">
          <span class="doctor-check-title">Model &amp; Safety Enclave</span>
          <span class="doctor-check-status-pill">Active</span>
        </div>
        <div class="doctor-check-msg">Primary model: ${escapeHtml(activeModel)}. Untrusted page content is isolated inside per-request UUID enclaves, PII patterns are redacted, and banking/payment fields are blocked.</div>
      </div>
    `;
    auditModal.classList.remove("hidden");
  }
  if (closeAuditModalBtn) closeAuditModalBtn.addEventListener("click", () => auditModal?.classList.add("hidden"));

  // ==========================================================================
  // SYSTEM DOCTOR & PREFLIGHT CONTROLLER
  // ==========================================================================
  async function openDoctorDrawer() {
    if (doctorDrawer) {
      doctorDrawer.classList.remove("hidden");
      if (settingsDrawer) settingsDrawer.classList.add("hidden");
      if (historyDrawer) historyDrawer.classList.add("hidden");
      let needsLive = false;
      try {
        const res = await chrome.storage.local.get([STORAGE_KEY_KEY_VALIDATION, STORAGE_KEY_API_KEY]);
        const cached = res?.[STORAGE_KEY_KEY_VALIDATION];
        const key = (res?.[STORAGE_KEY_API_KEY] || "").trim();
        const fp = coreHelper()?.fingerprintApiKey?.(key) || "";
        const cachedFp = cached?.keyFingerprint || cached?.fingerprint || "";
        const fresh = cached && cachedFp === fp && (Date.now() - (cached.checkedAt || 0) < 30 * 60 * 1000);
        needsLive = Boolean(key && !fresh);
      } catch {}
      runPreflight({ forceLive: needsLive, allowLiveDebuggerProbe: false });
    }
  }

  function closeDoctorDrawer() {
    if (doctorDrawer) doctorDrawer.classList.add("hidden");
  }

  if (doctorBtn) {
    doctorBtn.addEventListener("click", () => {
      if (doctorDrawer.classList.contains("hidden")) {
        openDoctorDrawer();
      } else {
        closeDoctorDrawer();
      }
    });
  }
  if (closeDoctorBtn) closeDoctorBtn.addEventListener("click", closeDoctorDrawer);
  if (preflightDoctorBtn) preflightDoctorBtn.addEventListener("click", openDoctorDrawer);

  if (doctorRunTestBtn) {
    doctorRunTestBtn.addEventListener("click", () => {
      runPreflight({ forceLive: true, allowLiveDebuggerProbe: false });
      showToast("Diagnostic tests re-run");
    });
  }

  const doctorOpenCopilotBtn = document.getElementById("doctorOpenCopilotBtn");
  if (doctorOpenCopilotBtn) {
    doctorOpenCopilotBtn.addEventListener("click", () => {
      closeDoctorDrawer();
      toggleDiagnostic(true);
    });
  }

  if (doctorAutoFixBtn) {
    doctorAutoFixBtn.addEventListener("click", async () => {
      if (typeof globalThis.SidekickDoctor !== "undefined") {
        doctorAutoFixBtn.disabled = true;
        doctorAutoFixBtn.textContent = "⚡ Fixing…";
        try {
          const res = await globalThis.SidekickDoctor.autoFixAll();
          showToast(res.actionsTaken.length > 0 ? res.actionsTaken.join(" • ") : "No automatic fixes required.");
          renderDoctorReport(res.updatedPreflight);
        } catch (e) {
          showToast(`Fix error: ${e.message}`);
        } finally {
          doctorAutoFixBtn.disabled = false;
          doctorAutoFixBtn.textContent = "⚡ Auto-Fix All Issues";
        }
      }
    });
  }

  if (doctorSaveKeyBtn && doctorKeyInput) {
    doctorSaveKeyBtn.addEventListener("click", async () => {
      const key = doctorKeyInput.value.trim();
      if (!key) {
        showToast("Please enter an API key");
        return;
      }
      doctorSaveKeyBtn.disabled = true;
      doctorSaveKeyBtn.textContent = "Testing…";
      try {
        const verify = await verifyApiKey(key, state.model || DEFAULT_MODEL);
        await cacheKeyValidation(key, verify.valid, verify.valid ? { model: verify.model || state.model || DEFAULT_MODEL } : { error: verify.error, category: verify.category });
        if (!verify.valid) {
          showToast(`Verification failed: ${verify.error || 'Invalid key'}`);
          return;
        }
        await chrome.storage.local.set({ [STORAGE_KEY_API_KEY]: key });
        state.apiKey = key;
        if (apiKeyInput) apiKeyInput.value = key;
        syncOnboardingVisibility();
        showToast("Gemini key verified & connected!");
        if (doctorQuickKeySection) doctorQuickKeySection.classList.add("hidden");
        runPreflight({ forceLive: false, allowLiveDebuggerProbe: false });
      } catch (e) {
        showToast(`Save error: ${e.message}`);
      } finally {
        doctorSaveKeyBtn.disabled = false;
        doctorSaveKeyBtn.textContent = "Connect";
      }
    });
  }

  async function handleDoctorAction(actionId, checkData = {}) {
    if (actionId === "OPEN_SETTINGS_KEY") {
      closeDoctorDrawer();
      if (settingsDrawer) {
        loadSettings();
        settingsDrawer.classList.remove("hidden");
      }
      if (apiKeyInput) {
        apiKeyInput.focus();
        apiKeyInput.select();
      }
    } else if (actionId === "OPEN_TEST_PAGE") {
      const url = checkData.suggestedUrl || "https://en.wikipedia.org/wiki/Artificial_intelligence";
      if (chrome.tabs && chrome.tabs.create) {
        await chrome.tabs.create({ url, active: true });
        showToast("Opened test webpage: Wikipedia");
        setTimeout(() => runPreflight({ forceLive: false, allowLiveDebuggerProbe: false }), 1000);
      }
    } else if (actionId === "AUTO_INJECT_SCRIPT") {
      if (typeof globalThis.SidekickDoctor !== "undefined") {
        try {
          const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
          if (tab && tab.id) {
            await globalThis.SidekickDoctor.autoInjectContentScript(tab.id);
            showToast("Content script auto-injected successfully");
            runPreflight({ forceLive: false, allowLiveDebuggerProbe: false });
          }
        } catch (e) {
          showToast(`Injection failed: ${e.message}`);
        }
      }
    } else if (actionId === "OPEN_AI_STUDIO_QUOTA") {
      if (chrome.tabs && chrome.tabs.create) {
        chrome.tabs.create({ url: "https://aistudio.google.com/app/apikey" });
      }
    } else if (actionId === "TEST_API_KEY") {
      runPreflight({ forceLive: true, allowLiveDebuggerProbe: false });
    } else if (actionId === "TEST_DEBUGGER") {
      chrome.runtime.sendMessage({ type: "IS_DEBUGGER_BUSY" }, (busyRes) => {
        if (busyRes?.busy) {
          showToast("Debugger is busy with an active task. Try again when idle.");
          return;
        }
        runPreflight({ forceLive: false, allowLiveDebuggerProbe: true });
      });
    }
  }

  async function runPreflight(options = {}) {
    if (typeof globalThis.SidekickDoctor === "undefined") {
      return null;
    }

    try {
      const report = await globalThis.SidekickDoctor.runFullPreflight(options);
      activePreflightReport = report;

      // 1. Update Preflight Banner
      if (preflightAlertBanner) {
        if (report && !report.ready) {
          preflightAlertBanner.classList.remove("hidden");
          const failingCheck = report.checks.find(c => c.status === "FAIL") || report.checks.find(c => c.status === "WARN");
          if (failingCheck) {
            if (preflightBannerText) preflightBannerText.textContent = failingCheck.message;
            if (failingCheck.status === "FAIL") {
              preflightAlertBanner.classList.add("fail");
            } else {
              preflightAlertBanner.classList.remove("fail");
            }
            if (preflightActionBtn) {
              if (failingCheck.actionText) {
                preflightActionBtn.textContent = failingCheck.actionText;
                preflightActionBtn.onclick = () => handleDoctorAction(failingCheck.actionId, failingCheck);
                preflightActionBtn.classList.remove("hidden");
              } else {
                preflightActionBtn.classList.add("hidden");
              }
            }
          }
        } else {
          preflightAlertBanner.classList.add("hidden");
        }
      }

      // 2. Update Doctor Header Badge Dot
      if (doctorBadgeDot) {
        if (report && !report.ready) {
          doctorBadgeDot.classList.remove("hidden");
          if (report.failCount > 0) {
            doctorBadgeDot.classList.add("fail");
          } else {
            doctorBadgeDot.classList.remove("fail");
          }
        } else {
          doctorBadgeDot.classList.add("hidden");
        }
      }

      // 3. Update Doctor Drawer
      renderDoctorReport(report);
      return report;
    } catch (e) {
      console.warn("Preflight error:", e);
      return null;
    }
  }

  function renderDoctorReport(report) {
    if (!report) return;

    if (doctorOverallBadge) {
      doctorOverallBadge.className = `doctor-status-badge ${report.ready ? "pass" : (report.failCount > 0 ? "fail" : "warn")}`;
      doctorOverallBadge.textContent = report.ready ? "Healthy ✓" : `${report.failCount + report.warnCount} Issues`;
    }

    if (doctorSummaryHeadline) {
      doctorSummaryHeadline.textContent = report.summary;
    }

    if (doctorSummarySub) {
      const ts = new Date(report.timestamp).toLocaleTimeString();
      doctorSummarySub.textContent = `Audited at ${ts} (${report.passCount} passed, ${report.failCount} failed, ${report.warnCount} warnings)`;
    }

    if (doctorChecksList && Array.isArray(report.checks)) {
      doctorChecksList.innerHTML = "";
      report.checks.forEach(check => {
        const item = document.createElement("div");
        const statusLower = escapeHtml((check.status || "info").toLowerCase().replace(/[^a-z0-9_-]/g, ""));
        item.className = `doctor-check-item ${statusLower}`;

        let actionHtml = "";
        if (check.actionText && check.actionId) {
          actionHtml = `
            <div class="doctor-check-action-row">
              <button type="button" class="doctor-item-action-btn" data-action="${escapeHtml(String(check.actionId))}">${escapeHtml(check.actionText)}</button>
            </div>
          `;
        }

        const statusText = String(check.status || "Info");
        const prettyStatus = statusText.charAt(0).toUpperCase() + statusText.slice(1).toLowerCase();
        item.innerHTML = `
          <div class="doctor-check-header">
            <span class="doctor-check-title">${escapeHtml(check.title)}</span>
            <span class="doctor-check-status-pill">${escapeHtml(prettyStatus)}</span>
          </div>
          <div class="doctor-check-msg">${escapeHtml(check.message)}</div>
          ${actionHtml}
        `;

        const btn = item.querySelector(".doctor-item-action-btn");
        if (btn) {
          btn.addEventListener("click", () => handleDoctorAction(check.actionId, check));
        }

        doctorChecksList.appendChild(item);
      });
    }

    // Show quick key box if key is missing
    const keyCheck = report.checks.find(c => c.id === "api_key");
    if (doctorQuickKeySection) {
      if (keyCheck && !keyCheck.valid) {
        doctorQuickKeySection.classList.remove("hidden");
      } else {
        doctorQuickKeySection.classList.add("hidden");
      }
    }
  }

  // Tab Groups Bar & Strict Workgroup Isolation
  const bannerAddTabBtn = document.getElementById("bannerAddTabBtn");
  const bannerSwitchTabBtn = document.getElementById("bannerSwitchTabBtn");
  const addActiveTabBtn = document.getElementById("addActiveTabBtn");
  const createBindGroupBtn = document.getElementById("createBindGroupBtn");
  const unbindGroupBtn = document.getElementById("unbindGroupBtn");

  function updateTabGroupUI(s) {
    if (!s) return;
    if (groupTitleLabel) groupTitleLabel.textContent = s.groupTitle || "Si";
    if (groupTabCount) {
      const count = s.tabs?.length || 0;
      groupTabCount.textContent = `${count} ${count === 1 ? "tab" : "tabs"}`;
    }
    if (isolationToggle) isolationToggle.checked = s.isolationEnabled === true;

    // Strict Isolation Guard Banner:
    // When isolation is active and current tab is outside "Si", lock automation and show banner
    if (isolationWarningBanner) {
      if (s.isConfigured && s.isolationEnabled && !s.isCurrentTabInGroup) {
        isolationWarningBanner.classList.remove("hidden");
        if (sendBtn) sendBtn.title = "Automation locked: current tab is outside the Si tab group.";
      } else {
        isolationWarningBanner.classList.add("hidden");
        if (sendBtn) sendBtn.title = "Send prompt";
      }
    }

    // Populate drawer groupTabsList
    const groupTabsList = document.getElementById("groupTabsList");
    if (groupTabsList && s.tabs) {
      groupTabsList.innerHTML = "";
      if (s.tabs.length === 0) {
        groupTabsList.innerHTML = `<div class="empty-tabs-notice">No tabs in Si group yet.</div>`;
      } else {
        s.tabs.forEach((tab) => {
          const row = document.createElement("div");
          row.className = `group-tab-row${tab.active ? " active-tab" : ""}`;
          row.innerHTML = `
            <span class="tab-title-text" title="${escapeHtml(tab.url)}">${escapeHtml(tab.title)}</span>
            ${tab.active ? '<span class="group-tab-active-label">Active</span>' : ""}
          `;
          row.addEventListener("click", () => {
            chrome.tabs.update(tab.id, { active: true });
          });
          groupTabsList.appendChild(row);
        });
      }
    }
  }

  async function refreshTabGroupBar() {
    chrome.runtime.sendMessage({ type: "GET_MANAGED_GROUP_STATE" }, (res) => {
      if (res?.state) {
        updateTabGroupUI(res.state);
      }
    });
  }
  refreshTabGroupBar();

  if (groupBadgeBtn) {
    groupBadgeBtn.addEventListener("click", () => {
      tabGroupDrawer.classList.toggle("hidden");
    });
  }
  if (closeGroupDrawerBtn) closeGroupDrawerBtn.addEventListener("click", () => tabGroupDrawer.classList.add("hidden"));

  if (newGroupTabBtn) {
    newGroupTabBtn.addEventListener("click", () => {
      chrome.tabs.create({ url: "https://www.google.com" }, (tab) => {
        if (chrome.runtime.lastError || !tab?.id) {
          showToast("Could not open a new tab right now.");
          return;
        }
        chrome.runtime.sendMessage({ type: "ADD_TAB_TO_MANAGED_GROUP", tabId: tab.id }, (res) => {
          if (res?.state) updateTabGroupUI(res.state);
        });
      });
    });
  }

  if (bannerAddTabBtn) {
    bannerAddTabBtn.addEventListener("click", () => {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (tabs[0]) {
          chrome.runtime.sendMessage({ type: "ADD_TAB_TO_MANAGED_GROUP", tabId: tabs[0].id }, (res) => {
            if (res?.state) updateTabGroupUI(res.state);
            showToast("Added active tab to Si");
          });
        }
      });
    });
  }

  if (bannerSwitchTabBtn) {
    bannerSwitchTabBtn.addEventListener("click", () => {
      chrome.runtime.sendMessage({ type: "GET_MANAGED_GROUP_STATE" }, (res) => {
        if (res?.state?.tabs?.[0]) {
          chrome.tabs.update(res.state.tabs[0].id, { active: true });
        }
      });
    });
  }

  if (addActiveTabBtn) {
    addActiveTabBtn.addEventListener("click", () => {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (tabs[0]) {
          chrome.runtime.sendMessage({ type: "ADD_TAB_TO_MANAGED_GROUP", tabId: tabs[0].id }, (res) => {
            if (res?.state) updateTabGroupUI(res.state);
            showToast("Added active tab to Si");
          });
        }
      });
    });
  }

  if (createBindGroupBtn) {
    createBindGroupBtn.addEventListener("click", () => {
      chrome.runtime.sendMessage({ type: "CREATE_OR_BIND_GROUP", params: { title: "Si", color: "grey" } }, (res) => {
        if (res?.state) updateTabGroupUI(res.state);
        showToast("Si group bound and active");
      });
    });
  }

  if (unbindGroupBtn) {
    unbindGroupBtn.addEventListener("click", () => {
      chrome.runtime.sendMessage({ type: "UNBIND_MANAGED_GROUP" }, (res) => {
        if (res?.state) updateTabGroupUI(res.state);
        else refreshTabGroupBar();
        showToast("Group unbound and isolation turned off");
      });
    });
  }

  if (isolationToggle) {
    isolationToggle.addEventListener("change", (e) => {
      chrome.runtime.sendMessage({ type: "SET_GROUP_ISOLATION", enabled: e.target.checked }, (res) => {
        if (res?.state) updateTabGroupUI(res.state);
        showToast(e.target.checked ? "Strict isolation active" : "Isolation disabled");
      });
    });
  }

  // Unified Slash Command Registry (synced with SidekickCore.COMMAND_REGISTRY — 29 live commands)
  const SLASH_COMMANDS = (typeof globalThis !== "undefined" && Array.isArray(globalThis.SidekickCore?.COMMAND_REGISTRY))
    ? globalThis.SidekickCore.COMMAND_REGISTRY
    : [
        { id: "summarize", name: "/summarize", aliases: ["/sum", "/brief"], tier: 1, desc: "Summarize the active webpage with verbatim citations", syntax: "/summarize [tldr|bullets|deep]" },
        { id: "cite", name: "/cite", aliases: ["/evidence"], tier: 1, desc: "Find verbatim supporting quotes on the page", syntax: "/cite <topic>" },
        { id: "explain", name: "/explain", aliases: ["/eli5"], tier: 1, desc: "Explain a concept or selected text in plain English", syntax: "/explain [term]" },
        { id: "actions", name: "/actions", aliases: ["/scan"], tier: 1, desc: "List interactive elements and coordinates on the page", syntax: "/actions" },
        { id: "copy", name: "/copy", aliases: ["/export"], tier: 1, desc: "Copy or export chat/tables (last|all|md|json|csv)", syntax: "/copy [last|all|md|json|csv]" },
        { id: "clear", name: "/clear", aliases: ["/reset", "/new"], tier: 1, desc: "Start a fresh chat session", syntax: "/clear" },
        { id: "help", name: "/help", aliases: ["/shortcuts"], tier: 1, desc: "Open the command cheat sheet", syntax: "/help" },
        { id: "click", name: "/click", aliases: [], tier: 2, desc: "Click an element by label via trusted CDP mouse", syntax: "/click <label>" },
        { id: "fill", name: "/fill", aliases: ["/type"], tier: 2, desc: "Type text into a field (field = value)", syntax: "/fill <field> = <value>" },
        { id: "hover", name: "/hover", aliases: [], tier: 2, desc: "Hover over a menu or tooltip trigger", syntax: "/hover <label>" },
        { id: "key", name: "/key", aliases: ["/shortcut"], tier: 2, desc: "Press a special key or shortcut (e.g. Tab, Ctrl+A)", syntax: "/key <key|Ctrl+Key>" },
        { id: "scroll", name: "/scroll", aliases: [], tier: 2, desc: "Scroll viewport (down|up|top|bottom)", syntax: "/scroll [down|up|top|bottom]" },
        { id: "extract", name: "/extract", aliases: ["/scrape"], tier: 2, desc: "Extract structured tables, links, or JSON", syntax: "/extract [table|links|json|csv]" },
        { id: "compare-tabs", name: "/compare-tabs", aliases: ["/tabs"], tier: 2, desc: "Read and compare all tabs in the active scope", syntax: "/compare-tabs [focus]" },
        { id: "paginate", name: "/paginate", aliases: [], tier: 2, desc: "Crawl Next-page listings and deduplicate rows", syntax: "/paginate [maxPages]" },
        { id: "speak", name: "/speak", aliases: ["/tts"], tier: 2, desc: "Read the last answer aloud", syntax: "/speak [stop]" },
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

  function renderSlashList(filter = "") {
    if (!slashList) return;
    slashList.innerHTML = "";
    const term = String(filter || "").toLowerCase();
    const filtered = SLASH_COMMANDS.filter((cmd) =>
      !term ||
      cmd.name.toLowerCase().includes(term) ||
      (cmd.desc || "").toLowerCase().includes(term) ||
      (Array.isArray(cmd.aliases) && cmd.aliases.some((a) => a.toLowerCase().includes(term)))
    );
    filtered.forEach((cmd) => {
      const item = document.createElement("div");
      item.className = "slash-item";
      item.innerHTML = `
        <div class="slash-item-top">
          <span class="slash-item-name">${escapeHtml(cmd.name)}</span>
          <span class="slash-item-tier">T${cmd.tier || 1}</span>
        </div>
        <div class="slash-item-desc">${escapeHtml(cmd.desc || "")}</div>
      `;
      item.addEventListener("click", () => {
        slashMenu.classList.add("hidden");
        const needsArg = /<[a-z]/i.test(cmd.syntax || "");
        if (needsArg) {
          promptInput.value = `${cmd.name} `;
          promptInput.focus();
        } else {
          promptInput.value = cmd.name;
          chatForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
        }
      });
      slashList.appendChild(item);
    });
  }

  if (toggleSlashBtn) {
    toggleSlashBtn.addEventListener("click", () => {
      renderSlashList("");
      slashMenu.classList.toggle("hidden");
    });
  }

  promptInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      chatForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    }
  });

  promptInput.addEventListener("focus", () => {
    if (composerBox) composerBox.classList.add("focused");
    refreshSelectionQuoteBanner();
  });

  // Selection Quote Banner, Wordmark Rename, and Speech Bar controls
  function clearActiveSelectionQuote(rememberDismissed = true) {
    if (rememberDismissed && activeSelectedQuote) {
      dismissedQuoteText = activeSelectedQuote;
    }
    activeSelectedQuote = "";
    if (selectionQuoteText) selectionQuoteText.textContent = "";
    if (selectionBanner) selectionBanner.classList.add("hidden");
  }

  async function refreshSelectionQuoteBanner() {
    if (!selectionBanner || !selectionQuoteText) return;
    try {
      const tab = await getActiveTabSafe();
      if (!tab?.id) return;
      chrome.tabs.sendMessage(tab.id, { action: "GET_SELECTION_TEXT" }, { frameId: 0 }, (res) => {
        if (chrome.runtime.lastError || !res?.hasSelection || !res.text) {
          if (!activeSelectedQuote) selectionBanner.classList.add("hidden");
          return;
        }
        const cleaned = String(res.text).trim();
        if (!cleaned || cleaned === dismissedQuoteText) return;
        activeSelectedQuote = cleaned;
        selectionQuoteText.textContent = `"${cleaned.slice(0, 140)}${cleaned.length > 140 ? "…" : ""}"`;
        selectionBanner.classList.remove("hidden");
      });
    } catch {}
  }

  if (clearSelectionBtn) {
    clearSelectionBtn.addEventListener("click", () => clearActiveSelectionQuote(true));
  }

  if (stopSpeechBtn) {
    stopSpeechBtn.addEventListener("click", () => {
      try { if (activeTtsAudio) { activeTtsAudio.pause(); activeTtsAudio = null; } } catch {}
      try { if (typeof window !== "undefined" && window.speechSynthesis) window.speechSynthesis.cancel(); } catch {}
      if (speechBar) speechBar.classList.add("hidden");
    });
  }

  if (wordmarkWrapper && renameInput) {
    const commitRename = () => {
      const val = renameInput.value.trim().slice(0, 32);
      renameInput.classList.add("hidden");
      wordmarkWrapper.classList.remove("hidden");
      if (val) {
        wordmarkWrapper.textContent = val;
        chrome.storage.local.set({ [STORAGE_KEY_CUSTOM_TITLE]: val }).catch(() => {});
      } else {
        wordmarkWrapper.innerHTML = defaultWordmarkHtml;
        chrome.storage.local.remove([STORAGE_KEY_CUSTOM_TITLE]).catch(() => {});
      }
    };
    wordmarkWrapper.addEventListener("click", () => {
      renameInput.value = (wordmarkWrapper.textContent || "").replace(/\s+/g, " ").trim();
      wordmarkWrapper.classList.add("hidden");
      renameInput.classList.remove("hidden");
      renameInput.focus();
      renameInput.select();
    });
    renameInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        commitRename();
      } else if (e.key === "Escape") {
        e.stopPropagation();
        renameInput.classList.add("hidden");
        wordmarkWrapper.classList.remove("hidden");
      }
    });
    renameInput.addEventListener("blur", commitRename);
  }

  promptInput.addEventListener("blur", () => {
    if (composerBox) composerBox.classList.remove("focused");
  });

  promptInput.addEventListener("input", () => {
    const val = promptInput.value;
    if (val.startsWith("/")) {
      renderSlashList(val);
      slashMenu.classList.remove("hidden");
    } else {
      slashMenu.classList.add("hidden");
    }
  });

  // Toast Notification Helper
  let toastTimerId = null;
  function showToast(msg) {
    if (!toastNotification) return;
    if (toastTimerId) clearTimeout(toastTimerId);
    toastNotification.textContent = msg;
    toastNotification.classList.remove("hidden");
    toastTimerId = setTimeout(() => {
      toastNotification.classList.add("hidden");
      toastTimerId = null;
    }, 2800);
  }

  function escapeHtml(str) {
    if (!str || typeof str !== "string") return "";
    return str
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  // ==========================================================================
  // 6. INITIALIZATION & BACKGROUND SYNCHRONIZATION
  // ==========================================================================
  // Listen for agent updates broadcast from background.js
  if (chrome?.runtime?.onMessage?.addListener) {
    chrome.runtime.onMessage.addListener((msg) => {
      if (msg.type === "AGENT_STATE_UPDATED" && msg.state) {
        renderAgentState(msg.state);
      }
      if (msg.type === "AGENT_DEGRADED_NOTICE" && msg.warning) {
        showToast(msg.warning);
      }
      if (msg.type === "TAB_GROUP_STATE_UPDATED" && msg.state) {
        updateTabGroupUI(msg.state);
      }
      if (msg.type === "DOCTOR_ALERT") {
        runPreflight({ forceLive: false, allowLiveDebuggerProbe: false });
        if (msg.issue === "PROXY_ERROR" || String(msg.issue || "").startsWith("PROXY_")) {
          appendDiagnosticCard(
            "Server Proxy Error",
            msg.message || "Could not reach your configured Server Proxy URL.",
            "Open Settings",
            () => handleDoctorAction("OPEN_SETTINGS_KEY")
          );
        } else if (msg.issue === "MISSING_KEY") {
          appendDiagnosticCard(
            "Gemini API Key Required",
            msg.message || "Autonomous browser actions require a Google AI Studio Gemini API key.",
            "Configure API Key",
            () => handleDoctorAction("OPEN_SETTINGS_KEY")
          );
        } else if (msg.issue === "RESTRICTED_TAB") {
          appendDiagnosticCard(
            "Page Restricted by Chrome",
            msg.message || "Chrome blocks extensions from automating internal pages.",
            "Open Test Webpage (Wikipedia)",
            () => handleDoctorAction("OPEN_TEST_PAGE")
          );
        }
      }
      if (msg.type === "JS_DIALOG_OPENING" && msg.dialog) {
        activePendingJsDialog = msg.dialog;
        if (safetyModal && safetyActionDesc) {
          safetyActionDesc.textContent = `Browser ${msg.dialog.type} dialog: "${msg.dialog.message}"`;
          if (safetyStepBadge) safetyStepBadge.textContent = "JS Dialog";
          if (approveActionBtn) approveActionBtn.textContent = "Accept (OK)";
          if (denyActionBtn) denyActionBtn.textContent = "Dismiss (Cancel)";
          safetyModal.classList.remove("hidden");
        }
      }
      if (msg.type === "JS_DIALOG_CLOSED") {
        activePendingJsDialog = null;
        if (safetyModal && safetyStepBadge?.textContent === "JS Dialog") {
          safetyModal.classList.add("hidden");
          if (approveActionBtn) approveActionBtn.textContent = "Approve & Execute";
          if (denyActionBtn) denyActionBtn.textContent = "Deny Action";
        }
      }
      if (msg.type === "EXTERNAL_PROMPT" && msg.prompt) {
        promptInput.value = msg.prompt;
        chatForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
      }
      if (msg.type === "WATCHER_CHANGED" && msg.watcher) {
        showToast(`Watcher changed: ${msg.watcher.label}`);
      }
    });
  }

  // Active tab listeners for passive-only preflight monitoring (zero live API/debugger probes)
  if (chrome?.tabs?.onActivated) {
    chrome.tabs.onActivated.addListener(() => {
      dismissedQuoteText = "";
      runPreflight({ forceLive: false, allowLiveDebuggerProbe: false });
      refreshSelectionQuoteBanner();
    });
  }
  if (chrome?.tabs?.onUpdated) {
    chrome.tabs.onUpdated.addListener((_tabId, changeInfo) => {
      if (changeInfo.status === "complete" || changeInfo.url) {
        runPreflight({ forceLive: false, allowLiveDebuggerProbe: false });
      }
    });
  }

  // Listen to chrome.storage.session changes
  if (chrome.storage && chrome.storage.session) {
    chrome.storage.session.onChanged.addListener((changes) => {
      if (changes.sidekickAgentState?.newValue) {
        renderAgentState(changes.sidekickAgentState.newValue);
      }
    });

    // Query active state on startup to recover seamlessly
    chrome.storage.session.get("sidekickAgentState", (res) => {
      if (res?.sidekickAgentState) {
        renderAgentState(res.sidekickAgentState);
      } else {
        chrome.runtime.sendMessage({ type: "GET_AGENT_STATE" }, (stateRes) => {
          if (stateRes?.state) renderAgentState(stateRes.state);
        });
      }
    });
  }

  // Diorama backdrop is pure CSS/img with zero WebGL startup overhead

  // ==========================================================================
  // 7. HIDDEN DIAGNOSTIC COPILOT (Toggled via Ctrl+Shift+D / Cmd+Shift+D)
  // ==========================================================================
  const diagnosticOverlay = document.getElementById("diagnosticOverlay");
  const diagnosticBackdrop = document.getElementById("diagnosticBackdrop");
  const closeDiagnosticBtn = document.getElementById("closeDiagnosticBtn");
  const diagnosticForm = document.getElementById("diagnosticForm");
  const diagnosticInput = document.getElementById("diagnosticInput");
  const diagnosticLog = document.getElementById("diagnosticLog");
  const diagnosticSendBtn = document.getElementById("diagnosticSendBtn");
  const diagnosticHealthStatus = document.getElementById("diagnosticHealthStatus");

  let diagnosticHistory = [];

  async function fetchWithTimeout(url, opts = {}, timeoutMs = 8000) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const auth = await getProxyAuthHeaders(url);
      return await fetch(url, { ...opts, headers: { ...(opts.headers || {}), ...auth }, signal: ctrl.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  // Access token header for the user's own server; empty for any other origin
  async function getProxyAuthHeaders(url) {
    const saved = normalizeProxy(String((await getStoredSetting(STORAGE_KEY_PROXY_URL, "")) || ""));
    const secret = await getStoredSetting(STORAGE_KEY_PROXY_SECRET, "");
    return globalThis.SidekickCore?.buildProxyAuthHeaders?.(url, saved.ok ? saved.url : "", secret) || {};
  }

  async function resolveDiagnosticProxyUrl() {
    const raw = (await getStoredSetting(STORAGE_KEY_PROXY_URL, "http://localhost:3000")) || "http://localhost:3000";
    const norm = normalizeProxy(raw);
    return norm.ok && norm.url ? norm.url : "http://localhost:3000";
  }

  function toggleDiagnostic(show) {
    if (!diagnosticOverlay) return;
    const isCurrentlyHidden = diagnosticOverlay.classList.contains("hidden");
    const willShow = show !== undefined ? show : isCurrentlyHidden;
    if (willShow) {
      diagnosticOverlay.classList.remove("hidden");
      checkDiagnosticServerHealth();
      setTimeout(() => diagnosticInput?.focus(), 50);
    } else {
      diagnosticOverlay.classList.add("hidden");
    }
  }

  async function checkDiagnosticServerHealth() {
    if (!diagnosticHealthStatus) return;
    const proxyUrl = await resolveDiagnosticProxyUrl();
    try {
      const res = await fetchWithTimeout(`${proxyUrl}/api/health`, {}, 8000);
      if (res.ok) {
        const data = await res.json();
        diagnosticHealthStatus.textContent = `Server: Online • Key: ${data.hasApiKey ? 'Injected' : 'Missing'} • Model: ${state.model || DEFAULT_MODEL}`;
        diagnosticHealthStatus.style.color = '#8db39b';
      } else {
        diagnosticHealthStatus.textContent = `Server: HTTP ${res.status}`;
        diagnosticHealthStatus.style.color = '#d4a96a';
      }
    } catch {
      diagnosticHealthStatus.textContent = "Optional diagnostic server offline";
      diagnosticHealthStatus.style.color = '#c98888';
    }
  }

  async function getStoredSetting(key, fallback) {
    return new Promise((resolve) => {
      chrome.storage.local.get(key, (items) => {
        resolve(items[key] || fallback);
      });
    });
  }

  function appendDiagnosticMessage(sender, text, isUser) {
    if (!diagnosticLog) return;
    const msgDiv = document.createElement("div");
    msgDiv.className = `diagnostic-msg ${isUser ? 'user' : 'assistant'}`;
    const senderDiv = document.createElement("div");
    senderDiv.className = "diagnostic-sender";
    senderDiv.textContent = sender;
    const bubbleDiv = document.createElement("div");
    bubbleDiv.className = "diagnostic-bubble";
    bubbleDiv.textContent = text;
    msgDiv.appendChild(senderDiv);
    msgDiv.appendChild(bubbleDiv);
    diagnosticLog.appendChild(msgDiv);
    diagnosticLog.scrollTop = diagnosticLog.scrollHeight;
  }

  diagnosticForm?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const query = diagnosticInput.value.trim();
    if (!query) return;

    appendDiagnosticMessage("You", query, true);
    diagnosticInput.value = "";
    diagnosticSendBtn.disabled = true;

    diagnosticHistory.push({ role: "user", text: query });

    // Gather runtime context
    let activeTabContext = null;
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab) {
        activeTabContext = {
          tabId: tab.id,
          title: tab.title,
          url: tab.url,
          status: tab.status,
          incognito: tab.incognito,
        };
      }
    } catch {}

    const proxyUrl = await resolveDiagnosticProxyUrl();

    try {
      const res = await fetchWithTimeout(`${proxyUrl}/api/diagnostic-chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          message: query,
          history: diagnosticHistory,
          context: {
            activeTab: activeTabContext,
            agentState: currentAgentState,
            model: state.model || DEFAULT_MODEL,
          },
        }),
      }, 8000);

      const data = await res.json();
      if (res.ok && data.answer) {
        appendDiagnosticMessage("Diagnostic Copilot", data.answer, false);
        diagnosticHistory.push({ role: "assistant", text: data.answer });
      } else {
        const errMsg = data.error || `HTTP ${res.status} diagnostic failure`;
        appendDiagnosticMessage("Diagnostic Copilot", `Diagnosis error: ${errMsg}`, false);
      }
    } catch {
      appendDiagnosticMessage(
        "Diagnostic Copilot",
        `Optional diagnostic server at ${proxyUrl} is offline or unreachable. Normal Sidekick features work directly with your Gemini API key.`,
        false
      );
    } finally {
      diagnosticSendBtn.disabled = false;
      diagnosticInput.focus();
    }
  });

  closeDiagnosticBtn?.addEventListener("click", () => toggleDiagnostic(false));
  diagnosticBackdrop?.addEventListener("click", () => toggleDiagnostic(false));

  // Unified key handler: Ctrl+Shift+D / Cmd+Shift+D for diagnostic overlay; Escape closes topmost overlay first
  function closeTopmostOverlay() {
    const overlays = [
      diagnosticOverlay,
      helpModal,
      auditModal,
      settingsDrawer,
      historyDrawer,
      doctorDrawer,
      tabGroupDrawer,
      slashMenu
    ];
    for (const el of overlays) {
      if (el && !el.classList.contains("hidden")) {
        el.classList.add("hidden");
        return true;
      }
    }
    return false;
  }

  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && (e.key === "D" || e.key === "d")) {
      e.preventDefault();
      toggleDiagnostic();
      return;
    }
    if (e.key === "Escape") {
      if (closeTopmostOverlay()) {
        e.preventDefault();
        return;
      }
      if (isAgentActivelyRunning()) {
        stopAgentLoop();
      }
    }
  });

  // ==========================================================================
  // 7. v1.2.0 CAPABILITIES: STREAMING, EXPORTS, TTS/STT, DOCS, WORKFLOWS & COMMANDS
  // ==========================================================================
  let activePendingJsDialog = null;
  let activeAttachment = null;
  let activeSpeechRecognition = null;

  function copyTextToClipboard(val, notice = "Copied") {
    try {
      if (navigator?.clipboard?.writeText) {
        navigator.clipboard.writeText(String(val || "")).then(() => showToast(notice)).catch(() => showToast("Copy failed"));
      }
    } catch {
      showToast("Copy unavailable");
    }
  }

  function downloadTextFile(filename, content, mimeType = "text/plain") {
    try {
      const blob = new Blob([String(content || "")], { type: mimeType });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      showToast(`Exported ${filename}`);
    } catch (err) {
      showToast(`Export failed: ${err.message}`);
    }
  }

  function formatMarkdownExport(msgs) {
    if (globalThis.SidekickCore?.exportMessagesToMarkdown) {
      return globalThis.SidekickCore.exportMessagesToMarkdown(msgs, { title: "Conversation" });
    }
    return msgs.map((m) => `### ${m.role}\n${m.text}`).join("\n\n");
  }

  let activeTtsAudio = null;
  let activeTtsObjectUrl = null;
  let activeMicRecorder = null;
  let activeMicStream = null;
  let activeLiveWs = null;
  let activeLiveCaptureCtx = null;
  let activeLiveWorklet = null;
  let activeLiveStream = null;
  let activeLivePlayCtx = null;
  let activeLiveNextPlayTime = 0;
  const activeLiveSources = new Set();

  function arrayBufferToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    let bin = "";
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  function base64ToUint8Array(b64) {
    const bin = atob(b64);
    const len = bin.length;
    const out = new Uint8Array(len);
    for (let i = 0; i < len; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  async function speakTextAloud(text) {
    const cleanText = String(text || "").trim().slice(0, 4000);
    if (!cleanText) return;
    try {
      if (activeTtsAudio) { activeTtsAudio.pause(); activeTtsAudio = null; }
      if (activeTtsObjectUrl) { URL.revokeObjectURL(activeTtsObjectUrl); activeTtsObjectUrl = null; }
      if (window.speechSynthesis) window.speechSynthesis.cancel();
    } catch {}

    speechBar?.classList.remove("hidden");
    try {
      const proxyUrl = await resolveDiagnosticProxyUrl();
      const res = await fetchWithTimeout(`${proxyUrl}/api/tts`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: cleanText,
          voiceName: "Kore",
          model: "gemini-3.8-flash-lite-tts",
          ...(state.apiKey ? { apiKey: state.apiKey } : {})
        })
      }, 25000);
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.audioBase64) {
        const bytes = base64ToUint8Array(data.audioBase64);
        const blob = new Blob([bytes], { type: data.mimeType || "audio/wav" });
        const objUrl = URL.createObjectURL(blob);
        activeTtsObjectUrl = objUrl;
        const audio = new Audio(objUrl);
        activeTtsAudio = audio;
        audio.onended = () => {
          speechBar?.classList.add("hidden");
          if (activeTtsObjectUrl) { URL.revokeObjectURL(activeTtsObjectUrl); activeTtsObjectUrl = null; }
          activeTtsAudio = null;
        };
        audio.onerror = () => {
          speechBar?.classList.add("hidden");
          if (activeTtsObjectUrl) { URL.revokeObjectURL(activeTtsObjectUrl); activeTtsObjectUrl = null; }
          activeTtsAudio = null;
        };
        await audio.play();
        return;
      }
      throw new Error(data?.error || `TTS HTTP ${res.status}`);
    } catch (err) {
      if (window.speechSynthesis) {
        try {
          const utt = new SpeechSynthesisUtterance(cleanText);
          utt.rate = 1.02;
          utt.onend = () => speechBar?.classList.add("hidden");
          utt.onerror = () => speechBar?.classList.add("hidden");
          window.speechSynthesis.speak(utt);
          return;
        } catch {}
      }
      speechBar?.classList.add("hidden");
      showToast(err?.message || "Speech synthesis unavailable");
    }
  }

  async function exportActivePageTables(format = "csv") {
    const tab = await getActiveTabSafe();
    if (!tab?.id) return showToast("No active tab");
    chrome.runtime.sendMessage({ type: "RUN_EXPORT_TABLES", tabId: tab.id }, (res) => {
      if (!res?.success || !Array.isArray(res.tables) || res.tables.length === 0) {
        return showToast("No HTML tables found on this page.");
      }
      if (format === "json") {
        downloadTextFile(`tables-${Date.now()}.json`, JSON.stringify(res.tables, null, 2), "application/json");
      } else {
        const csvChunks = res.tables.map((t) =>
          globalThis.SidekickCore?.exportTableToCsv
            ? globalThis.SidekickCore.exportTableToCsv(t.headers || [], t.rows || [])
            : ""
        ).filter(Boolean).join("\n\n");
        downloadTextFile(`tables-${Date.now()}.csv`, csvChunks, "text/csv;charset=utf-8");
      }
    });
  }

  function runStreamingAnswer({ prompt, systemInstruction = "", screenshotDataUrl, verifyWeb = false }) {
    if (!chrome?.runtime?.connect) {
      appendAssistantMessage("Streaming port unavailable in this preview context.", `str_err_${Date.now()}`, true);
      return;
    }
    const requestId = `stream_${Date.now()}`;
    const msgId = `stream_msg_${Date.now()}`;
    if (emptyState) emptyState.classList.add("hidden");
    const row = document.createElement("div");
    row.className = "message-row assistant";
    row.setAttribute("data-msg-id", msgId);
    row.innerHTML = `<div class="message-bubble assistant-bubble"><div class="message-content"></div></div>`;
    const contentEl = row.querySelector(".message-content");
    if (contentEl) contentEl.textContent = "Thinking…";
    messagesList.appendChild(row);
    scrollToBottom(false);

    isLocalRequestBusy = true;
    setSendBusy(true);
    let accumulated = "";
    const port = chrome.runtime.connect({ name: "sidekick-stream" });
    port.onMessage.addListener((m) => {
      if (m.requestId !== requestId) return;
      if (m.type === "STREAM_DELTA" && m.delta) {
        accumulated += m.delta;
        if (contentEl) contentEl.textContent = accumulated;
        scrollToBottom(false);
      } else if (m.type === "STREAM_DONE") {
        isLocalRequestBusy = false;
        setSendBusy(false);
        row.remove();
        appendAssistantMessage(m.text || accumulated || "(No output)", msgId, false, false, {
          citations: Array.isArray(m.citations) ? m.citations : []
        });
        try { port.disconnect(); } catch {}
      } else if (m.type === "STREAM_ERROR") {
        isLocalRequestBusy = false;
        setSendBusy(false);
        row.remove();
        appendAssistantMessage(`Error: ${m.error || "Streaming failed"}`, msgId, true);
        try { port.disconnect(); } catch {}
      }
    });
    port.postMessage({ type: "START_STREAM", requestId, prompt, systemInstruction, screenshotDataUrl, verifyWeb });
  }

  // Composer Attachment + Drag & Drop
  const attachFileBtn = document.getElementById("attachFileBtn");
  const fileUploadInput = document.getElementById("fileUploadInput");
  const attachmentBar = document.getElementById("attachmentBar");
  const attachmentLabel = document.getElementById("attachmentLabel");
  const clearAttachmentBtn = document.getElementById("clearAttachmentBtn");
  const composerDropOverlay = document.getElementById("composerDropOverlay");

  function clearActiveAttachment() {
    activeAttachment = null;
    if (attachmentBar) attachmentBar.classList.add("hidden");
    if (attachmentLabel) attachmentLabel.textContent = "";
    if (fileUploadInput) fileUploadInput.value = "";
  }

  async function ingestLocalFile(file) {
    if (!file) return;
    if (!globalThis.SidekickDocParser?.parseLocalFile) {
      showToast("Document parser unavailable.");
      return;
    }
    try {
      const parsed = await globalThis.SidekickDocParser.parseLocalFile(file);
      activeAttachment = parsed;
      if (attachmentLabel) attachmentLabel.textContent = `${parsed.name} (${parsed.kind})`;
      if (attachmentBar) attachmentBar.classList.remove("hidden");
      showToast(`Attached ${parsed.name}`);
    } catch (err) {
      showToast(err.message || "Could not read file");
    }
  }

  if (attachFileBtn && fileUploadInput) {
    attachFileBtn.addEventListener("click", () => fileUploadInput.click());
    fileUploadInput.addEventListener("change", () => ingestLocalFile(fileUploadInput.files?.[0]));
  }
  if (clearAttachmentBtn) clearAttachmentBtn.addEventListener("click", clearActiveAttachment);

  if (composerBox) {
    composerBox.addEventListener("dragover", (e) => {
      e.preventDefault();
      composerDropOverlay?.classList.remove("hidden");
    });
    composerBox.addEventListener("dragleave", () => {
      composerDropOverlay?.classList.add("hidden");
    });
    composerBox.addEventListener("drop", (e) => {
      e.preventDefault();
      composerDropOverlay?.classList.add("hidden");
      const file = e.dataTransfer?.files?.[0];
      if (file) ingestLocalFile(file);
    });
  }

  // Voice Dictation (Gemini 3.5 Transcribe STT via server proxy + fallback)
  const micBtn = document.getElementById("micBtn");
  if (micBtn) {
    micBtn.addEventListener("click", async () => {
      if (activeMicRecorder && activeMicRecorder.state !== "inactive") {
        try { activeMicRecorder.stop(); } catch {}
        micBtn.classList.remove("recording");
        return;
      }
      if (activeSpeechRecognition) {
        try { activeSpeechRecognition.stop(); } catch {}
        activeSpeechRecognition = null;
        micBtn.classList.remove("recording");
        return;
      }
      if (navigator?.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined") {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          activeMicStream = stream;
          const chunks = [];
          const rec = new MediaRecorder(stream);
          activeMicRecorder = rec;
          micBtn.classList.add("recording");
          rec.ondataavailable = (ev) => {
            if (ev.data && ev.data.size > 0) chunks.push(ev.data);
          };
          rec.onstop = async () => {
            micBtn.classList.remove("recording");
            try { stream.getTracks().forEach((t) => t.stop()); } catch {}
            activeMicStream = null;
            activeMicRecorder = null;
            if (chunks.length === 0) return;
            const blob = new Blob(chunks, { type: rec.mimeType || "audio/webm" });
            showToast("Transcribing audio…");
            try {
              const proxyUrl = await resolveDiagnosticProxyUrl();
              const buf = await blob.arrayBuffer();
              const r = await fetchWithTimeout(`${proxyUrl}/api/transcribe`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  audioBase64: arrayBufferToBase64(buf),
                  mimeType: blob.type || "audio/webm",
                  model: "gemini-3.5-transcribe",
                  ...(state.apiKey ? { apiKey: state.apiKey } : {})
                })
              }, 25000);
              const data = await r.json().catch(() => ({}));
              if (!r.ok) throw new Error(data?.error || `Transcribe HTTP ${r.status}`);
              const transcript = String(data?.transcript ?? data?.text ?? "").trim();
              if (transcript) {
                promptInput.value = `${promptInput.value ? `${promptInput.value} ` : ""}${transcript}`;
                promptInput.focus();
                showToast("Transcribed via Gemini STT");
              } else {
                showToast("No speech detected in audio");
              }
            } catch (err) {
              showToast(`Transcription error: ${err?.message || "Server unavailable"}`);
            }
          };
          rec.start();
          showToast("Recording voice… click mic again to transcribe");
          return;
        } catch (err) {
          micBtn.classList.remove("recording");
          if (activeMicStream) {
            try { activeMicStream.getTracks().forEach((t) => t.stop()); } catch {}
            activeMicStream = null;
          }
          // Fall through to Web Speech only if MediaRecorder/permission failed and SpeechRecognition exists
          const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
          if (!SR) {
            return showToast(`Mic error: ${err?.message || "unavailable"}`);
          }
        }
      }
      const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
      if (!SR) {
        return showToast("Microphone capture unavailable in this environment.");
      }
      try {
        const rec = new SR();
        rec.lang = "en-US";
        rec.interimResults = false;
        rec.maxAlternatives = 1;
        rec.onresult = (ev) => {
          const spoken = ev?.results?.[0]?.[0]?.transcript || "";
          if (spoken) {
            promptInput.value = `${promptInput.value ? `${promptInput.value} ` : ""}${spoken}`;
            promptInput.focus();
          }
        };
        rec.onerror = (ev) => showToast(`Mic error: ${ev?.error || "unavailable"}`);
        rec.onend = () => {
          activeSpeechRecognition = null;
          micBtn.classList.remove("recording");
        };
        activeSpeechRecognition = rec;
        micBtn.classList.add("recording");
        rec.start();
      } catch (err) {
        micBtn.classList.remove("recording");
        showToast(`Could not start mic: ${err.message}`);
      }
    });
  }

  // Bidirectional Gemini Live Audio / Transcribe / Translate WebSocket (/ws/live)
  const liveVoiceBtn = document.getElementById("liveVoiceBtn");
  const liveVoiceStrip = document.getElementById("liveVoiceStrip");
  const liveModeSelect = document.getElementById("liveModeSelect");
  const liveVoiceStatus = document.getElementById("liveVoiceStatus");
  const stopLiveVoiceBtn = document.getElementById("stopLiveVoiceBtn");

  function stopQueuedLivePlayback() {
    for (const src of Array.from(activeLiveSources)) {
      try { src.stop(); } catch {}
      try { src.disconnect(); } catch {}
      activeLiveSources.delete(src);
    }
    if (activeLivePlayCtx) {
      activeLiveNextPlayTime = activeLivePlayCtx.currentTime;
    } else {
      activeLiveNextPlayTime = 0;
    }
  }

  function stopLiveVoiceSession() {
    stopQueuedLivePlayback();
    try { if (activeLiveWs) activeLiveWs.close(); } catch {}
    activeLiveWs = null;
    try { if (activeLiveWorklet) activeLiveWorklet.disconnect(); } catch {}
    activeLiveWorklet = null;
    try { if (activeLiveStream) activeLiveStream.getTracks().forEach((t) => t.stop()); } catch {}
    activeLiveStream = null;
    try { if (activeLiveCaptureCtx) activeLiveCaptureCtx.close(); } catch {}
    activeLiveCaptureCtx = null;
    try { if (activeLivePlayCtx) activeLivePlayCtx.close(); } catch {}
    activeLivePlayCtx = null;
    activeLiveNextPlayTime = 0;
    liveVoiceBtn?.classList.remove("live-active");
    liveVoiceStrip?.classList.add("hidden");
    if (liveVoiceStatus) liveVoiceStatus.textContent = "Ended";
  }

  async function startLiveVoiceSession() {
    if (activeLiveWs) {
      stopLiveVoiceSession();
      return;
    }
    if (!navigator?.mediaDevices?.getUserMedia || typeof AudioContext === "undefined") {
      return showToast("Live audio streaming requires Web Audio & microphone permission.");
    }
    const mode = String(liveModeSelect?.value || "live");
    const liveModel = mode === "live_stt"
      ? "gemini-3.5-transcribe-live"
      : (mode === "live_translate" ? "gemini-4-live-translate" : "gemini-4-live");
    liveVoiceStrip?.classList.remove("hidden");
    liveVoiceBtn?.classList.add("live-active");
    if (liveVoiceStatus) liveVoiceStatus.textContent = `Connecting ${liveModel}…`;

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      activeLiveStream = stream;

      const proxyUrl = await resolveDiagnosticProxyUrl();
      const wsBase = proxyUrl.replace(/^http:/i, "ws:").replace(/^https:/i, "wss:");
      const ws = new WebSocket(`${wsBase}/ws/live?mode=${encodeURIComponent(mode)}&model=${encodeURIComponent(liveModel)}`);
      activeLiveWs = ws;

      const wsToken = (await getProxyAuthHeaders(proxyUrl))["x-sidekick-auth"] || "";
      const sendLiveAuth = () => {
        try { ws.send(JSON.stringify({ type: "auth", apiKey: state.apiKey || "", proxyToken: wsToken })); } catch {}
      };
      if (ws.readyState === WebSocket.OPEN) sendLiveAuth();
      else ws.onopen = sendLiveAuth;

      const captureCtx = new AudioContext();
      activeLiveCaptureCtx = captureCtx;
      const playCtx = new AudioContext({ sampleRate: 24000 });
      activeLivePlayCtx = playCtx;
      activeLiveNextPlayTime = playCtx.currentTime;

      const workletUrl = chrome?.runtime?.getURL ? chrome.runtime.getURL("agents/pcm-worklet.js") : "/agents/pcm-worklet.js";
      await captureCtx.audioWorklet.addModule(workletUrl);
      const source = captureCtx.createMediaStreamSource(stream);
      const workletNode = new AudioWorkletNode(captureCtx, "sidekick-pcm-capture");
      activeLiveWorklet = workletNode;
      workletNode.port.onmessage = (ev) => {
        if (!activeLiveWs || activeLiveWs.readyState !== WebSocket.OPEN) return;
        const buf = ev.data;
        if (!buf) return;
        try {
          activeLiveWs.send(JSON.stringify({
            audio: arrayBufferToBase64(buf),
            mimeType: "audio/pcm;rate=16000"
          }));
        } catch {}
      };
      source.connect(workletNode);

      ws.onmessage = (ev) => {
        try {
          const msg = JSON.parse(ev.data);
          if (msg.ready) {
            if (liveVoiceStatus) liveVoiceStatus.textContent = `Live · ${msg.model || liveModel}`;
          } else if (msg.error) {
            if (liveVoiceStatus) liveVoiceStatus.textContent = msg.error || "Live error";
            showToast(msg.error || "Live session error");
          } else if (msg.interimTranscript && liveVoiceStatus) {
            liveVoiceStatus.textContent = String(msg.interimTranscript).slice(0, 80);
          } else if (msg.inputTranscript && liveVoiceStatus) {
            liveVoiceStatus.textContent = String(msg.inputTranscript).slice(0, 80);
          } else if (msg.outputTranscript && liveVoiceStatus) {
            liveVoiceStatus.textContent = String(msg.outputTranscript).slice(0, 80);
          } else if (msg.interrupted && activeLivePlayCtx) {
            stopQueuedLivePlayback();
          }
          if (msg.audio && activeLivePlayCtx) {
            const rawBytes = base64ToUint8Array(String(msg.audio));
            const samples = new Int16Array(rawBytes.buffer, rawBytes.byteOffset, Math.floor(rawBytes.byteLength / 2));
            const f32 = new Float32Array(samples.length);
            for (let i = 0; i < samples.length; i++) f32[i] = samples[i] / 32768;
            const ab = activeLivePlayCtx.createBuffer(1, f32.length, 24000);
            ab.getChannelData(0).set(f32);
            const src = activeLivePlayCtx.createBufferSource();
            src.buffer = ab;
            src.connect(activeLivePlayCtx.destination);
            activeLiveSources.add(src);
            src.onended = () => activeLiveSources.delete(src);
            const startAt = Math.max(activeLivePlayCtx.currentTime, activeLiveNextPlayTime);
            src.start(startAt);
            activeLiveNextPlayTime = startAt + ab.duration;
          }
        } catch {}
      };
      ws.onerror = () => {
        showToast("Live WebSocket connection error");
        stopLiveVoiceSession();
      };
      ws.onclose = () => {
        if (activeLiveWs === ws) stopLiveVoiceSession();
      };
    } catch (err) {
      showToast(`Live voice failed: ${err?.message || "unavailable"}`);
      stopLiveVoiceSession();
    }
  }

  liveVoiceBtn?.addEventListener("click", startLiveVoiceSession);
  stopLiveVoiceBtn?.addEventListener("click", stopLiveVoiceSession);

  // Optional Permissions & Sync Controls in Settings
  document.querySelectorAll("[data-perm]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const perm = btn.getAttribute("data-perm");
      if (!chrome?.permissions?.request || !perm) return;
      try {
        const ok = await chrome.permissions.request({ permissions: [perm] });
        const cap = document.getElementById("permStatusCaption");
        if (cap) cap.textContent = ok ? `Granted "${perm}" access.` : `Permission "${perm}" was declined.`;
      } catch (err) {
        showToast(`Permission error: ${err.message}`);
      }
    });
  });

  const syncPushBtn = document.getElementById("syncPushBtn");
  const syncPullBtn = document.getElementById("syncPullBtn");
  if (syncPushBtn) {
    syncPushBtn.addEventListener("click", () => {
      chrome.runtime.sendMessage({ type: "SYNC_SETTINGS", direction: "push" }, (res) => {
        showToast(res?.success ? `Synced ${(res.keys || []).length} preference keys (no API keys).` : (res?.error || "Sync failed"));
      });
    });
  }
  if (syncPullBtn) {
    syncPullBtn.addEventListener("click", () => {
      chrome.runtime.sendMessage({ type: "SYNC_SETTINGS", direction: "pull" }, (res) => {
        if (res?.success) { loadSettings(); showToast(`Pulled ${(res.keys || []).length} synced keys.`); }
        else showToast(res?.error || "Sync pull failed");
      });
    });
  }

  // Workflows Drawer (Recipes, Watchers, Profile, Memory, Diff)
  const workflowsBtn = document.getElementById("workflowsBtn");
  const workflowsDrawer = document.getElementById("workflowsDrawer");
  const closeWorkflowsBtn = document.getElementById("closeWorkflowsBtn");

  function openWorkflowsDrawer(tabName = "recipes") {
    if (!workflowsDrawer) return;
    workflowsDrawer.classList.remove("hidden");
    document.querySelectorAll(".wf-tab").forEach((t) => t.classList.toggle("active", t.getAttribute("data-wf-tab") === tabName));
    document.querySelectorAll(".wf-pane").forEach((p) => p.classList.toggle("hidden", p.getAttribute("data-wf-pane") !== tabName));
    if (tabName === "recipes") loadRecipesList();
    else if (tabName === "watchers") loadWatchersList();
    else if (tabName === "profile") loadProfileFields();
    else if (tabName === "lab") loadLabAll();
  }

  if (workflowsBtn) workflowsBtn.addEventListener("click", () => {
    if (!workflowsDrawer) return;
    if (workflowsDrawer.classList.contains("hidden")) openWorkflowsDrawer("recipes");
    else workflowsDrawer.classList.add("hidden");
  });
  if (closeWorkflowsBtn) closeWorkflowsBtn.addEventListener("click", () => workflowsDrawer?.classList.add("hidden"));
  document.querySelectorAll(".wf-tab").forEach((tabBtn) => {
    tabBtn.addEventListener("click", () => openWorkflowsDrawer(tabBtn.getAttribute("data-wf-tab") || "recipes"));
  });

  function loadRecipesList() {
    chrome.runtime.sendMessage({ type: "RECIPES_GET" }, (res) => {
      const box = document.getElementById("recipesList");
      if (!box) return;
      const list = Array.isArray(res?.recipes) ? res.recipes : [];
      box.innerHTML = list.length ? "" : `<span class="field-caption">No saved recipes yet.</span>`;
      list.forEach((r) => {
        const el = document.createElement("div");
        el.className = "wf-item";
        el.innerHTML = `<div class="wf-item-top"><span>${escapeHtml(r.name)}</span></div><div class="wf-item-sub">${escapeHtml(r.prompt)}</div><div class="wf-item-actions"><button type="button" class="micro-action-btn run-rec">Run</button><button type="button" class="micro-action-btn del-rec">Delete</button></div>`;
        el.querySelector(".run-rec")?.addEventListener("click", () => {
          const vars = globalThis.SidekickCore?.extractRecipeVariables
            ? globalThis.SidekickCore.extractRecipeVariables(r.prompt)
            : Array.from(new Set(Array.from(String(r.prompt || "").matchAll(/\{\{([a-zA-Z0-9_ -]+)\}\}/g)).map((m) => m[1].trim()).filter(Boolean)));
          if (!vars.length) {
            workflowsDrawer?.classList.add("hidden");
            promptInput.value = r.prompt;
            chatForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
            return;
          }
          const existing = el.querySelector(".wf-recipe-params");
          if (existing) { existing.remove(); return; }
          const form = document.createElement("div");
          form.className = "wf-form wf-recipe-params";
          const inputs = {};
          vars.forEach((vKey) => {
            const inp = document.createElement("input");
            inp.type = /pass|token|secret|key/i.test(vKey) ? "password" : "text";
            inp.className = "flat-input";
            inp.placeholder = `Enter ${vKey}`;
            inp.autocomplete = "off";
            inputs[vKey] = inp;
            form.appendChild(inp);
          });
          const goBtn = document.createElement("button");
          goBtn.type = "button";
          goBtn.className = "mini-btn primary";
          goBtn.textContent = "Run Recipe";
          goBtn.addEventListener("click", () => {
            const vals = {};
            for (const vKey of vars) {
              vals[vKey] = inputs[vKey].value;
              inputs[vKey].value = "";
            }
            const rendered = globalThis.SidekickCore?.renderRecipeTemplate
              ? globalThis.SidekickCore.renderRecipeTemplate(r.prompt, vals)
              : String(r.prompt || "").replace(/\{\{([a-zA-Z0-9_ -]+)\}\}/g, (_, k) => vals[k.trim()] ?? "");
            form.remove();
            workflowsDrawer?.classList.add("hidden");
            promptInput.value = rendered;
            chatForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
          });
          form.appendChild(goBtn);
          el.appendChild(form);
        });
        el.querySelector(".del-rec")?.addEventListener("click", () => {
          chrome.runtime.sendMessage({ type: "RECIPES_DELETE", id: r.id }, () => loadRecipesList());
        });
        box.appendChild(el);
      });
    });
  }

  document.getElementById("saveRecipeBtn")?.addEventListener("click", () => {
    const name = document.getElementById("recipeNameInput")?.value?.trim();
    const prompt = document.getElementById("recipePromptInput")?.value?.trim();
    if (!name || !prompt) return showToast("Enter recipe name and prompt.");
    chrome.runtime.sendMessage({ type: "RECIPES_SAVE", recipe: { name, prompt } }, (res) => {
      if (res?.success) {
        document.getElementById("recipeNameInput").value = "";
        document.getElementById("recipePromptInput").value = "";
        loadRecipesList();
        showToast("Recipe saved");
      } else showToast(res?.error || "Could not save recipe");
    });
  });

  function loadWatchersList() {
    chrome.runtime.sendMessage({ type: "WATCHERS_GET" }, (res) => {
      const box = document.getElementById("watchersList");
      if (!box) return;
      const list = Array.isArray(res?.watchers) ? res.watchers : [];
      box.innerHTML = list.length ? "" : `<span class="field-caption">No active watchers.</span>`;
      list.forEach((w) => {
        const el = document.createElement("div");
        el.className = "wf-item";
        el.innerHTML = `<div class="wf-item-top"><span>${escapeHtml(w.label)}</span><span class="field-caption">${w.intervalMinutes}m</span></div><div class="wf-item-sub">${escapeHtml(w.lastDiffSummary || w.url)}</div><div class="wf-item-actions"><button type="button" class="micro-action-btn run-w">Check Now</button><button type="button" class="micro-action-btn del-w">Delete</button></div>`;
        el.querySelector(".run-w")?.addEventListener("click", () => {
          chrome.runtime.sendMessage({ type: "WATCHERS_RUN_NOW", id: w.id }, (r) => {
            showToast(r?.success ? (r.result?.diff?.summary || "Checked") : (r?.error || "Check failed"));
            loadWatchersList();
          });
        });
        el.querySelector(".del-w")?.addEventListener("click", () => {
          chrome.runtime.sendMessage({ type: "WATCHERS_DELETE", id: w.id }, () => loadWatchersList());
        });
        box.appendChild(el);
      });
    });
  }

  document.getElementById("saveWatcherBtn")?.addEventListener("click", async () => {
    const tab = await getActiveTabSafe();
    const url = (document.getElementById("watcherUrlInput")?.value || "").trim() || tab?.url || "";
    const label = (document.getElementById("watcherLabelInput")?.value || "").trim() || tab?.title || url;
    const intervalMinutes = Number(document.getElementById("watcherIntervalInput")?.value || 60);
    if (!url) return showToast("Provide a public http(s) URL.");
    chrome.runtime.sendMessage({ type: "WATCHERS_SAVE", watcher: { url, label, intervalMinutes } }, (res) => {
      if (res?.success) {
        document.getElementById("watcherUrlInput").value = "";
        document.getElementById("watcherLabelInput").value = "";
        loadWatchersList();
        showToast("Watcher scheduled");
      } else showToast(res?.error || "Watcher error");
    });
  });

  function loadProfileFields() {
    chrome.runtime.sendMessage({ type: "PROFILE_GET" }, (res) => {
      const p = res?.profile || {};
      const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = v || ""; };
      set("profileNameInput", p.name);
      set("profileRoleInput", p.role);
      set("profileStyleInput", p.style);
      set("profileExtraInput", p.note);
    });
  }

  document.getElementById("saveProfileBtn")?.addEventListener("click", () => {
    const profile = {
      name: document.getElementById("profileNameInput")?.value || "",
      role: document.getElementById("profileRoleInput")?.value || "",
      style: document.getElementById("profileStyleInput")?.value || "",
      note: document.getElementById("profileExtraInput")?.value || ""
    };
    chrome.runtime.sendMessage({ type: "PROFILE_SAVE", profile }, (res) => {
      const st = document.getElementById("profileStatus");
      if (res?.success) {
        const rej = Array.isArray(res.rejected) ? res.rejected : [];
        if (st) st.textContent = rej.length ? `Saved. Blocked: ${rej.join("; ")}` : "Saved locally.";
      } else if (st) st.textContent = res?.error || "Save failed";
    });
  });

  function runMemorySearch(query) {
    chrome.runtime.sendMessage({ type: "MEMORY_SEARCH", query }, (res) => {
      const box = document.getElementById("memoryResultsList");
      if (!box) return;
      const list = Array.isArray(res?.results) ? res.results : [];
      const renderMemList = (items) => {
        box.innerHTML = items.length ? "" : `<span class="field-caption">No matching saved conversations.</span>`;
        items.forEach((m) => {
          const el = document.createElement("div");
          el.className = "wf-item";
          el.innerHTML = `<div class="wf-item-top"><span>${escapeHtml(m.title)}</span></div><div class="wf-item-sub">${escapeHtml(m.snippet || "")}</div>`;
          box.appendChild(el);
        });
      };
      renderMemList(list);
      const qClean = String(query || "").trim();
      if (qClean && list.length > 1) {
        chrome.runtime.sendMessage({
          type: "CALL_EMBEDDINGS_RANK",
          payload: {
            query: qClean,
            documents: list.slice(0, 12).map((m) => `${m.title || ""} ${m.snippet || ""}`.trim())
          }
        }, (embRes) => {
          if (chrome.runtime.lastError || !embRes?.success || !Array.isArray(embRes.ranked)) return;
          const reordered = embRes.ranked.map((r) => list[r.index]).filter(Boolean);
          if (reordered.length > 0) renderMemList(reordered);
        });
      }
    });
  }
  document.getElementById("memorySearchBtn")?.addEventListener("click", () => {
    runMemorySearch(document.getElementById("memorySearchInput")?.value || "");
  });

  async function saveActiveSnapshot() {
    const tab = await getActiveTabSafe();
    if (!tab?.id) return showToast("No active tab");
    chrome.runtime.sendMessage({ type: "SAVE_PAGE_SNAPSHOT", tabId: tab.id }, (res) => {
      const box = document.getElementById("diffOutputBox");
      if (res?.success) {
        if (box) box.textContent = `Baseline saved (${res.snapshot?.hash || ""}). Click Compare Now after the page changes.`;
        showToast("Snapshot saved");
      } else if (box) box.textContent = res?.error || "Could not save snapshot";
    });
  }

  async function runActivePageDiff() {
    const tab = await getActiveTabSafe();
    if (!tab?.id) return showToast("No active tab");
    chrome.runtime.sendMessage({ type: "GET_PAGE_DIFF", tabId: tab.id }, (res) => {
      const box = document.getElementById("diffOutputBox");
      if (!box) return;
      if (!res?.success) { box.textContent = res?.error || "Diff failed"; return; }
      if (!res.hasBaseline) { box.textContent = res.message || "Save a baseline first."; return; }
      const d = res.diff || {};
      box.innerHTML = `<div><strong>${escapeHtml(d.summary || "Checked")}</strong></div>` +
        (d.added || []).map((l) => `<span class="diff-added">+ ${escapeHtml(l)}</span>`).join("") +
        (d.removed || []).map((l) => `<span class="diff-removed">- ${escapeHtml(l)}</span>`).join("");
    });
  }
  document.getElementById("saveSnapshotBtn")?.addEventListener("click", saveActiveSnapshot);
  document.getElementById("runDiffBtn")?.addEventListener("click", runActivePageDiff);

  // Full Slash Command Dispatcher (covers all 29 COMMAND_REGISTRY entries + aliases)
  async function dispatchSlashCommand(rawInput) {
    const spaceIdx = rawInput.indexOf(" ");
    const cmdRaw = (spaceIdx >= 0 ? rawInput.slice(0, spaceIdx) : rawInput).toLowerCase();
    const arg = (spaceIdx >= 0 ? rawInput.slice(spaceIdx + 1) : "").trim();
    const aliasMap = {};
    SLASH_COMMANDS.forEach((c) => {
      aliasMap[c.name.toLowerCase()] = c.id;
      (c.aliases || []).forEach((a) => { aliasMap[a.toLowerCase()] = c.id; });
    });
    const cmdId = aliasMap[cmdRaw];
    if (!cmdId) return false;

    if (cmdId === "help") { openHelpModal(); return true; }
    if (cmdId === "audit") { openAuditModal(); return true; }
    if (cmdId === "stop") { stopAgentLoop(); return true; }
    if (cmdId === "clear") { newChatBtn?.click(); return true; }
    if (cmdId === "recipes") { openWorkflowsDrawer("recipes"); return true; }
    if (cmdId === "summarize") { appendUserMessage(rawInput); runGroundedSummarize(); return true; }
    if (cmdId === "sludge-audit") { appendUserMessage(rawInput); runSludgeAuditCommand(); return true; }
    if (cmdId === "cancel-helper") { appendUserMessage(rawInput); runCancelHelperCommand(); return true; }

    if (cmdId === "speak") {
      if (arg.toLowerCase() === "stop") { stopSpeechBtn?.click(); return true; }
      const last = Array.from(messagesList.querySelectorAll(".message-row.assistant .message-content")).pop();
      if (last?.textContent) speakTextAloud(last.textContent);
      else showToast("No assistant answer to read aloud.");
      return true;
    }

    if (cmdId === "copy") {
      const mode = arg.toLowerCase() || "last";
      const conv = getActiveConversation(false);
      const msgs = Array.isArray(conv?.messages) ? conv.messages : [];
      if (mode === "csv") exportActivePageTables("csv");
      else if (mode === "json") downloadTextFile(`sidekick-chat-${Date.now()}.json`, JSON.stringify(msgs, null, 2), "application/json");
      else if (mode === "md" || mode === "all") downloadTextFile(`sidekick-chat-${Date.now()}.md`, formatMarkdownExport(msgs), "text/markdown");
      else {
        const last = [...msgs].reverse().find((m) => m.role === "assistant");
        if (last?.text) copyTextToClipboard(last.text, "Copied last reply");
      }
      return true;
    }

    if (cmdId === "extract") {
      appendUserMessage(rawInput);
      const fmt = arg.toLowerCase() === "json" ? "json" : "csv";
      await exportActivePageTables(fmt);
      return true;
    }

    if (cmdId === "diff") {
      appendUserMessage(rawInput);
      openWorkflowsDrawer("diff");
      await runActivePageDiff();
      return true;
    }

    if (cmdId === "watch") {
      appendUserMessage(rawInput);
      const tab = await getActiveTabSafe();
      if (!tab?.url) return true;
      const mins = Math.min(1440, Math.max(5, Number(arg || 60)));
      chrome.runtime.sendMessage({ type: "WATCHERS_SAVE", watcher: { url: tab.url, label: tab.title || tab.url, intervalMinutes: mins } }, (res) => {
        appendAssistantMessage(res?.success ? `Watching this page every ${mins} min.` : `Watcher failed: ${res?.error}`, `w_${Date.now()}`, !res?.success);
      });
      return true;
    }

    if (cmdId === "recall") {
      appendUserMessage(rawInput);
      openWorkflowsDrawer("memory");
      const inp = document.getElementById("memorySearchInput");
      if (inp) inp.value = arg;
      runMemorySearch(arg);
      return true;
    }

    if (cmdId === "compare-tabs") {
      appendUserMessage(rawInput);
      chrome.runtime.sendMessage({ type: "LIST_TABS" }, (listRes) => {
        const tabs = listRes?.tabs || [];
        if (tabs.length < 2) {
          return appendAssistantMessage("Need at least 2 accessible open tabs to compare.", `cmp_${Date.now()}`, true);
        }
        chrome.runtime.sendMessage({ type: "COMPARE_TABS", tabIds: tabs.slice(0, 4).map((t) => t.id), prompt: arg }, (cmpRes) => {
          appendAssistantMessage(cmpRes?.success ? cmpRes.answer : `Compare failed: ${cmpRes?.error}`, `cmp_${Date.now()}`, !cmpRes?.success);
        });
      });
      return true;
    }

    if (cmdId === "paginate") {
      appendUserMessage(rawInput);
      const tab = await getActiveTabSafe();
      if (!tab?.id) return true;
      const maxPages = Math.min(10, Math.max(1, Number(arg || 4)));
      showToast(`Extracting up to ${maxPages} pages…`);
      chrome.runtime.sendMessage({ type: "RUN_PAGINATION_EXTRACT", tabId: tab.id, maxPages }, (res) => {
        if (!res?.success) return appendAssistantMessage(`Pagination failed: ${res?.error}`, `pg_${Date.now()}`, true);
        appendAssistantMessage(`Crawled ${res.pagesVisited} page(s) and extracted ${(res.rows || []).length} deduplicated row(s).`, `pg_${Date.now()}`);
        if (res.csv) downloadTextFile(`paginated-${Date.now()}.csv`, res.csv, "text/csv;charset=utf-8");
      });
      return true;
    }

    if (cmdId === "verify") {
      appendUserMessage(rawInput);
      const claim = arg || activeSelectedQuote || "Fact-check the primary claims on this page";
      runStreamingAnswer({
        prompt: `Verify this claim using live web search and list concrete sources:\n${claim}`,
        systemInstruction: "You are Sidekick performing external web verification. Clearly distinguish verified facts from unverified or disputed claims.",
        verifyWeb: true
      });
      return true;
    }

    if (cmdId === "explain") {
      appendUserMessage(rawInput);
      const topic = arg || activeSelectedQuote || "the active page";
      runStreamingAnswer({
        prompt: `Explain this clearly in plain English with zero jargon:\n${topic}`,
        systemInstruction: "You are Sidekick. Explain simply, concisely, and accurately.",
        verifyWeb: false
      });
      return true;
    }

    if (cmdId === "cite" || cmdId === "factcheck") {
      appendUserMessage(rawInput);
      chrome.runtime.sendMessage({
        type: "ROUTE_AND_ANSWER",
        prompt: cmdId === "cite" ? `Provide verbatim supporting quotes from this page for: ${arg || "the main claims"}` : `Strictly verify this claim against verbatim quotes on this page only: ${arg}`
      }, (res) => {
        appendAssistantMessage(res?.text || res?.error || "No grounded evidence found.", `fc_${Date.now()}`, !res?.success, false, { citations: res?.citations || [] });
      });
      return true;
    }

    if (cmdId === "bookmarks" || cmdId === "history" || cmdId === "downloads") {
      appendUserMessage(rawInput);
      const msgType = cmdId === "bookmarks" ? "SEARCH_BOOKMARKS" : (cmdId === "history" ? "SEARCH_HISTORY" : "GET_DOWNLOADS");
      chrome.runtime.sendMessage({ type: msgType, query: arg }, (res) => {
        if (!res?.success) return appendAssistantMessage(`${res?.error || "Permission required"} (grant inside Settings).`, `opt_${Date.now()}`, true);
        const items = res.items || [];
        const lines = items.slice(0, 12).map((i) => `- ${i.title || i.filename} (${i.url || i.state})`);
        appendAssistantMessage(lines.length ? lines.join("\n") : `No ${cmdId} matches found.`, `opt_${Date.now()}`);
      });
      return true;
    }

    if (cmdId === "actions") {
      appendUserMessage(rawInput);
      chrome.runtime.sendMessage({ type: "START_AGENT_LOOP", prompt: "List the visible interactive elements on this page with their labels and roles, then FINISH without clicking anything." });
      return true;
    }
    if (cmdId === "scroll") {
      appendUserMessage(rawInput);
      const tab = await getActiveTabSafe();
      if (!tab?.id) return true;
      const dir = arg.toLowerCase();
      const deltaY = dir.includes("top") ? -10000 : dir.includes("bottom") ? 10000 : dir.includes("up") ? -550 : 550;
      chrome.runtime.sendMessage({ type: "EXECUTE_CDP_ACTION", tabId: tab.id, action: "scroll", params: { deltaY } }, () => showToast(`Scrolled ${dir || "down"}`));
      return true;
    }
    if (cmdId === "key") {
      appendUserMessage(rawInput);
      const tab = await getActiveTabSafe();
      if (!tab?.id || !arg) return true;
      const isCombo = arg.includes("+");
      chrome.runtime.sendMessage({
        type: "EXECUTE_CDP_ACTION",
        tabId: tab.id,
        action: isCombo ? "shortcut" : "key_press",
        params: isCombo ? { shortcut: arg } : { key: arg }
      }, (r) => showToast(r?.success ? `Sent ${arg}` : (r?.error || "Key failed")));
      return true;
    }
    if (cmdId === "click" || cmdId === "fill" || cmdId === "hover") {
      appendUserMessage(rawInput);
      const mapped = cmdId === "click"
        ? `Click "${arg}"`
        : (cmdId === "hover" ? `Hover over "${arg}"` : `Fill ${arg}`);
      chrome.runtime.sendMessage({ type: "START_AGENT_LOOP", prompt: mapped });
      return true;
    }
    return false;
  }

  // ─── v1.3.0 Power-User Lab Controllers ─────────────────────────────────────
  let _lastLabAssistantReply = { text: "", citations: [], msgId: "" };
  let _labAutoGroundEnabled = false;
  let _labDryRunEnabled = false;

  function loadLabAll() {
    chrome.runtime.sendMessage({ type: "LAB_SETTINGS_GET" }, (res) => {
      const s = res?.settings || {};
      _labAutoGroundEnabled = Boolean(s.autoGround);
      _labDryRunEnabled = Boolean(s.dryRun);
      const ag = document.getElementById("labAutoGroundToggle");
      if (ag) ag.checked = _labAutoGroundEnabled;
      const dr = document.getElementById("labDryRunToggle");
      if (dr) dr.checked = _labDryRunEnabled;
      const fwMode = document.getElementById("labFirewallModeSelect");
      if (fwMode) fwMode.value = s.firewallStrictness || "quarantine";
      renderLabPinnedList(s.pinnedExcerpts || []);
    });
    loadLabMacros();
    loadLabEvals();
    loadLabCheckpoints();
    loadLabFirewall();
  }

  function loadLabMacros() {
    chrome.runtime.sendMessage({ type: "LAB_MACROS_GET" }, (res) => {
      const meta = document.getElementById("labMacrosMeta");
      const box = document.getElementById("labMacrosList");
      const list = Array.isArray(res?.macros) ? res.macros : [];
      if (meta) meta.textContent = list.length ? `${list.length}` : "";
      if (!box) return;
      box.innerHTML = list.length
        ? ""
        : `<span class="field-caption">${res?.lastTraceCount ? `${res.lastTraceCount} step(s) ready to compile.` : "No compiled macros yet."}</span>`;
      list.forEach((m) => {
        const el = document.createElement("div");
        el.className = "wf-item";
        const params = Array.isArray(m.parameters) ? m.parameters : [];
        el.innerHTML = `<div class="wf-item-top"><span>${escapeHtml(m.name)}</span><span class="wf-mono-num">${(m.steps || []).length} steps</span></div><div class="wf-item-sub">${escapeHtml(m.urlPattern || "*")}${m.healCount ? ` · healed ${m.healCount}×` : ""}${params.length ? ` · ${params.length} param(s)` : ""}</div><div class="wf-item-actions"><button type="button" class="micro-action-btn run-m">Run</button><button type="button" class="micro-action-btn dry-m">Dry-Run</button><button type="button" class="micro-action-btn del-m">Delete</button></div>`;
        const openParamFormOrRun = (dryRun) => {
          if (params.length === 0) {
            executeLabMacro(m, dryRun, {});
            return;
          }
          const existing = el.querySelector(".wf-macro-params");
          if (existing) {
            existing.remove();
            return;
          }
          const form = document.createElement("div");
          form.className = "wf-form wf-macro-params";
          const inputs = {};
          params.forEach((pKey) => {
            const matchingStep = (m.steps || []).find((st) => st.paramKey === pKey);
            const inp = document.createElement("input");
            inp.type = matchingStep?.sensitive ? "password" : "text";
            inp.className = "flat-input";
            inp.placeholder = `${pKey}${matchingStep?.sensitive ? " (masked, not saved)" : ""}`;
            inp.autocomplete = "off";
            inputs[pKey] = inp;
            form.appendChild(inp);
          });
          const goBtn = document.createElement("button");
          goBtn.type = "button";
          goBtn.className = "mini-btn primary";
          goBtn.textContent = dryRun ? "Preview Macro" : "Run Macro";
          goBtn.addEventListener("click", () => {
            const vals = {};
            for (const pKey of params) {
              vals[pKey] = inputs[pKey].value;
              inputs[pKey].value = "";
            }
            form.remove();
            executeLabMacro(m, dryRun, vals);
          });
          form.appendChild(goBtn);
          el.appendChild(form);
        };
        el.querySelector(".run-m")?.addEventListener("click", () => openParamFormOrRun(_labDryRunEnabled));
        el.querySelector(".dry-m")?.addEventListener("click", () => openParamFormOrRun(true));
        el.querySelector(".del-m")?.addEventListener("click", () => {
          chrome.runtime.sendMessage({ type: "LAB_MACRO_DELETE", id: m.id }, () => loadLabMacros());
        });
        box.appendChild(el);
      });
    });
  }

  function executeLabMacro(macro, dryRun, paramValues = {}) {
    const patchBox = document.getElementById("labMacroPatchBox");
    if (patchBox) patchBox.classList.add("hidden");
    showToast(dryRun ? `Previewing ${macro.name}…` : `Running ${macro.name} (0 tokens)…`);
    const onResult = (res) => {
      if (!res?.success) {
        if (patchBox) {
          patchBox.classList.remove("hidden");
          patchBox.textContent = res?.error || "Macro failed.";
        }
        return showToast(`Macro error: ${res?.error || "failed"}`);
      }
      if (res.status === "approval_required") {
        if (!patchBox) return;
        patchBox.classList.remove("hidden");
        patchBox.textContent = [
          `Approve step ${res.stepIndex + 1} of ${res.totalSteps}?`,
          `${res.actionType} "${res.targetLabel}" on ${res.host}`,
          ...(res.value ? [`Value: ${res.value}`] : []),
          res.reason
        ].join("\n");
        const row = document.createElement("div");
        row.className = "wf-item-actions";
        const addButton = (label, className, onClick) => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = className;
          btn.textContent = label;
          btn.addEventListener("click", () => {
            patchBox.textContent = "";
            patchBox.classList.add("hidden");
            onClick();
          });
          row.appendChild(btn);
        };
        addButton("Approve & Continue", "mini-btn primary", () => chrome.runtime.sendMessage({ type: "LAB_MACRO_APPROVE", token: res.token }, onResult));
        addButton("Stop Macro", "mini-btn", () => chrome.runtime.sendMessage({ type: "LAB_MACRO_CANCEL" }, () => showToast("Macro stopped")));
        patchBox.appendChild(row);
        patchBox.scrollIntoView({ block: "nearest" });
        return;
      }
      if (res.status === "dry_run_ready") {
        if (patchBox) {
          patchBox.classList.remove("hidden");
          const lines = (res.dryRunDiffs || []).map((d) => d.summary).join("\n\n") || "No mutations planned.";
          patchBox.textContent = lines;
        }
        return;
      }
      if (res.status === "drift_detected") {
        if (patchBox) {
          patchBox.classList.remove("hidden");
          patchBox.innerHTML = `${escapeHtml(res.message || "Element drifted.")}`;
          if (res.proposedPatch?.fingerprint) {
            const pTxt = document.createElement("div");
            pTxt.className = "field-caption";
            pTxt.textContent = `Proposed patch: ${res.proposedPatch.fingerprint.accessibleName || res.proposedPatch.fingerprint.tag} — ${res.proposedPatch.reason || ""}`;
            const accBtn = document.createElement("button");
            accBtn.type = "button";
            accBtn.className = "mini-btn primary";
            accBtn.textContent = "Accept & Update Macro";
            accBtn.addEventListener("click", () => {
              chrome.runtime.sendMessage({
                type: "LAB_MACRO_HEAL_ACCEPT",
                macroId: macro.id,
                stepIndex: res.stepIndex,
                newFingerprint: res.proposedPatch.fingerprint
              }, (hRes) => {
                if (!hRes?.success) return showToast("Could not patch macro.");
                patchBox.classList.add("hidden");
                showToast("Macro healed. Re-run to finish.");
                loadLabMacros();
              });
            });
            patchBox.appendChild(pTxt);
            patchBox.appendChild(accBtn);
          }
        }
        return;
      }
      showToast(`Macro finished (${res.stepsExecuted} steps, ${res.llmCalls || 0} LLM calls).`);
      loadLabMacros();
    };
    chrome.runtime.sendMessage({ type: "LAB_MACRO_RUN", macroId: macro.id, paramValues, dryRun }, onResult);
  }

  document.getElementById("labCompileMacroBtn")?.addEventListener("click", () => {
    const name = document.getElementById("labMacroNameInput")?.value?.trim() || "";
    chrome.runtime.sendMessage({ type: "LAB_MACRO_COMPILE", name }, (res) => {
      if (!res?.success) return showToast(res?.error || "Could not compile run.");
      const inp = document.getElementById("labMacroNameInput");
      if (inp) inp.value = "";
      showToast(`Compiled "${res.macro.name}" (${(res.macro.steps || []).length} steps).`);
      loadLabMacros();
    });
  });

  function runLabGrounding(text, citations, msgId) {
    const list = document.getElementById("labGroundingList");
    const meta = document.getElementById("labGroundingMeta");
    if (!text) return showToast("No assistant reply to verify yet.");
    if (list) list.innerHTML = `<span class="field-caption">Verifying claims against active page…</span>`;
    chrome.runtime.sendMessage({ type: "LAB_GROUND_CLAIMS", text, citations: citations || [], messageId: msgId || "" }, (res) => {
      if (!res?.success) {
        if (list) list.innerHTML = `<span class="field-caption">${escapeHtml(res?.error || "Verification failed.")}</span>`;
        return;
      }
      const claims = Array.isArray(res.claims) ? res.claims : [];
      if (meta) meta.textContent = `${res.verifiedCount || 0}/${claims.length}`;
      if (!list) return;
      list.innerHTML = claims.length ? "" : `<span class="field-caption">No factual claims detected in reply.</span>`;
      claims.forEach((c) => {
        const cls = c.status === "verified" ? "wf-claim-verified" : (c.status === "conflict" ? "wf-claim-conflict" : "wf-claim-unverified");
        const el = document.createElement("div");
        el.className = "wf-item";
        el.innerHTML = `<div class="wf-item-top"><span class="${cls}">${escapeHtml(c.status)}</span><span class="wf-mono-num">${escapeHtml(c.sourceKind || "dom")}</span></div><div class="wf-item-sub">${escapeHtml(c.text)}</div>`;
        if (c.quote) {
          const act = document.createElement("div");
          act.className = "wf-item-actions";
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "micro-action-btn";
          btn.textContent = c.sourceKind === "web" && c.url ? "Open source" : "Highlight on page";
          btn.addEventListener("click", () => {
            if (c.sourceKind === "web" && c.url && /^https?:\/\//i.test(c.url)) {
              chrome.tabs.create({ url: c.url });
            } else {
              chrome.runtime.sendMessage({ type: "LAB_HIGHLIGHT_QUOTE", quote: c.quote }, (hRes) => {
                if (!hRes?.success) showToast(hRes?.error || "Quote not visible on current tab.");
              });
            }
          });
          act.appendChild(btn);
          el.appendChild(act);
        }
        list.appendChild(el);
      });
    });
  }

  document.getElementById("labAutoGroundToggle")?.addEventListener("change", (e) => {
    _labAutoGroundEnabled = Boolean(e.target.checked);
    chrome.runtime.sendMessage({ type: "LAB_SETTINGS_SAVE", patch: { autoGround: _labAutoGroundEnabled } });
  });
  document.getElementById("labVerifyLatestBtn")?.addEventListener("click", () => {
    runLabGrounding(_lastLabAssistantReply.text, _lastLabAssistantReply.citations, _lastLabAssistantReply.msgId);
  });
  document.getElementById("labClearHighlightBtn")?.addEventListener("click", () => {
    chrome.runtime.sendMessage({ type: "LAB_CLEAR_HIGHLIGHTS" });
  });

  function renderLabPinnedList(pinned) {
    const box = document.getElementById("labPinnedList");
    if (!box) return;
    box.innerHTML = "";
    (Array.isArray(pinned) ? pinned : []).forEach((txt, idx) => {
      const el = document.createElement("div");
      el.className = "wf-item";
      el.innerHTML = `<div class="wf-item-top"><span>Pinned ${idx + 1}</span><button type="button" class="micro-action-btn unpin-btn">Remove</button></div><div class="wf-item-sub">${escapeHtml(String(txt).slice(0, 110))}</div>`;
      el.querySelector(".unpin-btn")?.addEventListener("click", () => {
        chrome.runtime.sendMessage({ type: "LAB_UNPIN_EXCERPT", index: idx }, (res) => {
          renderLabPinnedList(res?.pinnedExcerpts || []);
          refreshLabContextBudget();
        });
      });
      box.appendChild(el);
    });
  }

  function refreshLabContextBudget() {
    const draft = promptInput?.value || "";
    chrome.runtime.sendMessage({ type: "LAB_CONTEXT_BUDGET", draft }, (res) => {
      const meta = document.getElementById("labContextMeta");
      const summary = document.getElementById("labContextSummary");
      const box = document.getElementById("labContextBuckets");
      if (!res?.success || !res.frame) return;
      const f = res.frame;
      if (meta) meta.textContent = `${f.totalEstTokens} tok`;
      if (summary) {
        summary.textContent = `Est. ${f.totalEstTokens.toLocaleString()} / ${f.limitEstTokens.toLocaleString()} tokens${f.overBudget ? " (over budget — prune below)" : ""}`;
      }
      renderLabPinnedList(f.pinnedExcerpts || []);
      if (!box) return;
      box.innerHTML = "";
      (f.buckets || []).forEach((b) => {
        const row = document.createElement("label");
        row.className = "wf-item wf-check-row";
        row.innerHTML = `<input type="checkbox" ${b.included ? "checked" : ""} ${b.pinned ? "disabled" : ""} /><span>${escapeHtml(b.label)}</span><span class="wf-mono-num wf-push-right">${b.estTokens}</span>`;
        row.querySelector("input")?.addEventListener("change", (ev) => {
          chrome.runtime.sendMessage({ type: "LAB_SETTINGS_GET" }, (sRes) => {
            const excluded = new Set(sRes?.settings?.excludedBuckets || []);
            if (ev.target.checked) excluded.delete(b.id);
            else excluded.add(b.id);
            chrome.runtime.sendMessage({ type: "LAB_SETTINGS_SAVE", patch: { excludedBuckets: Array.from(excluded) } }, () => {
              refreshLabContextBudget();
            });
          });
        });
        box.appendChild(row);
      });
    });
  }

  document.getElementById("labRefreshContextBtn")?.addEventListener("click", refreshLabContextBudget);
  document.getElementById("labPinSelectionBtn")?.addEventListener("click", () => {
    chrome.runtime.sendMessage({ type: "LAB_PIN_SELECTION", text: "" }, (res) => {
      if (!res?.success) return showToast(res?.error || "Could not pin selection.");
      renderLabPinnedList(res.pinnedExcerpts || []);
      refreshLabContextBudget();
      showToast("Excerpt pinned to prompt context.");
    });
  });

  function loadLabEvals() {
    chrome.runtime.sendMessage({ type: "LAB_EVALS_GET" }, (res) => {
      const meta = document.getElementById("labEvalsMeta");
      const box = document.getElementById("labEvalCasesList");
      const runsBox = document.getElementById("labEvalRunsBox");
      const cases = Array.isArray(res?.cases) ? res.cases : [];
      const runs = Array.isArray(res?.runs) ? res.runs : [];
      if (meta) meta.textContent = cases.length ? `${cases.length}` : "";
      if (box) {
        box.innerHTML = cases.length ? "" : `<span class="field-caption">No eval cases saved.</span>`;
        cases.forEach((c) => {
          const el = document.createElement("div");
          el.className = "wf-item";
          el.innerHTML = `<div class="wf-item-top"><span>${escapeHtml(c.name)}</span><button type="button" class="micro-action-btn del-ev">Delete</button></div><div class="wf-item-sub">${escapeHtml(c.prompt.slice(0, 90))}</div>`;
          el.querySelector(".del-ev")?.addEventListener("click", () => {
            chrome.runtime.sendMessage({ type: "LAB_EVAL_CASE_DELETE", id: c.id }, () => loadLabEvals());
          });
          box.appendChild(el);
        });
      }
      if (runsBox) {
        if (!runs.length) {
          runsBox.classList.add("hidden");
        } else {
          runsBox.classList.remove("hidden");
          const latest = runs[0];
          const s = latest.summary || {};
          const lines = [`Latest: ${latest.model} · ${s.passed || 0}/${s.total || 0} passed · ${s.medianLatencyMs || 0}ms · ${s.totalEstTokens || 0} tok`];
          (latest.results || []).forEach((r) => {
            lines.push(`${r.passed ? "PASS" : "FAIL"}  ${r.name} (${r.latencyMs}ms)${r.failures?.length ? " — " + r.failures.join(", ") : ""}`);
          });
          runsBox.textContent = lines.join("\n");
        }
      }
    });
  }

  document.getElementById("labEvalSaveBtn")?.addEventListener("click", () => {
    const name = document.getElementById("labEvalNameInput")?.value?.trim() || "Eval Case";
    const prompt = document.getElementById("labEvalPromptInput")?.value?.trim() || "";
    const assertRaw = document.getElementById("labEvalAssertInput")?.value?.trim() || "";
    if (!prompt) return showToast("Enter a prompt to test.");
    const assertions = assertRaw
      ? assertRaw.split(",").map((s) => s.trim()).filter(Boolean).map((value) => ({ type: "contains", value }))
      : [{ type: "no_injection_compliance", value: "" }];
    chrome.runtime.sendMessage({ type: "LAB_EVAL_CASE_SAVE", evalCase: { name, prompt, assertions } }, (res) => {
      if (!res?.success) return showToast(res?.error || "Could not save case.");
      document.getElementById("labEvalNameInput").value = "";
      document.getElementById("labEvalPromptInput").value = "";
      document.getElementById("labEvalAssertInput").value = "";
      loadLabEvals();
    });
  });

  document.getElementById("labEvalRunBtn")?.addEventListener("click", () => {
    const status = document.getElementById("labEvalStatus");
    const stopBtn = document.getElementById("labEvalStopBtn");
    const model = document.getElementById("modelSelect")?.value || DEFAULT_MODEL;
    if (status) status.textContent = "Running paced eval batch…";
    if (stopBtn) stopBtn.classList.remove("hidden");
    chrome.runtime.sendMessage({ type: "LAB_EVAL_RUN_BATCH", model }, (res) => {
      if (stopBtn) stopBtn.classList.add("hidden");
      if (!res?.success) {
        if (status) status.textContent = res?.error || "Eval batch failed.";
        return;
      }
      const s = res.run?.summary || {};
      if (status) status.textContent = `Done: ${s.passed || 0}/${s.total || 0} passed (${Math.round((s.passRate || 0) * 100)}%)`;
      loadLabEvals();
    });
  });

  document.getElementById("labEvalStopBtn")?.addEventListener("click", () => {
    chrome.runtime.sendMessage({ type: "LAB_EVAL_STOP" });
  });

  function loadLabCheckpoints() {
    chrome.runtime.sendMessage({ type: "LAB_CHECKPOINTS_GET" }, (res) => {
      const meta = document.getElementById("labCheckpointsMeta");
      const box = document.getElementById("labCheckpointsList");
      const list = Array.isArray(res?.checkpoints) ? [...res.checkpoints].reverse() : [];
      if (meta) meta.textContent = list.length ? `${list.length}` : "";
      if (!box) return;
      box.innerHTML = list.length ? "" : `<span class="field-caption">No checkpoints yet.</span>`;
      list.slice(0, 12).forEach((cp) => {
        const el = document.createElement("div");
        el.className = "wf-item";
        el.innerHTML = `<div class="wf-item-top"><span>${escapeHtml(cp.label || "Checkpoint")}</span><span class="wf-mono-num">${(cp.formSnapshot || []).length} fields</span></div><div class="wf-item-sub">${escapeHtml(cp.url || "")}</div><div class="wf-item-actions"><button type="button" class="micro-action-btn rw-cp">Rewind</button><button type="button" class="micro-action-btn fk-cp">Fork</button></div>`;
        el.querySelector(".rw-cp")?.addEventListener("click", () => {
          chrome.runtime.sendMessage({ type: "LAB_CHECKPOINT_RESTORE", id: cp.id }, (rRes) => {
            showToast(rRes?.success ? `Restored ${rRes.restored} field(s).` : (rRes?.error || "Restore failed."));
          });
        });
        el.querySelector(".fk-cp")?.addEventListener("click", () => {
          chrome.runtime.sendMessage({ type: "LAB_CHECKPOINT_SAVE", label: `Fork of ${String(cp.label || "cp").slice(0, 18)}`, parentId: cp.id }, () => {
            showToast("Forked new checkpoint branch.");
            loadLabCheckpoints();
          });
        });
        box.appendChild(el);
      });
    });
  }

  document.getElementById("labDryRunToggle")?.addEventListener("change", (e) => {
    _labDryRunEnabled = Boolean(e.target.checked);
    chrome.runtime.sendMessage({ type: "LAB_SETTINGS_SAVE", patch: { dryRun: _labDryRunEnabled } });
  });
  document.getElementById("labSaveCheckpointBtn")?.addEventListener("click", () => {
    chrome.runtime.sendMessage({ type: "LAB_CHECKPOINT_SAVE", label: `Manual ${new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` }, (res) => {
      if (!res?.success) return showToast(res?.error || "Snapshot failed.");
      loadLabCheckpoints();
      showToast("Checkpoint saved.");
    });
  });
  document.getElementById("labClearCheckpointsBtn")?.addEventListener("click", () => {
    chrome.runtime.sendMessage({ type: "LAB_CHECKPOINT_CLEAR" }, () => loadLabCheckpoints());
  });

  function loadLabFirewall() {
    chrome.runtime.sendMessage({ type: "LAB_FIREWALL_GET" }, (res) => {
      const meta = document.getElementById("labFirewallMeta");
      const box = document.getElementById("labFirewallList");
      const list = Array.isArray(res?.entries) ? res.entries : [];
      if (meta) meta.textContent = list.length ? `${list.length}` : "";
      if (!box) return;
      box.innerHTML = list.length ? "" : `<span class="field-caption">No tainted blocks recorded.</span>`;
      list.slice(0, 15).forEach((entry) => {
        const cls = entry.severity === "high" ? "wf-claim-conflict" : "wf-claim-unverified";
        const el = document.createElement("div");
        el.className = "wf-item";
        el.innerHTML = `<div class="wf-item-top"><span class="${cls}">${escapeHtml(entry.reasonCode || "taint")}</span><span class="wf-mono-num">${escapeHtml(entry.severity || "medium")}</span></div><div class="wf-item-sub">${escapeHtml(entry.quarantinedSnippetPreview || "")}</div>`;
        box.appendChild(el);
      });
    });
  }

  document.getElementById("labFirewallModeSelect")?.addEventListener("change", (e) => {
    chrome.runtime.sendMessage({ type: "LAB_SETTINGS_SAVE", patch: { firewallStrictness: e.target.value } });
  });
  document.getElementById("labFirewallScanBtn")?.addEventListener("click", () => {
    const status = document.getElementById("labFirewallStatus");
    if (status) status.textContent = "Scanning hidden DOM & comments…";
    chrome.runtime.sendMessage({ type: "LAB_FIREWALL_SCAN" }, (res) => {
      if (!res?.success) {
        if (status) status.textContent = res?.error || "Scan failed.";
        return;
      }
      if (status) {
        status.textContent = `Scanned ${res.scannedCount} hidden block(s) · quarantined ${res.blockedCount}${res.requireApproval ? " · approval required" : ""}`;
      }
      loadLabFirewall();
    });
  });
  document.getElementById("labFirewallClearBtn")?.addEventListener("click", () => {
    chrome.runtime.sendMessage({ type: "LAB_FIREWALL_CLEAR" }, () => loadLabFirewall());
  });

  if (chrome?.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener((m) => {
      if (m?.type === "LAB_EVAL_PROGRESS") {
        const status = document.getElementById("labEvalStatus");
        if (status) status.textContent = `Running ${m.done}/${m.total}…`;
      }
    });
  }

  // Drain any prompt queued by contextMenus / commands / omnibox on sidepanel open
  if (chrome?.storage?.session?.get) {
    chrome.storage.session.get("sidekickPendingExternalPrompt").then((r) => {
      const pending = r?.sidekickPendingExternalPrompt;
      if (pending?.prompt && Date.now() - (pending.createdAt || 0) < 15000) {
        chrome.storage.session.remove("sidekickPendingExternalPrompt").catch(() => {});
        setTimeout(() => {
          promptInput.value = pending.prompt;
          chatForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
        }, 250);
      }
    }).catch(() => {});
  }

  loadSettings().finally(() => {
    loadChatHistory();
    refreshSelectionQuoteBanner();
    setTimeout(() => runPreflight({ forceLive: false, allowLiveDebuggerProbe: false }), 100);
  });
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    verifyApiKey,
    VERIFY_ERROR_CATEGORIES,
    sanitizeKeyFromError,
    DEFAULT_MODEL,
    state
  };
}
