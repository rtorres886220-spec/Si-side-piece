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
          if (callback) callback({ status: "PONG", version: "1.1.3" });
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

  const models = [DEFAULT_MODEL];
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

  // Ledger Elements
  const activeTaskLedger = document.getElementById("activeTaskLedger");
  const ledgerStepBadge = document.getElementById("ledgerStepBadge");
  const ledgerTimer = document.getElementById("ledgerTimer");
  const ledgerStopBtn = document.getElementById("ledgerStopBtn");
  const ledgerObjective = document.getElementById("ledgerObjective");
  const ledgerChecklist = document.getElementById("ledgerChecklist");
  const ledgerThoughtsText = document.getElementById("ledgerThoughtsText");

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
  const modelSelect = document.getElementById("modelSelect");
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
  let liveTimerInterval = null;
  let cosmosEngineInstance = null;
  let isThrottlingActive = false;
  let lastHandledTerminalKey = "";
  let savedProxyUrl = "";

  // Ensure an inline Resume button exists inside activeTaskLedger (reuses existing button class)
  let ledgerResumeBtn = document.getElementById("ledgerResumeBtn");
  if (!ledgerResumeBtn && activeTaskLedger) {
    const ledgerHeader = activeTaskLedger.querySelector(".ledger-header");
    if (ledgerHeader) {
      ledgerResumeBtn = document.createElement("button");
      ledgerResumeBtn.id = "ledgerResumeBtn";
      ledgerResumeBtn.type = "button";
      ledgerResumeBtn.className = "ledger-stop-action-btn hidden";
      ledgerResumeBtn.textContent = "Resume";
      ledgerResumeBtn.title = "Resume paused task";
      ledgerResumeBtn.addEventListener("click", () => {
        chrome.runtime.sendMessage({ type: "RESUME_AGENT_LOOP" }, (res) => {
          if (res?.state) renderAgentState(res.state);
          else if (res?.error) showToast(res.error);
        });
      });
      if (ledgerStopBtn && ledgerStopBtn.parentNode === ledgerHeader) {
        ledgerHeader.insertBefore(ledgerResumeBtn, ledgerStopBtn);
      } else {
        ledgerHeader.appendChild(ledgerResumeBtn);
      }
    }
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
      // Pause 3D Particle WebGL rendering to give 100% CPU to AI & CDP
      if (cosmosEngineInstance && typeof cosmosEngineInstance.pause === "function") {
        cosmosEngineInstance.pause();
      }
    } else {
      document.body.classList.remove("ai-active-throttling");
      if (panel) panel.classList.remove("ai-active-throttling");
      // Resume 3D Particle WebGL rendering when idle
      if (cosmosEngineInstance && typeof cosmosEngineInstance.resume === "function") {
        cosmosEngineInstance.resume();
      }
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

    // Toggle Empty State vs Active Ledger
    if (isActive || isPausedForUser) {
      if (emptyState) emptyState.classList.add("hidden");
      if (activeTaskLedger) activeTaskLedger.classList.remove("hidden");
      if (emergencyStopBtn) emergencyStopBtn.classList.toggle("hidden", !isActive);
      if (ledgerResumeBtn) ledgerResumeBtn.classList.toggle("hidden", !isPausedForUser);
      if (sendIconSvg) sendIconSvg.classList.toggle("hidden", isActive);
      if (stopIconSquare) stopIconSquare.classList.toggle("hidden", !isActive);
      if (isActive) startLiveTimer(state.startTime);
      else stopLiveTimer();
    } else {
      stopLiveTimer();
      if (emergencyStopBtn) emergencyStopBtn.classList.add("hidden");
      if (ledgerResumeBtn) ledgerResumeBtn.classList.add("hidden");
      if (sendIconSvg) sendIconSvg.classList.remove("hidden");
      if (stopIconSquare) stopIconSquare.classList.add("hidden");

      if (state.status === "COMPLETED" || state.status === "STOPPED" || state.status === "ERROR") {
        if (activeTaskLedger) activeTaskLedger.classList.add("hidden");
      }
    }

    // Step Badge
    if (ledgerStepBadge) {
      ledgerStepBadge.textContent = isPausedForUser
        ? `Paused · Step ${state.currentStep || 1}`
        : `Step ${state.currentStep || 1} / ${state.maxSteps || 50}`;
    }

    // Objective or Rate Limit / Paused Notice
    if (ledgerObjective) {
      if (isPaused429 && state.rateLimitNotice) {
        ledgerObjective.innerHTML = `<span style="color: #f87171; font-weight: 400;">⚠️ ${escapeHtml(state.rateLimitNotice)}</span>`;
      } else if (isPausedForUser && state.pauseReason) {
        ledgerObjective.innerHTML = `<span style="color: #fbbf24; font-weight: 400;">Paused: ${escapeHtml(state.pauseReason)}</span>`;
      } else {
        ledgerObjective.textContent = `Objective: ${state.objective || "Processing request…"}`;
      }
    }

    // Live Checklist
    if (ledgerChecklist && Array.isArray(state.checklist)) {
      ledgerChecklist.innerHTML = "";
      state.checklist.forEach((item) => {
        const row = document.createElement("div");
        row.className = `checklist-item ${item.status || "pending"}`;

        let iconHtml = "○";
        if (item.status === "done") iconHtml = "✓";
        else if (item.status === "in_progress") iconHtml = "●";

        row.innerHTML = `<span class="check-icon">${iconHtml}</span><span class="check-text">${escapeHtml(item.text)}</span>`;
        ledgerChecklist.appendChild(row);
      });
    }

    // Live Thoughts Text (including unfocused tab screenshot caveat)
    if (ledgerThoughtsText) {
      let thoughtText = state.currentThought || "Evaluating browser viewport candidate controls…";
      if (state.screenshotStatus === "PAUSED_TAB_UNFOCUSED" && isRunning) {
        thoughtText = `Visual capture paused because the task tab is unfocused — switch back to the task tab to resume screenshots.\n${thoughtText}`;
      }
      ledgerThoughtsText.textContent = thoughtText;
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
        appendAssistantMessage(state.resultSummary, `${runScope}_${state.currentStep || 999}_done`);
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

  function startLiveTimer(startTime) {
    if (liveTimerInterval) clearInterval(liveTimerInterval);
    const updateTimer = () => {
      if (!ledgerTimer || !startTime) return;
      const elapsed = Math.max(0, (Date.now() - startTime) / 1000);
      ledgerTimer.textContent = `${elapsed.toFixed(1)}s`;
    };
    updateTimer();
    liveTimerInterval = setInterval(updateTimer, 100);
  }

  function stopLiveTimer() {
    if (liveTimerInterval) clearInterval(liveTimerInterval);
    liveTimerInterval = null;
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
    scrollToBottom();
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
    msg.className = "message-row assistant";
    msg.setAttribute("data-msg-id", String(msgId));

    const bubbleColor = isError ? "border-color: rgba(239, 68, 68, 0.4); background: rgba(239, 68, 68, 0.08);" : "";
    msg.innerHTML = `
      <div class="message-bubble assistant-bubble" style="${bubbleColor}">
        <div class="message-content" style="white-space: pre-wrap;">${escapeHtml(text)}</div>
      </div>
    `;

    const bubble = msg.querySelector(".assistant-bubble");
    if (bubble && Array.isArray(extras?.citations) && extras.citations.length > 0) {
      const citeWrap = document.createElement("div");
      citeWrap.style.cssText = "display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;";
      extras.citations.forEach((c, idx) => {
        if (!c?.quote) return;
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "diagnostic-card-btn secondary";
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
    scrollToBottom();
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
        <span class="diagnostic-card-badge">🩺 Doctor Diagnostic</span>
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
    scrollToBottom();
  }

  function scrollToBottom() {
    if (threadContainer) {
      threadContainer.scrollTop = threadContainer.scrollHeight;
    }
  }

  // ==========================================================================
  // 5. EVENT LISTENERS & USER INPUT DISPATCH
  // ==========================================================================
  // Form Submit
  chatForm.addEventListener("submit", (e) => {
    e.preventDefault();
    if (composerBox) composerBox.classList.remove("focused");
    promptInput.blur();
    const text = (promptInput.value || "").trim();
    if (!text) return;

    if (currentAgentState && (currentAgentState.status === "RUNNING" || currentAgentState.status === "PAUSED_429")) {
      // If currently running, clicking send acts as Stop
      stopAgentLoop();
      return;
    }

    if (text === "/help") {
      openHelpModal();
      promptInput.value = "";
      promptInput.style.height = "auto";
      return;
    }
    if (text === "/audit") {
      openAuditModal();
      promptInput.value = "";
      promptInput.style.height = "auto";
      return;
    }
    if (text === "/stop") {
      stopAgentLoop();
      promptInput.value = "";
      promptInput.style.height = "auto";
      return;
    }

    if (text === "/summarize") {
      appendUserMessage(text);
      promptInput.value = "";
      promptInput.style.height = "auto";
      runGroundedSummarize();
      return;
    }
    if (text === "/sludge-audit") {
      appendUserMessage(text);
      promptInput.value = "";
      promptInput.style.height = "auto";
      runSludgeAuditCommand();
      return;
    }
    if (text === "/cancel-helper") {
      appendUserMessage(text);
      promptInput.value = "";
      promptInput.style.height = "auto";
      runCancelHelperCommand();
      return;
    }

    const selectedQuoteForRoute = activeSelectedQuote || "";
    const quotePrefix = activeSelectedQuote ? `Selected page text:\n"${activeSelectedQuote}"\n\nUser request:\n` : "";
    const effectivePrompt = quotePrefix + text;
    if (activeSelectedQuote) {
      clearActiveSelectionQuote(false);
    }

    appendUserMessage(text);
    promptInput.value = "";
    promptInput.style.height = "auto";

    const launchAgentLoop = () => {
      chrome.runtime.sendMessage({ type: "START_AGENT_LOOP", prompt: effectivePrompt }, (res) => {
        if (res?.state) {
          renderAgentState(res.state);
        } else if (res?.error) {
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
          appendDiagnosticCard(
            "System Preflight Notice",
            "No active browser agent state received. Check your Gemini API key and active tab permissions in System Doctor.",
            "Open System Doctor",
            () => openDoctorDrawer()
          );
        }
      });
    };

    chrome.runtime.sendMessage(
      { type: "ROUTE_AND_ANSWER", prompt: text, selectedQuote: selectedQuoteForRoute },
      (routeRes) => {
        if (chrome.runtime.lastError || !routeRes || routeRes.useAgentLoop || !routeRes.handled) {
          launchAgentLoop();
          return;
        }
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
    const sys = `You are Sidekick running strictly on ${DEFAULT_MODEL}. Ground every bullet in the provided CONTENT and copy each quote verbatim.`;

    chrome.runtime.sendMessage({
      type: "DIRECT_GEMINI_REQUEST",
      role: "summarize",
      thinkingLevel: "MEDIUM",
      prompt,
      systemInstruction: sys,
      responseMimeType: "application/json",
      temperature: 0.1,
      maxOutputTokens: 4096
    }, (res) => {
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
  if (ledgerStopBtn) ledgerStopBtn.addEventListener("click", stopAgentLoop);

  // Consequential Approval Actions
  if (approveActionBtn) {
    approveActionBtn.addEventListener("click", () => {
      chrome.runtime.sendMessage({ type: "APPROVE_CONSEQUENTIAL_ACTION" });
    });
  }

  if (denyActionBtn) {
    denyActionBtn.addEventListener("click", () => {
      chrome.runtime.sendMessage({ type: "DENY_CONSEQUENTIAL_ACTION" });
    });
  }

  // Quick Prompt Buttons on Empty State
  document.querySelectorAll(".empty-action-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const prompt = btn.getAttribute("data-prompt");
      if (prompt) {
        promptInput.value = prompt;
        chatForm.dispatchEvent(new Event("submit"));
      }
    });
  });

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

  async function loadSettings() {
    const storage = await chrome.storage.local.get([
      STORAGE_KEY_API_KEY,
      STORAGE_KEY_MODEL,
      STORAGE_KEY_PROXY_URL,
      STORAGE_KEY_CUSTOM_TITLE
    ]);
    const savedKey = (storage[STORAGE_KEY_API_KEY] || "").trim();
    const rawProxy = (storage[STORAGE_KEY_PROXY_URL] || "").trim();
    const norm = normalizeProxy(rawProxy);
    savedProxyUrl = norm.ok ? norm.url : rawProxy;
    state.apiKey = savedKey;
    state.model = DEFAULT_MODEL;
    if (apiKeyInput) apiKeyInput.value = savedKey;
    if (proxyUrlInput) proxyUrlInput.value = savedProxyUrl;
    if (modelSelect) modelSelect.value = DEFAULT_MODEL;
    if (storage[STORAGE_KEY_CUSTOM_TITLE] && wordmarkWrapper) {
      wordmarkWrapper.textContent = String(storage[STORAGE_KEY_CUSTOM_TITLE]).slice(0, 32);
    }
    syncOnboardingVisibility();
  }

  async function saveSettings() {
    const key = (apiKeyInput?.value || "").trim();
    const rawProxy = (proxyUrlInput?.value || "").trim();
    const normProxy = normalizeProxy(rawProxy);
    const model = DEFAULT_MODEL;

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
        const verification = await verifyApiKey(key, model);
        await cacheKeyValidation(key, verification.valid, verification.valid ? {} : { error: verification.error, category: verification.category });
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
        [STORAGE_KEY_MODEL]: model
      });

      state.apiKey = key;
      savedProxyUrl = proxy;
      state.model = model;
      if (proxyUrlInput) proxyUrlInput.value = proxy;
      syncOnboardingVisibility();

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
        const verification = await verifyApiKey(key, DEFAULT_MODEL);
        await cacheKeyValidation(key, verification.valid, verification.valid ? {} : { error: verification.error, category: verification.category });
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
      if (activeTaskLedger) activeTaskLedger.classList.add("hidden");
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
          <span class="doctor-check-status-pill">SCOPED</span>
        </div>
        <div class="doctor-check-msg">${escapeHtml(activeTabUrl)}</div>
      </div>
      <div class="doctor-check-item ${hasKey ? "pass" : "warn"}">
        <div class="doctor-check-header">
          <span class="doctor-check-title">API Key Mode</span>
          <span class="doctor-check-status-pill">${hasKey ? "LOCAL" : "PROXY"}</span>
        </div>
        <div class="doctor-check-msg">${hasKey ? "Stored locally in Chrome extension storage on this device profile (not encrypted with a custom passphrase) and redacted from error logs." : "No local key saved. Requests route through the configured proxy endpoint."}</div>
      </div>
      <div class="doctor-check-item pass">
        <div class="doctor-check-header">
          <span class="doctor-check-title">Model &amp; Safety Enclave</span>
          <span class="doctor-check-status-pill">ACTIVE</span>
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
        const verify = await verifyApiKey(key, DEFAULT_MODEL);
        await cacheKeyValidation(key, verify.valid, verify.valid ? {} : { error: verify.error, category: verify.category });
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

        item.innerHTML = `
          <div class="doctor-check-header">
            <span class="doctor-check-title">${escapeHtml(check.title)}</span>
            <span class="doctor-check-status-pill">${escapeHtml(String(check.status || "INFO"))}</span>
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
    if (groupTabCount) groupTabCount.textContent = `${s.tabs?.length || 0} tabs`;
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
        groupTabsList.innerHTML = `<div class="empty-tabs-notice" style="padding: 10px; font-size: 11px; color: var(--mute); text-align: center;">No tabs in Si group yet.</div>`;
      } else {
        s.tabs.forEach((tab) => {
          const row = document.createElement("div");
          row.className = `group-tab-row ${tab.active ? 'active-tab' : ''}`;
          row.style.cssText = "display: flex; align-items: center; justify-content: space-between; padding: 6px 8px; border-radius: 6px; cursor: pointer; font-size: 11px; margin-bottom: 4px; background: rgba(255,255,255,0.03);";
          row.innerHTML = `
            <span class="tab-title" style="max-width: 80%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: ${tab.active ? '#f8fafc' : 'var(--ink)'};" title="${escapeHtml(tab.url)}">${escapeHtml(tab.title)}</span>
            ${tab.active ? '<span style="font-size: 9px; background: rgba(255,255,255,0.15); color: #fff; padding: 1px 5px; border-radius: 4px;">Active</span>' : ''}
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

  // Slash Command Menu
  const SLASH_COMMANDS = [
    { name: "/help", desc: "Show slash commands cheat sheet" },
    { name: "/audit", desc: "Audit data redaction enclave" },
    { name: "/summarize", desc: "Summarize the active webpage with citations" },
    { name: "/sludge-audit", desc: "Scan and disinfect predatory web patterns" },
    { name: "/cancel-helper", desc: "Find and confirm subscription cancel steps" },
    { name: "/stop", desc: "Emergency stop autonomous agent loop" }
  ];

  function renderSlashList(filter = "") {
    if (!slashList) return;
    slashList.innerHTML = "";
    const filtered = SLASH_COMMANDS.filter((cmd) => cmd.name.includes(filter.toLowerCase()) || cmd.desc.toLowerCase().includes(filter.toLowerCase()));
    filtered.forEach((cmd) => {
      const item = document.createElement("div");
      item.className = "slash-item";
      item.innerHTML = `
        <div class="slash-item-top">
          <span class="slash-item-name">${escapeHtml(cmd.name)}</span>
        </div>
        <div class="slash-item-desc">${escapeHtml(cmd.desc)}</div>
      `;
      item.addEventListener("click", () => {
        if (cmd.name === "/help") {
          openHelpModal();
        } else if (cmd.name === "/audit") {
          openAuditModal();
        } else if (cmd.name === "/stop") {
          stopAgentLoop();
        } else {
          promptInput.value = cmd.name;
          chatForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
        }
        slashMenu.classList.add("hidden");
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
      renameInput.value = wordmarkWrapper.textContent.trim();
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

  // Initialize 3D Living Cosmos Particle Globe (Strict MV3, zero eval)
  if (typeof initLivingCosmos === "function") {
    try {
      cosmosEngineInstance = initLivingCosmos({
        canvasId: "galaxyCanvas",
        containerId: "rrStarlightCeiling",
        nebulaIntensity: 0.88
      });
      window.__cosmosEngine = cosmosEngineInstance;
    } catch (e) {
      console.warn("Cosmos initialization notice:", e);
    }
  }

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
      return await fetch(url, { ...opts, signal: ctrl.signal });
    } finally {
      clearTimeout(timer);
    }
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
        diagnosticHealthStatus.textContent = `Server: Online • Key: ${data.hasApiKey ? 'Injected' : 'Missing'} • Model: ${DEFAULT_MODEL}`;
        diagnosticHealthStatus.style.color = '#10b981';
      } else {
        diagnosticHealthStatus.textContent = `Server: HTTP ${res.status}`;
        diagnosticHealthStatus.style.color = '#f59e0b';
      }
    } catch {
      diagnosticHealthStatus.textContent = "Optional diagnostic server offline";
      diagnosticHealthStatus.style.color = '#ef4444';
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
            model: DEFAULT_MODEL,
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
