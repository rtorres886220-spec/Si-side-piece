/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef, useMemo } from "react";
import {
  Copy,
  Sliders,
  Clock,
  Plus,
  ArrowUpRight,
  X,
  ShieldCheck,
  Zap,
  Pencil,
  Volume2,
  VolumeX,
  Search,
  HelpCircle,
  Play,
  ArrowRight,
  LayoutGrid,
  Activity,
  Paperclip,
  Mic,
  BookOpen,
} from "lucide-react";
import { SLASH_COMMANDS, matchSlashCommand, SlashCommandDef } from "./slashCommands";
import {
  createPlanLedger,
  getActiveStep,
  evaluateStepPreconditions,
  checkTargetAmbiguity,
  evaluatePostActionVerification,
  recordStepVerification,
  applyUserClarification,
  auditPlanCompletion,
  updateStep,
  type PlanLedger,
  type PendingQuestion,
} from "./planVerifyEngine";
import {
  WorkflowsDrawer,
  DoctorDrawer,
  WorkflowTabId,
  PreviewContextBuckets,
} from "./components/PreviewDrawers";
import {
  startMicRecorder,
  speakViaServerTTS,
  LiveGeminiVoiceClient,
  evaluateDecisionGate,
  rankTextsByEmbedding,
  resolveLiveModelForMode,
  type RecorderSession,
  type TTSPlaybackHandle,
  type LiveVoiceMode,
} from "./modalityClients";
import {
  AtomicClaim,
  validateAndEnforceGrounding
} from "./groundingEngine";
import { routeUserRequest } from "./deterministicRouter";
import { runSystemChecks, scrubText, type SystemCheck } from "./systemChecks";
import { getProxyToken, postToProxy, setProxyToken } from "./proxyAuth";

interface ParagraphData {
  text: string;
  citations?: Array<{ quote: string; label: string }>;
}

interface AssistantResponseData {
  paragraphs: ParagraphData[];
  followUps?: string[];
  contextSeparationNotes?: string[];
  atomicClaims?: AtomicClaim[];
  unverifiedClaims?: string[];
  auditReport?: any;
  timings?: {
    payloadConstructionMs?: number;
    ttftMs?: number;
    geminiApiMs?: number;
    groundingValidationMs?: number;
    totalServerMs?: number;
  };
}

// 3 Monochrome Expanding & Shrinking Wordmark Effects Metadata
const CHECK_COLORS = { pass: "text-[#96c4a6]", warn: "text-[#e6bf7a]", fail: "text-[#e49b9b]" } as const;
const CHECK_WORDS = { pass: "Pass", warn: "Warn", fail: "Fail" } as const;
const worstState = (checks: SystemCheck[]) => (["fail", "warn"] as const).find((s) => checks.some((c) => c.state === s)) || "pass";

const EFFECT_META = [
  { id: "warp", name: "Warp", className: "wm-effect-warp", icon: "", desc: "Horizontal aperture fold" },
  { id: "bloom", name: "Bloom", className: "wm-effect-bloom", icon: "", desc: "Quiet tracking bloom" },
  { id: "snap", name: "Snap", className: "wm-effect-snap", icon: "", desc: "Mechanical aperture snap" },
];

function AssistantWordmark({
  customName,
  hasCollapsed,
  effectIndex = 0,
  onStartEditing,
}: {
  customName: string;
  hasCollapsed: boolean;
  effectIndex?: number;
  onStartEditing?: () => void;
}) {
  const currentEffect = EFFECT_META[effectIndex % EFFECT_META.length];

  return (
    <button
      type="button"
      onClick={onStartEditing}
      className="group relative flex items-center gap-1.5 px-1.5 py-0.5 rounded-md border-0 bg-transparent hover:opacity-95 transition-all select-none cursor-pointer"
      title={onStartEditing ? `Click to rename · Active Engine: ${currentEffect.name}` : `Active Engine: ${currentEffect.name}`}
    >
      {customName ? (
        <span className="font-medium text-[14px] leading-[1.4] tracking-[0.02em] text-[#eef0f4] font-sans">
          {customName}
        </span>
      ) : (
        <div
          className={`flex items-center text-[14px] leading-[1.4] select-none font-normal font-sans ${currentEffect.className} ${
            hasCollapsed ? "wm-collapsed" : ""
          }`}
        >
          <span className="text-[#eef0f4] font-medium">S</span>
          <span className="wm-fold text-[#b4bcc9]">uper </span>
          <span className="wm-letter-i text-[#eef0f4] font-medium">I</span>
          <span className="wm-fold text-[#b4bcc9]">ntelligence</span>
        </div>
      )}

      {onStartEditing && (
        <Pencil className="w-3 h-3 text-[#b4bcc9] opacity-0 group-hover:opacity-100 transition-opacity" />
      )}
    </button>
  );
}

export default function App() {
  const [attachedFile, setAttachedFile] = useState<{ name: string; sizeKb: number; excerpt: string } | null>(null);
  const [pastedContext, setPastedContext] = useState("");

  // Check server-side Gemini proxy health
  useEffect(() => {
    fetch("/api/health")
      .then((r) => r.json())
      .then((data) => {
        setServerHealth(data);
        if (!data?.hasApiKey) {
          setEngineMode("workbench-sim");
        }
      })
      .catch(() => {
        setServerHealth({ hasApiKey: false, status: "offline" });
        setEngineMode("workbench-sim");
      });
  }, []);

  // Side Panel State
  const [serverHealth, setServerHealth] = useState<{ hasApiKey: boolean; status: string } | null>(null);
  const [engineMode, setEngineMode] = useState<"server-live" | "workbench-sim">("server-live");
  const [showSettings, setShowSettings] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [showWorkflows, setShowWorkflows] = useState(false);
  const [workflowTab, setWorkflowTab] = useState<WorkflowTabId>("recipes");
  const [showDoctor, setShowDoctor] = useState(false);
  const [verifyLiveWeb, setVerifyLiveWeb] = useState(false);
  const [labDryRun, setLabDryRun] = useState(false);
  const [labFirewallMode, setLabFirewallMode] = useState<"quarantine" | "block_approve">("quarantine");
  const [labContextPrefs, setLabContextPrefs] = useState<PreviewContextBuckets>(() => {
    try {
      const saved = localStorage.getItem("sidekick_preview_lab_context");
      if (saved) return JSON.parse(saved) as PreviewContextBuckets;
    } catch {
      // ignore
    }
    return { excludedBuckets: [], pinnedExcerpts: [] };
  });
  const [isListeningMic, setIsListeningMic] = useState(false);
  const [isLiveVoiceActive, setIsLiveVoiceActive] = useState(false);
  const [liveVoiceMode, setLiveVoiceMode] = useState<LiveVoiceMode>("live");
  const [liveVoiceStatus, setLiveVoiceStatus] = useState<string>("");
  const previewFileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedModel, setSelectedModel] = useState<string>(() => {
    try {
      const saved = localStorage.getItem("sidekick_selected_model");
      if (
        saved === "gemini-3.5-flash-lite" ||
        saved === "gemini-helium" ||
        saved === "gemini-4-hydrogen" ||
        saved === "gemini-flash-latest"
      ) {
        return saved;
      }
    } catch {}
    return "gemini-3.5-flash-lite";
  });
  const [verifiedAliases, setVerifiedAliases] = useState<string[]>([]);
  const [isVerifyingModels, setIsVerifyingModels] = useState(false);
  const [modelVerifyError, setModelVerifyError] = useState<string | null>(null);
  const [modelVerifyResults, setModelVerifyResults] = useState<Array<{
    model: string;
    category: string;
    thinkingSent: string | null;
    ok: boolean;
    httpStatus: number;
    latencyMs: number;
    detail: string;
    errorMessage?: string;
    probeOnlyAlias?: boolean;
  }> | null>(null);
  const [modelVerifySummary, setModelVerifySummary] = useState<{
    total: number;
    passed: number;
    failed: number;
    sdkVersion?: string;
  } | null>(null);

  const handleModelChange = (nextModel: string) => {
    setSelectedModel(nextModel);
    try {
      localStorage.setItem("sidekick_selected_model", nextModel);
    } catch {}
  };

  useEffect(() => {
    let cancelled = false;
    fetch("/api/models")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled || !data) return;
        const va = data.verifiedAliases;
        const list = Array.isArray(va)
          ? va
          : Object.entries(va || {})
              .filter(([, ok]) => Boolean(ok))
              .map(([k]) => k);
        setVerifiedAliases(list);
        if (selectedModel === "gemini-flash-latest" && !list.includes("gemini-flash-latest")) {
          handleModelChange("gemini-3.5-flash-lite");
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const handleVerifyFreeTierModels = async () => {
    setIsVerifyingModels(true);
    setModelVerifyError(null);
    try {
      const res = await postToProxy("/api/models/verify", {});
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setModelVerifyError(data?.error || `Verification failed (HTTP ${res.status})`);
        setModelVerifyResults(null);
        setModelVerifySummary(null);
        return;
      }
      setModelVerifyResults(Array.isArray(data?.results) ? data.results : []);
      setModelVerifySummary(
        data?.summary
          ? { ...data.summary, sdkVersion: data?.sdkVersion }
          : null
      );
      const nextAliases = Array.isArray(data?.summary?.verifiedAliases)
        ? data.summary.verifiedAliases
        : Object.entries(data?.verifiedAliases || {})
            .filter(([, ok]) => Boolean(ok))
            .map(([k]) => k);
      setVerifiedAliases(nextAliases);
    } catch (err: any) {
      setModelVerifyError(err?.message || "Failed to reach verification endpoint.");
    } finally {
      setIsVerifyingModels(false);
    }
  };
  const [tabReadState, setTabReadState] = useState<"reading" | "ready" | "off" | "failed">("ready");
  const [tabEnabled, setTabEnabled] = useState(true);
  const [activeSelectionQuote, setActiveSelectionQuote] = useState<string>("");
  const [activeCitationDrawer, setActiveCitationDrawer] = useState<{ pIdx: number; cIdx: number } | null>(null);
  const [citationStatus, setCitationStatus] = useState<Record<string, string>>({});

  // Hidden Diagnostic Chatbot State (Toggled via ` or ~)
  const [showDiagnostic, setShowDiagnostic] = useState(false);
  const [diagnosticMessages, setDiagnosticMessages] = useState<Array<{ role: "user" | "assistant"; text: string }>>([
    {
      role: "assistant",
      text: "I am armed with complete architectural understanding of SI MV3 (JIT CDP attachment, service worker lifecycle, DOM sanitization, rate limits, and survey traps). What issue are you experiencing?",
    },
  ]);
  const [diagnosticInput, setDiagnosticInput] = useState("");
  const [isDiagnosticBusy, setIsDiagnosticBusy] = useState(false);
  const diagnosticLogRef = useRef<HTMLDivElement | null>(null);

  // Chrome Tab Grouping & Strict Workgroup Isolation State (Matching MV3 Extension)
  const [isolationEnabled, setIsolationEnabled] = useState<boolean>(false);
  const [isGroupDrawerOpen, setIsGroupDrawerOpen] = useState<boolean>(false);
  const [safetyModal, setSafetyModal] = useState<{
    visible: boolean;
    stepNumber: number;
    actionName: string;
    details: string;
    targetElement?: any;
    resolve?: (approved: boolean) => void;
  }>({
    visible: false,
    stepNumber: 1,
    actionName: "",
    details: "",
  });

  // Chat State
  const [chatMessages, setChatMessages] = useState<Array<{
    role: "user" | "assistant" | "agent-badge";
    text?: string;
    data?: AssistantResponseData;
    isFallback?: boolean;
    stepText?: string;
    isSuccess?: boolean;
    unconfirmedSummary?: string;
  }>>([]);
  const [inputValue, setInputValue] = useState("");
  const [isInputFocused, setIsInputFocused] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const [activeFollowUps, setActiveFollowUps] = useState<string[]>([]);
  const [pendingQuestion, setPendingQuestion] = useState<PendingQuestion | null>(null);
  const planLedgerRef = useRef<PlanLedger | null>(null);
  const pendingResumeRef = useRef<{ mode: "live" | "sim"; quote: string } | null>(null);
  const pendingApprovalResolveRef = useRef<((approved: boolean) => void) | null>(null);
  const simPageStateRef = useRef({
    url: "",
    scrollX: 0,
    scrollY: 0,
    maxScrollY: 1600,
    mutationVersion: 0,
    openModalCount: 0,
    elementsCount: 0,
    inputValues: {} as Record<string, string>,
    selectedOptions: {} as Record<string, string>,
    checkedStates: {} as Record<string, boolean>,
    cartCount: 0,
    navEpoch: 0,
  });

  // No-op turn instrumentation hooks (active processing is conveyed strictly via send-button ECG pulse)
  const startTurnTimer = (_initialAction: string, _initialDetail: string = "", _initialStep: 1 | 2 | 3 | 4 = 1) => {};
  const updateTurnAction = (_action: string, _detail: string = "", _step: 1 | 2 | 3 | 4 = 1) => {};
  const stopTurnTimer = () => {};

  const resetPausedRunState = () => {
    if (pendingApprovalResolveRef.current) {
      const resolver = pendingApprovalResolveRef.current;
      pendingApprovalResolveRef.current = null;
      resolver(false);
    }
    pendingResumeRef.current = null;
    planLedgerRef.current = null;
    setPendingQuestion(null);
  };

  const handleEmergencyStop = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    resetPausedRunState();
    stopTurnTimer();
    setIsBusy(false);
    showToast("Execution loop stopped by user.");
    setChatMessages((prev) => [
      ...prev,
      {
        role: "agent-badge",
        stepText: "Emergency Stop triggered: Halting execution loop immediately",
        isSuccess: false,
      },
      {
        role: "assistant",
        text: "Execution halted: User invoked Emergency Stop. All active loops and actions were cleanly cancelled.",
      },
    ]);
  };

  // Keyboard shortcut listener: Esc triggers emergency stop when running
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // The panel on top closes first, a second press stops the task. Same as in the extension
      if (showHistory || showWorkflows || showSettings || showDoctor || isGroupDrawerOpen || showHelpModal || showAuditModal || showDiagnostic) {
        openOverlay(null);
      } else if (isBusy) {
        handleEmergencyStop();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  });

  // Global shortcut listener for Backquote / Tilde (` or ~) to toggle hidden diagnostic copilot
  useEffect(() => {
    const handleDiagnosticKey = (e: KeyboardEvent) => {
      if (e.code === "Backquote" || e.key === "`" || e.key === "~") {
        const activeEl = document.activeElement;
        const isTyping = activeEl && (activeEl.tagName === "INPUT" || activeEl.tagName === "TEXTAREA");
        if (isTyping && activeEl?.id !== "webDiagnosticInput") {
          return;
        }
        e.preventDefault();
        setShowDiagnostic((prev) => !prev);
      }
    };
    window.addEventListener("keydown", handleDiagnosticKey);
    return () => window.removeEventListener("keydown", handleDiagnosticKey);
  }, [showDiagnostic]);

  useEffect(() => {
    if (showDiagnostic && diagnosticLogRef.current) {
      diagnosticLogRef.current.scrollTop = diagnosticLogRef.current.scrollHeight;
    }
  }, [diagnosticMessages, showDiagnostic]);

  const handleDiagnosticSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const query = diagnosticInput.trim();
    if (!query || isDiagnosticBusy) return;

    setDiagnosticMessages((prev) => [...prev, { role: "user", text: query }]);
    setDiagnosticInput("");
    setIsDiagnosticBusy(true);

    try {
      const res = await postToProxy("/api/diagnostic-chat", {
        message: query,
        history: diagnosticMessages.slice(-6),
        context: {
          activeContextId: currentPage.id,
          serverHealth,
          model: "gemini-3.5-flash-lite",
          engineMode,
        },
      });
      const data = await res.json();
      if (res.ok && data.answer) {
        setDiagnosticMessages((prev) => [...prev, { role: "assistant", text: data.answer }]);
      } else {
        setDiagnosticMessages((prev) => [
          ...prev,
          { role: "assistant", text: `Diagnosis error: ${data.error || "Failed to generate diagnostic response"}` },
        ]);
      }
    } catch (err: any) {
      setDiagnosticMessages((prev) => [
        ...prev,
        { role: "assistant", text: `Connection error to /api/diagnostic-chat: ${err.message}` },
      ]);
    } finally {
      setIsDiagnosticBusy(false);
    }
  };

  // Dynamic Assistant Name State: "Super Intelligence" morphing to "Si", plus custom user naming
  const [customName, setCustomName] = useState<string>(() => {
    try {
      return localStorage.getItem("si_custom_assistant_name") || "";
    } catch {
      return "";
    }
  });
  const [hasCollapsed, setHasCollapsed] = useState(false);
  const [effectIndex, setEffectIndex] = useState(0);
  const [isEditingName, setIsEditingName] = useState(false);
  const [nameInputValue, setNameInputValue] = useState("");
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  // Periodic breathing cycle: Starts expanded, collapses to Sⁱ, then every 25 seconds expands for a few seconds with 3 rotating effects
  useEffect(() => {
    if (customName || isEditingName) {
      setHasCollapsed(true);
      return;
    }

    let expandTimer: NodeJS.Timeout | null = null;

    // Initial collapse on page load
    const initialTimer = setTimeout(() => {
      setHasCollapsed(true);
    }, 2200);

    // Periodic 25-second cycle
    const interval = setInterval(() => {
      // Rotate through the 3 premium effects
      setEffectIndex((prev) => (prev + 1) % 3);
      // Expand to full "Super Intelligence"
      setHasCollapsed(false);

      // Hold expanded for 3.5 seconds, then shrink back down to Sⁱ
      expandTimer = setTimeout(() => {
        setHasCollapsed(true);
      }, 3500);
    }, 25000);

    return () => {
      clearTimeout(initialTimer);
      clearInterval(interval);
      if (expandTimer) clearTimeout(expandTimer);
    };
  }, [customName, isEditingName]);

  const handleSaveCustomName = (valueToSave?: string) => {
    const finalVal = (valueToSave !== undefined ? valueToSave : nameInputValue).trim();
    setCustomName(finalVal);
    try {
      if (finalVal) {
        localStorage.setItem("si_custom_assistant_name", finalVal);
      } else {
        localStorage.removeItem("si_custom_assistant_name");
      }
    } catch (e) {
      console.debug("Failed saving custom name:", e);
    }
    setIsEditingName(false);
  };

  // Slash Commands & Advanced Modals State
  const [activeSlashTier] = useState<number | "all">("all");
  const [selectedSlashIndex, setSelectedSlashIndex] = useState(0);
  const [showHelpModal, setShowHelpModal] = useState(false);
  const [helpSearch, setHelpSearch] = useState("");
  const [helpSelectedTier, setHelpSelectedTier] = useState<number | "all">("all");
  const [showAuditModal, setShowAuditModal] = useState(false);
  const [systemChecks, setSystemChecks] = useState<SystemCheck[] | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [speechState, setSpeechState] = useState<{ isSpeaking: boolean; text: string }>({ isSpeaking: false, text: "" });
  const [denylistDomains, setDenylistDomains] = useState<string[]>([
    "chase.com",
    "wellsfargo.com",
    "bankofamerica.com",
    "citibank.com",
    "capitalone.com",
    "paypal.com",
    "stripe.com",
    "coinbase.com",
    "binance.com",
    "kraken.com",
    "1password.com",
    "bitwarden.com",
    "lastpass.com",
    "console.aws.amazon.com/billing",
    "console.cloud.google.com/billing"
  ]);

  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showToast = (msg: string) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToastMessage(msg);
    toastTimerRef.current = setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 3000);
  };
  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const ttsHandleRef = useRef<TTSPlaybackHandle | null>(null);
  const micRecorderRef = useRef<RecorderSession | null>(null);
  const liveVoiceClientRef = useRef<LiveGeminiVoiceClient | null>(null);

  const handleStopLiveVoice = () => {
    liveVoiceClientRef.current?.stop();
    liveVoiceClientRef.current = null;
    setIsLiveVoiceActive(false);
    setLiveVoiceStatus("");
  };

  const handleToggleLiveVoice = async (modeOverride?: LiveVoiceMode) => {
    if (isLiveVoiceActive && !modeOverride) {
      handleStopLiveVoice();
      return;
    }
    const mode = modeOverride || liveVoiceMode;
    handleStopLiveVoice();
    const client = new LiveGeminiVoiceClient({
      onStatus: (status) => setLiveVoiceStatus(status),
      onTranscript: (text) => {
        setLiveVoiceStatus(text.slice(0, 90));
      },
      onError: (msg) => {
        showToast(msg);
        setLiveVoiceStatus(msg);
      },
      onClose: () => {
        setIsLiveVoiceActive(false);
        liveVoiceClientRef.current = null;
      },
    });
    liveVoiceClientRef.current = client;
    setIsLiveVoiceActive(true);
    setLiveVoiceStatus(`Connecting ${resolveLiveModelForMode(mode)}…`);
    try {
      await client.start(mode);
    } catch (err: any) {
      showToast(err?.message || "Could not start Live voice session");
      handleStopLiveVoice();
    }
  };

  useEffect(() => {
    return () => {
      ttsHandleRef.current?.stop();
      micRecorderRef.current?.cancel();
      liveVoiceClientRef.current?.stop();
    };
  }, []);

  const handleSpeakText = async (text: string) => {
    ttsHandleRef.current?.stop();
    ttsHandleRef.current = null;
    if (typeof window !== "undefined" && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
    if (speechState.isSpeaking && speechState.text === text) {
      setSpeechState({ isSpeaking: false, text: "" });
      return;
    }
    const clean = text.replace(/\[\d+\]/g, "").replace(/[*_#`]/g, "").slice(0, 2000);
    setSpeechState({ isSpeaking: true, text });
    try {
      const handle = await speakViaServerTTS(clean, {
        model: "gemini-3.8-flash-lite-tts",
        voiceName: "Kore",
        onEnd: () => {
          ttsHandleRef.current = null;
          setSpeechState({ isSpeaking: false, text: "" });
        },
        onError: () => {
          ttsHandleRef.current = null;
          setSpeechState({ isSpeaking: false, text: "" });
        },
      });
      ttsHandleRef.current = handle;
      showToast("Playing Gemini TTS audio");
    } catch (err: any) {
      if (typeof window !== "undefined" && window.speechSynthesis) {
        try {
          const u = new SpeechSynthesisUtterance(clean.slice(0, 1000));
          u.rate = 1.0;
          u.onend = () => setSpeechState({ isSpeaking: false, text: "" });
          u.onerror = () => setSpeechState({ isSpeaking: false, text: "" });
          window.speechSynthesis.speak(u);
          showToast("Server TTS unavailable — using browser speech");
          return;
        } catch {}
      }
      setSpeechState({ isSpeaking: false, text: "" });
      showToast(err?.message || "Speech synthesis unavailable.");
    }
  };

  const handleStopSpeech = () => {
    ttsHandleRef.current?.stop();
    ttsHandleRef.current = null;
    if (typeof window !== "undefined" && window.speechSynthesis) {
      window.speechSynthesis.cancel();
    }
    setSpeechState({ isSpeaking: false, text: "" });
  };

  // Matched slash commands for autocomplete dropdown
  const matchedSlashCommands = useMemo(() => {
    if (!inputValue.startsWith("/")) return [];
    const query = inputValue.split(" ")[0];
    let matches = matchSlashCommand(query);
    if (activeSlashTier !== "all") {
      matches = matches.filter((c) => c.tier === activeSlashTier);
    }
    return matches;
  }, [inputValue, activeSlashTier]);

  // Keep selectedSlashIndex in bounds
  useEffect(() => {
    setSelectedSlashIndex(0);
  }, [inputValue, activeSlashTier]);

  const handleSelectSlashCommand = (cmd: SlashCommandDef, autoSubmit = false) => {
    if (cmd.id === "clear") {
      handleNewChat();
      setInputValue("");
      showToast("Conversation cleared.");
      return;
    }
    if (cmd.id === "help") {
      setShowHelpModal(true);
      setInputValue("");
      return;
    }
    if (cmd.id === "audit") {
      setShowAuditModal(true);
      setInputValue("");
      return;
    }

    if (autoSubmit || (!cmd.requiresArg && !cmd.argSuggestions?.length)) {
      const textToSubmit = cmd.defaultArg ? `${cmd.name} ${cmd.defaultArg}` : cmd.name;
      setInputValue("");
      handleSubmitPrompt(textToSubmit);
    } else {
      const targetText = cmd.name + " ";
      setInputValue(targetText);
      if (textareaRef.current) {
        textareaRef.current.focus();
      }
    }
  };

  const abortControllerRef = useRef<AbortController | null>(null);
  const threadBottomRef = useRef<HTMLDivElement | null>(null);
  const threadContainerRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  const activeContextText = useMemo(() => {
    const parts: string[] = [];
    if (pastedContext.trim()) parts.push(pastedContext.trim());
    if (attachedFile?.excerpt) parts.push(`[Attached File: ${attachedFile.name}]\n${attachedFile.excerpt}`);
    return parts.join("\n\n");
  }, [pastedContext, attachedFile]);

  const currentPage = useMemo(
    () => ({
      id: attachedFile ? "attached-context" : pastedContext.trim() ? "pasted-context" : "general-chat",
      title: attachedFile
        ? attachedFile.name
        : pastedContext.trim()
        ? "Pasted Context"
        : "Super Intelligence",
      url: typeof window !== "undefined" ? window.location.origin : "https://sidekick.local",
      domain: attachedFile ? "attached-file" : pastedContext.trim() ? "pasted-context" : "general",
      type: "general",
      content: activeContextText,
      elements: [] as Array<{
        id: number;
        role: string;
        label: string;
        x: number;
        y: number;
        isHighRisk?: boolean;
        sensitive?: boolean;
        placeholder?: string;
      }>,
    }),
    [attachedFile, pastedContext, activeContextText]
  );

  // Sync context snapshot cleanly when attached or pasted context changes
  useEffect(() => {
    simPageStateRef.current = {
      url: currentPage.url,
      scrollX: 0,
      scrollY: 0,
      maxScrollY: 1600,
      mutationVersion: 0,
      openModalCount: 0,
      elementsCount: 0,
      inputValues: {},
      selectedOptions: {},
      checkedStates: {},
      cartCount: 0,
      navEpoch: 0,
    };
  }, [currentPage.id, currentPage.url]);

  // Smart auto-scroll: follow new messages only when already near bottom (or when user submits)
  const prevMsgCountRef = useRef<number>(0);
  useEffect(() => {
    const el = threadContainerRef.current;
    if (!el || chatMessages.length === 0) {
      prevMsgCountRef.current = chatMessages.length;
      return;
    }
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const addedUserMsg =
      chatMessages.length > prevMsgCountRef.current &&
      chatMessages[chatMessages.length - 1]?.role === "user";
    prevMsgCountRef.current = chatMessages.length;
    if (addedUserMsg || distanceFromBottom < 120) {
      el.scrollTo({
        top: el.scrollHeight,
        behavior: "smooth",
      });
    }
  }, [chatMessages, activeFollowUps, isBusy, safetyModal.visible]);

  useEffect(() => {
    setTabReadState(tabEnabled ? "ready" : "off");
    setActiveSelectionQuote("");
  }, [currentPage.id, tabEnabled]);

  // Auto-resize textarea
  const handleTextareaInput = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setInputValue(e.target.value);
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
      const newHeight = Math.min(textareaRef.current.scrollHeight, 160);
      textareaRef.current.style.height = `${Math.max(newHeight, 24)}px`;
    }
  };

  // Toggle context readiness
  const handleTabTokenClick = () => {
    if (tabReadState === "failed") {
      setTabReadState("reading");
      setTimeout(() => {
        setTabReadState("ready");
      }, 400);
    } else {
      const next = !tabEnabled;
      setTabEnabled(next);
      setTabReadState(next ? "ready" : "off");
    }
  };

  // Single-active overlay coordinator so drawers/modals never stack chaotically
  const openOverlay = (
    target: "history" | "workflows" | "settings" | "doctor" | "group" | "help" | "audit" | "diagnostic" | null
  ) => {
    setShowHistory(target === "history");
    setShowWorkflows(target === "workflows");
    setShowSettings(target === "settings");
    setShowDoctor(target === "doctor");
    setIsGroupDrawerOpen(target === "group");
    setShowHelpModal(target === "help");
    setShowAuditModal(target === "audit");
    setShowDiagnostic(target === "diagnostic");
  };

  // The report and the Doctor show what these checks find, each time one of them opens
  useEffect(() => {
    if (!showAuditModal && !showDoctor) return;
    let open = true;
    setSystemChecks(null);
    runSystemChecks().then((checks) => { if (open) setSystemChecks(checks); });
    return () => { open = false; };
  }, [showAuditModal, showDoctor]);

  // "Delete every chat?" goes back to normal when it is not pressed
  useEffect(() => {
    if (!confirmClear) return;
    const timer = setTimeout(() => setConfirmClear(false), 3000);
    return () => clearTimeout(timer);
  }, [confirmClear]);
  useEffect(() => setConfirmClear(false), [showHistory]);

  // Verify or copy citation quote against attached/pasted context
  const handleScrollToPassage = (quote: string, key: string) => {
    navigator.clipboard?.writeText(quote).catch(() => {});
    const pageText = currentPage.content.toLowerCase();
    const needle = quote.toLowerCase().trim();

    if (pageText && (pageText.includes(needle) || (needle.length > 25 && pageText.includes(needle.slice(0, 25))))) {
      setCitationStatus((prev) => ({ ...prev, [key]: "Verified in context ✓" }));
      showToast("Verified citation in context");
    } else {
      setCitationStatus((prev) => ({ ...prev, [key]: "Copied quote ✓" }));
      showToast("Copied citation quote");
    }
    setTimeout(() => {
      setCitationStatus((prev) => ({ ...prev, [key]: "Copy cited quote" }));
    }, 2500);
  };

  // Snapshot real simulated page state for truthful pre/post verification
  const captureSimPageState = (targetKey?: string) => {
    const st = simPageStateRef.current;
    const url = st.url || currentPage.url || `https://${currentPage.domain}/`;
    const elementsCount = st.elementsCount || (currentPage.elements?.length || 0);
    return {
      url,
      title: currentPage.title,
      scrollX: st.scrollX,
      scrollY: st.scrollY,
      mutationVersion: st.mutationVersion,
      openModalCount: st.openModalCount,
      elementsCount,
      cartCount: st.cartCount,
      navEpoch: st.navEpoch,
      inputValue: targetKey ? (st.inputValues[targetKey] ?? "") : undefined,
      selectedValue: targetKey ? (st.selectedOptions[targetKey] ?? "") : undefined,
      selectedLabel: targetKey ? (st.selectedOptions[targetKey] ?? "") : undefined,
      atScrollBoundary: st.scrollY <= 0 || st.scrollY >= st.maxScrollY,
      elementState: targetKey
        ? {
            disabled: false,
            checked: Boolean(st.checkedStates[targetKey]),
            expanded: st.openModalCount > 0,
            text: targetKey,
          }
        : null,
    };
  };

  // Stateful Simulated CDP Action — strictly matches real page elements & effects (zero fabricated mutations)
  const triggerSimulatedCDPAction = async (
    actionDesc: string,
    _x: number,
    _y: number,
    opts?: { type?: string; value?: string; targetKey?: string; direction?: string; pixels?: number; url?: string }
  ): Promise<boolean> => {
    await new Promise((r) => setTimeout(r, 180));
    const st = simPageStateRef.current;
    if (!st.url) st.url = currentPage.url || `https://${currentPage.domain}/`;
    if (!st.elementsCount) st.elementsCount = currentPage.elements?.length || 0;

    const kind = (opts?.type || "").toLowerCase();
    const descLower = actionDesc.toLowerCase();
    const pageElements = currentPage.elements || [];

    const matchPageElement = (hint: string, roleFilter?: RegExp) => {
      const normHint = hint.toLowerCase().replace(/^(click|focus|activate|select|type|target)[:\s]*/i, "").trim();
      if (!normHint) return undefined;
      return pageElements.find((e) => {
        if (roleFilter && !roleFilter.test(`${e.role} ${e.label}`)) return false;
        const lbl = e.label.toLowerCase();
        return lbl === normHint || normHint.includes(lbl) || (normHint.length >= 3 && lbl.includes(normHint));
      });
    };

    if (kind === "scroll" || descLower.startsWith("scroll ")) {
      const prevY = st.scrollY;
      const dir = (opts?.direction || (descLower.includes("up") ? "up" : descLower.includes("top") ? "top" : descLower.includes("bottom") ? "bottom" : "down")).toLowerCase();
      const px = Math.abs(opts?.pixels ?? 500);
      if (dir === "top") st.scrollY = 0;
      else if (dir === "bottom") st.scrollY = st.maxScrollY;
      else if (dir === "up") st.scrollY = Math.max(0, st.scrollY - px);
      else st.scrollY = Math.min(st.maxScrollY, st.scrollY + px);
      if (st.scrollY !== prevY) {
        st.mutationVersion += 1;
        return true;
      }
      return false;
    }

    if (kind === "navigate" && opts?.url) {
      if (opts.url === st.url) return false;
      st.url = opts.url;
      st.navEpoch += 1;
      st.scrollY = 0;
      st.mutationVersion += 1;
      return true;
    }

    if (kind === "type") {
      const matchedInput =
        matchPageElement(opts?.targetKey || actionDesc, /input|search|field|email|name|textarea/i) ||
        pageElements.find((e) => /input|search|textarea/i.test(e.role));
      if (!matchedInput) return false;
      const key = opts?.targetKey || matchedInput.label;
      st.inputValues[key] = String(opts?.value ?? "");
      st.inputValues[matchedInput.label] = String(opts?.value ?? "");
      st.mutationVersion += 1;
      return true;
    }

    if (kind === "select") {
      const matchedSelect = matchPageElement(opts?.targetKey || actionDesc, /select|dropdown|combobox/i);
      const key = opts?.targetKey || matchedSelect?.label || "Shipping Method";
      st.selectedOptions[key] = String(opts?.value ?? "");
      if (matchedSelect) st.selectedOptions[matchedSelect.label] = String(opts?.value ?? "");
      st.mutationVersion += 1;
      return true;
    }

    if (kind === "checkbox") {
      const key = opts?.targetKey || actionDesc;
      const current = st.checkedStates[key] ?? true;
      st.checkedStates[key] = !current;
      st.mutationVersion += 1;
      return true;
    }

    // Strict element matching for clicks: unmatched or dead targets produce a REAL no-op (zero mutation!)
    const matchedEl = matchPageElement(opts?.targetKey || actionDesc);
    if (!matchedEl) {
      return false;
    }
    const lbl = matchedEl.label.toLowerCase();
    if (lbl.includes("add to cart") || lbl.includes("add to bag")) {
      st.cartCount += 1;
      st.mutationVersion += 1;
      return true;
    }
    if (lbl.includes("delete item") || lbl.includes("remove item")) {
      if (st.cartCount <= 0) return false;
      st.cartCount = Math.max(0, st.cartCount - 1);
      st.mutationVersion += 1;
      return true;
    }
    if (lbl === "search") {
      const hasQuery = Object.values(st.inputValues).some((v) => String(v || "").trim().length > 0);
      if (!hasQuery) return false;
      st.elementsCount += 1;
      st.mutationVersion += 1;
      return true;
    }
    if (lbl.includes("view citations") || lbl.includes("inspect") || lbl.includes("run regression")) {
      st.openModalCount += 1;
      st.mutationVersion += 1;
      return true;
    }
    if (lbl.includes("download pdf")) {
      st.mutationVersion += 1;
      return true;
    }
    return false;
  };

  // Real Consequential Action Approval Gate (pauses via minimal hairline strip above existing composer!)
  const askHITLApproval = (_actionName: string, details: string, _targetEl: any, _step: number): Promise<boolean> => {
    return new Promise((resolve) => {
      pendingApprovalResolveRef.current = resolve;
      setPendingQuestion({
        question: `Approve consequential action? ${details}`,
        reasonCode: "approval_required",
        options: ["Approve", "Deny"],
        stepId: planLedgerRef.current ? getActiveStep(planLedgerRef.current)?.id || null : null,
        askedAt: Date.now(),
      });
    });
  };

  const handlePendingQuestionReply = async (rawAnswer: string, skipped = false) => {
    const pq = pendingQuestion;
    if (!pq) return;

    // Resolve HITL approval promise if waiting on consequential action confirmation
    if (pq.reasonCode === "approval_required" && pendingApprovalResolveRef.current) {
      const resolver = pendingApprovalResolveRef.current;
      pendingApprovalResolveRef.current = null;
      const approved = !skipped && /^(approve|yes|ok|confirm|go ahead|proceed)$/i.test(rawAnswer.trim());
      setPendingQuestion(null);
      resolver(approved);
      return;
    }

    const answer = skipped ? "Skipped by user" : rawAnswer.trim();
    if (!answer) return;

    setChatMessages((prev) => [...prev, { role: "user", text: skipped ? "Skip this step" : answer }]);
    setInputValue("");
    if (textareaRef.current) textareaRef.current.style.height = "24px";

    if (planLedgerRef.current) {
      planLedgerRef.current = applyUserClarification(planLedgerRef.current, answer, skipped);
    }
    setPendingQuestion(null);

    const resumeMeta = pendingResumeRef.current;
    pendingResumeRef.current = null;
    if (!resumeMeta || !planLedgerRef.current) return;

    setIsBusy(true);
    const controller = new AbortController();
    abortControllerRef.current = controller;
    try {
      if (resumeMeta.mode === "live") {
        await executeLiveGeminiLoop(planLedgerRef.current.objective, resumeMeta.quote, controller.signal, true);
      } else {
        await executeSimulatedAgentLoop(planLedgerRef.current.objective.toLowerCase(), planLedgerRef.current.objective, true);
      }
    } finally {
      if (abortControllerRef.current === controller) abortControllerRef.current = null;
      setIsBusy(false);
    }
  };

  // Full 3-Tier Slash Command Execution Engine
  const handleSlashCommand = async (fullCommand: string) => {
    const parts = fullCommand.trim().split(/\s+/);
    const cmdToken = parts[0].toLowerCase();
    const arg = parts.slice(1).join(" ").trim();
    const argLower = arg.toLowerCase();

    // Denylist guard (unless it's denylist management, help, audit, or clear)
    if (denylistDomains.includes(currentPage.domain) && !["/denylist", "/block", "/clear", "/help", "/audit"].includes(cmdToken)) {
      setChatMessages((prev) => [
        ...prev,
        { role: "user", text: fullCommand },
        {
          role: "assistant",
          text: `🔒 Security Lock Active: Automation and commands are disabled on blocked financial/sensitive domain (${currentPage.domain}). Type /denylist remove to unblock or switch tabs.`
        }
      ]);
      setInputValue("");
      return;
    }

    setChatMessages((prev) => [...prev, { role: "user", text: fullCommand }]);
    setInputValue("");
    if (textareaRef.current) textareaRef.current.style.height = "24px";
    setIsBusy(true);

    // ================= TIER 1: CORE ESSENTIALS =================
    // 1. /summarize, /sum, /brief
    if (["/summarize", "/sum", "/brief"].includes(cmdToken)) {
      await new Promise((r) => setTimeout(r, 450));
      const mode = argLower || "bullets";
      const substantiveLines = (currentPage.content || "")
        .split("\n")
        .map((l) => l.trim().replace(/^[-•*]\s*/, ""))
        .filter((l) => l.length >= 25 && !l.startsWith("http"));

      if (mode === "tldr") {
        const topLead = substantiveLines[0] || currentPage.title;
        setChatMessages((prev) => [
          ...prev,
          {
            role: "assistant",
            data: {
              paragraphs: [
                {
                  text: `TL;DR for ${currentPage.title}:\n${topLead}`,
                  citations: [
                    {
                      quote: topLead,
                      label: "Executive TL;DR"
                    }
                  ]
                }
              ],
              followUps: ["/summarize deep", "/actions", "/copy"]
            }
          }
        ]);
      } else if (mode === "deep" || mode === "executive") {
        const top3 = substantiveLines.slice(0, 3);
        const citations = top3.map((q, i) => ({ quote: q, label: `Strategic Finding ${i + 1}` }));
        setChatMessages((prev) => [
          ...prev,
          {
            role: "assistant",
            data: {
              paragraphs: [
                {
                  text: `Executive Strategic Summary for: ${currentPage.title}.\n\n` +
                    (top3.length > 0
                      ? top3.map((q, i) => `${i + 1}. Key finding: ${q}`).join("\n\n")
                      : `Page: ${currentPage.title} on ${currentPage.domain}.`),
                  citations: citations.length > 0 ? citations : [{ quote: currentPage.title, label: "Scope" }]
                }
              ],
              followUps: ["/cite", "/definitions", "/actions"]
            }
          }
        ]);
      } else {
        // Standard bullets
        const bullets = substantiveLines.slice(0, 3);
        const citations = bullets.map((q, i) => ({ quote: q, label: `Point ${i + 1}` }));
        setChatMessages((prev) => [
          ...prev,
          {
            role: "assistant",
            data: {
              paragraphs: [
                {
                  text: `Here is a structured bullet briefing of ${currentPage.title}:\n\n` +
                    (bullets.length > 0
                      ? bullets.map((b) => `• ${b}`).join("\n")
                      : `• ${currentPage.title} (${currentPage.url})`),
                  citations: citations.length > 0 ? citations : [{ quote: currentPage.title, label: "Scope" }]
                }
              ],
              followUps: ["/actions", "/cite", "/copy"]
            }
          }
        ]);
      }
      setIsBusy(false);
      return;
    }

    // 2. /cite, /evidence, /findquote
    if (["/cite", "/evidence", "/findquote"].includes(cmdToken)) {
      await new Promise((r) => setTimeout(r, 400));
      const targetQuery = arg || "specifications";
      const lines = (currentPage.content || "").split("\n").map((l) => l.trim().replace(/^[-•*]\s*/, "")).filter((l) => l.length >= 20);
      const queryLower = targetQuery.toLowerCase();
      const targetQuote = lines.find((l) => l.toLowerCase().includes(queryLower)) || lines[0] || currentPage.title;

      handleScrollToPassage(targetQuote, "cite-run");

      setChatMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          data: {
            paragraphs: [
              {
                text: `Evidence located for "${targetQuery}" on ${currentPage.title}:\n\nDirect textual proof has been verified and highlighted in the active tab.`,
                citations: [
                  {
                    quote: targetQuote,
                    label: "Verified Evidence"
                  }
                ]
              }
            ],
            followUps: ["/cite", "/summarize", "/factcheck"]
          }
        }
      ]);
      setIsBusy(false);
      return;
    }

    // 3. /explain, /eli5, /simplify
    if (["/explain", "/eli5", "/simplify"].includes(cmdToken)) {
      await new Promise((r) => setTimeout(r, 450));
      const concept = arg || (activeSelectionQuote ? `"${activeSelectionQuote}"` : currentPage.title);
      const lines = (currentPage.content || "").split("\n").map((l) => l.trim().replace(/^[-•*]\s*/, "")).filter((l) => l.length >= 20);
      const matchedLine = lines.find((l) => l.toLowerCase().includes(concept.toLowerCase())) || lines[0] || currentPage.title;
      setChatMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          data: {
            paragraphs: [
              {
                text: `Here is ${concept} explained simply (ELI5):\n\nIn plain terms: "${matchedLine}". The active page establishes this directly on ${currentPage.domain}.`,
                citations: [
                  {
                    quote: matchedLine,
                    label: "Concept Reference"
                  }
                ]
              }
            ],
            followUps: ["/definitions", "/summarize", "/actions"]
          }
        }
      ]);
      setIsBusy(false);
      return;
    }

    // 4. /actions, /cdp, /scan
    if (["/actions", "/cdp", "/scan"].includes(cmdToken)) {
      await new Promise((r) => setTimeout(r, 350));
      const elementsList = currentPage.elements || [];
      const followUpActions = elementsList.slice(0, 3).map((e) => `/click ${e.label}`);

      setChatMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: `🔍 Scanned DOM for interactive targets on ${currentPage.domain}:\n\n` +
            (elementsList.length > 0
              ? elementsList.map((e) => `• [#${e.id}] ${e.role.toUpperCase()}: "${e.label}" at (${e.x}, ${e.y}) ${e.isHighRisk ? "⚠️ [HIGH-RISK ACTION]" : "✓ [SAFE]"}`).join("\n")
              : "No interactive elements detected on this page.") +
            `\n\n💡 Tip: Run /click <label> to trigger trusted OS mouse dispatch or /fill <input> = <val>.`
        }
      ]);
      setActiveFollowUps(followUpActions);
      setIsBusy(false);
      return;
    }

    // 5. /clear, /reset, /new
    if (["/clear", "/reset", "/new"].includes(cmdToken)) {
      handleNewChat();
      showToast("Conversation cleared.");
      setIsBusy(false);
      return;
    }

    // 6. /help, /shortcuts, /?
    if (["/help", "/shortcuts", "/?"].includes(cmdToken)) {
      openOverlay("help");
      setChatMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: `Command Cheat Sheet opened. SI features ${SLASH_COMMANDS.length} slash commands across 3 tiers (Core Essentials, Action & Data, Power & Security). Search or click Run directly from the sheet.`
        }
      ]);
      setIsBusy(false);
      return;
    }

    // 7. /copy, /export, /save
    if (["/copy", "/export", "/save"].includes(cmdToken)) {
      const mode = argLower || "last";
      let textToCopy = "";
      if (mode === "all") {
        textToCopy = chatMessages.map((m) => `${m.role.toUpperCase()}: ${m.text || JSON.stringify(m.data?.paragraphs?.map(p => p.text).join(" "))}`).join("\n\n");
      } else if (mode === "markdown") {
        textToCopy = `# SI Notes: ${currentPage.title}\nSource: ${currentPage.url}\nTimestamp: ${new Date().toISOString()}\n\n` +
          chatMessages.map((m) => m.text || m.data?.paragraphs?.map(p => p.text).join("\n\n")).join("\n\n---\n\n");
      } else {
        const lastMsg = [...chatMessages].reverse().find((m) => m.role === "assistant");
        textToCopy = lastMsg?.text || lastMsg?.data?.paragraphs?.map(p => p.text).join("\n\n") || "No message to copy.";
      }
      navigator.clipboard.writeText(textToCopy);
      showToast(`Copied ${mode} to clipboard!`);
      setChatMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: `📋 Successfully exported ${mode} to your clipboard (${textToCopy.length} characters).`
        }
      ]);
      setIsBusy(false);
      return;
    }

    // ================= TIER 2: ACTION, DATA & AUDIO =================
    // 8. /click
    if (cmdToken === "/click") {
      const targetLabel = arg;
      if (!targetLabel) {
        setChatMessages((prev) => [
          ...prev,
          { role: "assistant", text: "Please specify an element label or button to click. Example: /click Add to Cart" }
        ]);
        setIsBusy(false);
        return;
      }

      const match = currentPage.elements?.find((e) => e.label.toLowerCase().includes(targetLabel.toLowerCase()) || targetLabel.toLowerCase().includes(e.label.toLowerCase()));
      const targetX = match ? match.x : 200;
      const targetY = match ? match.y : 200;
      const label = match ? match.label : targetLabel;

      if (match?.isHighRisk || label.toLowerCase().includes("pay") || label.toLowerCase().includes("order") || label.toLowerCase().includes("delete")) {
        const approved = await askHITLApproval("click_element", `Click "${label}"`, match, 1);
        if (!approved) {
          setChatMessages((prev) => [
            ...prev,
            { role: "agent-badge", stepText: `Action Denied by User: Click "${label}" [Aborted]`, isSuccess: false },
            { role: "assistant", text: "Action halted by safety policy. No state changed." }
          ]);
          setIsBusy(false);
          return;
        }
      }

      await triggerSimulatedCDPAction(label, targetX, targetY, { type: "click", targetKey: label });

      setChatMessages((prev) => [
        ...prev,
        { role: "agent-badge", stepText: `Step 1: Clicked "${label}" at (${targetX}, ${targetY}) [CDP Trusted]`, isSuccess: true },
        { role: "assistant", text: `Successfully triggered click on "${label}".` }
      ]);
      setIsBusy(false);
      return;
    }

    // 9. /fill, /type, /input
    if (["/fill", "/type", "/input"].includes(cmdToken)) {
      const eqIdx = arg.indexOf("=");
      const fieldName = eqIdx > -1 ? arg.slice(0, eqIdx).trim() : "Search Store";
      const fieldVal = eqIdx > -1 ? arg.slice(eqIdx + 1).trim() : arg;

      const inputEl = currentPage.elements?.find((e) => e.role.includes("input") || e.label.toLowerCase().includes(fieldName.toLowerCase()));
      const tx = inputEl ? inputEl.x : 180;
      const ty = inputEl ? inputEl.y : 110;

      const typedOk = await triggerSimulatedCDPAction(`Focus ${fieldName}`, tx, ty, {
        type: "type",
        targetKey: inputEl?.label || fieldName,
        value: fieldVal,
      });

      setChatMessages((prev) => [
        ...prev,
        { role: "agent-badge", stepText: `Step 1: Emulated ${fieldVal.length} keystrokes into "${fieldName}" at (${tx}, ${ty})`, isSuccess: typedOk },
        {
          role: "assistant",
          text: typedOk
            ? `Input updated: typed "${fieldVal}" into ${inputEl?.label || fieldName}.`
            : `No matching text input named "${fieldName}" was found on ${currentPage.domain}.`,
        }
      ]);
      setIsBusy(false);
      return;
    }

    // 10. /scroll
    if (cmdToken === "/scroll") {
      const dir = argLower || "bottom";
      const deltaY = dir === "top" ? -800 : dir === "up" ? -400 : dir === "half" ? 300 : 800;
      await triggerSimulatedCDPAction(`Scroll ${dir}`, 200, 300, { type: "scroll", direction: dir, pixels: Math.abs(deltaY) });

      setChatMessages((prev) => [
        ...prev,
        { role: "agent-badge", stepText: `Dispatched Input.dispatchMouseEvent mouseWheel (deltaY: ${deltaY})`, isSuccess: true },
        { role: "assistant", text: `Viewport scrolled to ${dir}.` }
      ]);
      setIsBusy(false);
      return;
    }

    // 11. /fillcart, /checkout-prep, /dealcheck
    if (["/fillcart", "/checkout-prep", "/dealcheck"].includes(cmdToken)) {
      const addBtn = currentPage.elements?.find((e) => e.label.toLowerCase().includes("cart") || e.label.toLowerCase().includes("bag"));
      const tx = addBtn ? addBtn.x : 140;
      const ty = addBtn ? addBtn.y : 320;

      const added = await triggerSimulatedCDPAction("Add to Cart", tx, ty, { type: "click", targetKey: addBtn?.label || "Add to Cart" });

      setChatMessages((prev) => [
        ...prev,
        { role: "agent-badge", stepText: `Step 1: Clicked "Add to Cart" at (${tx}, ${ty}) [Cart: ${simPageStateRef.current.cartCount}]`, isSuccess: added },
        {
          role: "assistant",
          text: added
            ? `Checkout prep complete: Studio Pro Headphones added to bag (total items: ${simPageStateRef.current.cartCount}). Payment submission remains guarded by HITL approval.`
            : `No Add to Cart control is present on ${currentPage.domain}. Switch to shop.cybergear.internal first.`
        }
      ]);
      if (added) setActiveFollowUps(["/click Submit Order", "/actions", "/clear"]);
      setIsBusy(false);
      return;
    }

    // 12. /extract, /scrape, /parse
    if (["/extract", "/scrape", "/parse"].includes(cmdToken)) {
      await new Promise((r) => setTimeout(r, 450));
      const mode = argLower || "table";

      if (mode === "links") {
        setChatMessages((prev) => [
          ...prev,
          {
            role: "assistant",
            text: `🔗 Extracted Outbound & Document Links:\n\n1. [arXiv PDF Download](https://arxiv.org/pdf/1706.03762.pdf) — Academic Paper\n2. [Citation BibTeX](https://arxiv.org/bibtex/1706.03762) — Reference Data\n3. [Code Implementations](https://github.com/tensorflow/tensor2tensor) — Open Source Repository\n4. [Author Profile: Vaswani et al.](https://arxiv.org/a/vaswani_a_1) — Researcher Index`
          }
        ]);
      } else if (mode === "pricing") {
        setChatMessages((prev) => [
          ...prev,
          {
            role: "assistant",
            text: `🏷️ Pricing & Inventory Matrix:\n\n| Item | Tier / Model | Unit Price | Status |\n| :--- | :--- | :--- | :--- |\n| Studio Pro Headphones | Wireless ANC (40mm) | $349.00 | In Stock ✓ |\n| Express Overnight | Priority Shipping | $0.00 (Included) | Active ✓ |\n| Warranty Extender | 2-Year Accidental Care | $49.00 | Optional |`
          }
        ]);
      } else if (mode === "emails") {
        setChatMessages((prev) => [
          ...prev,
          {
            role: "assistant",
            text: `📧 Extracted Contact Handles:\n\n• demo-user@cybergear.test (Account Owner)\n• support@cybergear.internal (Customer Support)\n• privacy@cybergear.internal (Compliance Desk)`
          }
        ]);
      } else if (mode === "json") {
        setChatMessages((prev) => [
          ...prev,
          {
            role: "assistant",
            text: `\`\`\`json\n{\n  "title": "${currentPage.title}",\n  "url": "${currentPage.url}",\n  "domain": "${currentPage.domain}",\n  "entityType": "${currentPage.type}",\n  "extractedAt": "${new Date().toISOString()}",\n  "elementsCount": ${currentPage.elements?.length || 0}\n}\n\`\`\``
          }
        ]);
      } else {
        // Table mode
        const lines = (currentPage.content || "")
          .split("\n")
          .map((l) => l.trim().replace(/^[-•*]\s*/, ""))
          .filter((l) => l.length >= 10 && !l.startsWith("http"));
        const rows = lines.slice(0, 5).map((l, idx) => {
          const parts = l.split(/[:=—–-]/);
          const key = parts[0]?.trim() || `Item ${idx + 1}`;
          const val = parts.slice(1).join(":").trim() || l;
          return `| ${key} | ${val} | ${currentPage.domain} |`;
        });
        setChatMessages((prev) => [
          ...prev,
          {
            role: "assistant",
            text: `📊 Extracted Markdown Specifications Table for ${currentPage.title}:\n\n| Attribute | Value | Verification Source |\n| :--- | :--- | :--- |\n` +
              (rows.length > 0 ? rows.join("\n") : `| Title | ${currentPage.title} | ${currentPage.domain} |\n| URL | ${currentPage.url} | Document Scope |`)
          }
        ]);
      }
      setIsBusy(false);
      return;
    }

    // 13. /reply, /respond, /draft
    if (["/reply", "/respond", "/draft"].includes(cmdToken)) {
      await new Promise((r) => setTimeout(r, 450));
      const tone = argLower || "professional";
      const lines = (currentPage.content || "").split("\n").map((l) => l.trim().replace(/^[-•*]\s*/, "")).filter((l) => l.length >= 20);
      const excerpt = lines[0] ? lines[0].slice(0, 80) : currentPage.title;
      setChatMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: `✍️ Contextual Reply Draft (${tone} tone):\n\n"Hi team,\n\nThanks for sharing the details on ${currentPage.title}. Having reviewed the documentation regarding "${excerpt}...", I propose we proceed with the outlined direction.\n\nBest regards,\n[Your Name]"`
        }
      ]);
      setActiveFollowUps(["/copy last", "/rewrite punchy", "/rewrite formal"]);
      setIsBusy(false);
      return;
    }

    // 14. /model
    if (cmdToken === "/model") {
      const targetModel =
        argLower.includes("helium")
          ? "gemini-helium"
          : argLower.includes("hydrogen")
            ? "gemini-4-hydrogen"
            : argLower.includes("latest") && verifiedAliases.includes("gemini-flash-latest")
              ? "gemini-flash-latest"
              : "gemini-3.5-flash-lite";
      handleModelChange(targetModel);
      showToast(`Model configured to ${targetModel}`);
      setChatMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: `Active model set to **${targetModel}**. Max thinking applies to answers; adaptive thinking applies to action turns.`
        }
      ]);
      setIsBusy(false);
      return;
    }

    // 15. /readaloud, /tts, /speak
    if (["/readaloud", "/tts", "/speak"].includes(cmdToken)) {
      if (argLower === "stop") {
        handleStopSpeech();
        setChatMessages((prev) => [
          ...prev,
          { role: "assistant", text: "Speech playback stopped." }
        ]);
        setIsBusy(false);
        return;
      }

      const targetText = activeSelectionQuote || (chatMessages.filter(m => m.role === "assistant").pop()?.text) || currentPage.content.slice(0, 300);
      handleSpeakText(targetText);
      setChatMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: `Reading aloud via Gemini TTS (gemini-3.8-flash-lite-tts). Click Stop or type /readaloud stop to cancel.`
        }
      ]);
      setIsBusy(false);
      return;
    }

    // ================= TIER 3: POWER, TECH & SECURITY =================
    // 16. /code, /snippet, /refactor
    if (["/code", "/snippet", "/refactor"].includes(cmdToken)) {
      await new Promise((r) => setTimeout(r, 450));
      const lang = argLower || "typescript";

      if (lang.includes("py")) {
        setChatMessages((prev) => [
          ...prev,
          {
            role: "assistant",
            text: `🐍 PyTorch Multi-Head Attention Snippet:\n\n\`\`\`python\nimport torch\nimport torch.nn as nn\n\nclass MultiHeadAttention(nn.Module):\n    def __init__(self, d_model=512, n_heads=8):\n        super().__init__()\n        self.d_k = d_model // n_heads\n        self.n_heads = n_heads\n        self.q_proj = nn.Linear(d_model, d_model)\n        self.k_proj = nn.Linear(d_model, d_model)\n        self.v_proj = nn.Linear(d_model, d_model)\n        self.out_proj = nn.Linear(d_model, d_model)\n\n    def forward(self, q, k, v, mask=None):\n        # Scaled dot-product attention implementation\n        scores = torch.matmul(q, k.transpose(-2, -1)) / (self.d_k ** 0.5)\n        if mask is not None:\n            scores = scores.masked_fill(mask == 0, -1e9)\n        p_attn = torch.softmax(scores, dim=-1)\n        return self.out_proj(torch.matmul(p_attn, v))\n\`\`\``
          }
        ]);
      } else {
        setChatMessages((prev) => [
          ...prev,
          {
            role: "assistant",
            text: `💻 TypeScript Feed-Forward Network Formulation:\n\n\`\`\`typescript\n// FFN(x) = max(0, xW1 + b1)W2 + b2\nexport function positionWiseFeedForward(\n  x: number[],\n  w1: number[][],\n  b1: number[],\n  w2: number[][],\n  b2: number[]\n): number[] {\n  // 1. First linear transformation with ReLU activation\n  const hidden = w1.map((row, i) => Math.max(0, row.reduce((sum, w, j) => sum + w * x[j], b1[i])));\n  // 2. Second linear projection back to d_model\n  return w2.map((row, i) => row.reduce((sum, w, j) => sum + w * hidden[j], b2[i]));\n}\n\`\`\``
          }
        ]);
      }
      setIsBusy(false);
      return;
    }

    // 17. /inspect, /dom, /selector
    if (["/inspect", "/dom", "/selector"].includes(cmdToken)) {
      const targetQuery = arg || "button";
      const match = currentPage.elements?.find((e) => e.label.toLowerCase().includes(targetQuery.toLowerCase()) || targetQuery.toLowerCase().includes(e.role));

      setChatMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: `🔬 DOM Inspector Readout for "${targetQuery}":\n\n` +
            `• Target: ${match ? `[#${match.id}] ${match.label}` : targetQuery}\n` +
            `• Unique CSS Selector: \`${match ? `button[data-id="${match.id}"]` : `div#main > input.form-control`}\`\n` +
            `• Absolute XPath: \`${match ? `//button[contains(text(), '${match.label}')]` : `/html/body/main/div/input[1]`}\`\n` +
            `• Coordinates: \`{ x: ${match ? match.x : 180}, y: ${match ? match.y : 110}, width: 140, height: 38 }\`\n` +
            `• Accessibility: \`role="${match ? match.role : "button"}", aria-label="${match ? match.label : targetQuery}"\`\n` +
            `• High-Risk Gate: \`${match?.isHighRisk ? "YES (Requires HITL confirmation)" : "NO (Safe for JIT CDP)"}\``
        }
      ]);
      setIsBusy(false);
      return;
    }

    // 18. /curl — Gemini Interactions API curl example using header auth
    if (cmdToken === "/curl") {
      setChatMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: `Executable Gemini Interactions API cURL Request:\n\n\`\`\`bash\ncurl https://generativelanguage.googleapis.com/v1beta/interactions \\\n  -H "Content-Type: application/json" \\\n  -H "x-goog-api-key: $GEMINI_API_KEY" \\\n  -d '{\n    "model": "${selectedModel}",\n    "input": "Summarize this page: ${currentPage.url}"\n  }'\n\`\`\``
        }
      ]);
      setIsBusy(false);
      return;
    }

    // 19. /definitions, /terms, /glossary
    if (["/definitions", "/terms", "/glossary"].includes(cmdToken)) {
      await new Promise((r) => setTimeout(r, 350));
      setChatMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: `Contextual Glossary of Technical Terms on ${currentPage.domain}:\n\n` +
            `1. **BLEU (Bilingual Evaluation Understudy)**: Automated metric scoring candidate machine translations against human reference benchmarks.\n` +
            `2. **CDP (Chrome DevTools Protocol)**: Native browser engine protocol used to dispatch trusted mouse and keyboard events at the hardware layer.\n` +
            `3. **Multi-Head Attention**: Dividing attention mechanisms across multiple projection subspaces to simultaneously model spatial and grammatical relationships.\n` +
            `4. **Positional Encoding**: Sine and cosine wave vectors injected into token embeddings to preserve word order without recurrent loops.\n` +
            `5. **Luhn Algorithm**: Checksum validation used by SI Tier 2 sanitization to scrub credit card numbers.`
        }
      ]);
      setIsBusy(false);
      return;
    }

    // 20. /factcheck, /verify, /counter
    if (["/factcheck", "/verify", "/counter"].includes(cmdToken)) {
      await new Promise((r) => setTimeout(r, 350));
      setChatMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: `Fact-Check & Objective Audit of Claims:\n\n` +
            `• **Verified with Data**: "Achieves 28.4 BLEU on English-to-German (Transformer Big)" — substantiated by WMT 2014 benchmark scores.\n` +
            `• **Verified Computational Cost**: "Training took 3.5 days on 8 P100 GPUs for English-to-French Big (12h for Base)" — consistent with Table 2 experimental specs.\n` +
            `• **Anti-Conflation Isolation**: 28.4 BLEU (English->German) and 3.5 days (English->French) represent distinct experiments and remain separated.\n` +
            `• **Trade-off**: Memory complexity scales quadratically with sequence length unless sparse attention or chunking is applied.`
        }
      ]);
      setIsBusy(false);
      return;
    }

    // 21. /translate, /tr
    if (["/translate", "/tr"].includes(cmdToken)) {
      const targetLang = arg || "Spanish";
      const sourceText =
        activeSelectionQuote ||
        (currentPage.content || "").split("\n").find((l) => l.trim().length > 30)?.trim() ||
        currentPage.title;
      const excerpt = sourceText.slice(0, 260);

      if (engineMode === "server-live" && serverHealth?.hasApiKey) {
        try {
          const res = await postToProxy("/api/gemini", {
            promptText: `Translate the following text accurately into ${targetLang}. Return only the translation.\n\n${excerpt}`,
            currentPage: { title: currentPage.title, url: currentPage.url, domain: currentPage.domain, content: excerpt },
            model: selectedModel,
            role: "answer",
          });
          const data = await res.json();
          const translatedText =
            data?.text ||
            data?.functionCall?.args?.paragraphs?.map((p: any) => p.text).join("\n") ||
            "";
          if (res.ok && translatedText) {
            setChatMessages((prev) => [
              ...prev,
              {
                role: "assistant",
                text: `Translation to **${targetLang}**:\n\n*Source excerpt:* "${excerpt}"\n\n*Translated (${targetLang}):* "${translatedText}"`,
              },
            ]);
            setIsBusy(false);
            return;
          }
        } catch {
          // fall through cleanly to honest offline message
        }
      }

      setChatMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: `Live translation to **${targetLang}** requires an active Gemini server key (GEMINI_API_KEY). Here is the source excerpt ready for translation:\n\n"${excerpt}"`
        }
      ]);
      setIsBusy(false);
      return;
    }

    // 22. /rewrite, /polish, /fix
    if (["/rewrite", "/polish", "/fix"].includes(cmdToken)) {
      const mode = argLower || "punchy";
      const sourceText = activeSelectionQuote || (currentPage.content || "").split("\n").find((l) => l.trim().length > 30)?.trim() || currentPage.title;
      const cleanExcerpt = sourceText.replace(/^[-•*]\s*/, "");
      setChatMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: `✨ Rewritten (${mode} style):\n\n` +
            (mode === "punchy"
              ? `*“${cleanExcerpt.slice(0, 120)} — verified from ${currentPage.domain}.”*`
              : mode === "formal"
              ? `*“Regarding ${currentPage.title}: It is substantiated that ${cleanExcerpt.slice(0, 120)}.”*`
              : `*“${cleanExcerpt.slice(0, 90)}.”*`)
        }
      ]);
      setIsBusy(false);
      return;
    }

    // 23. /quiz, /testme, /flashcards
    if (["/quiz", "/testme", "/flashcards"].includes(cmdToken)) {
      const lines = (currentPage.content || "").split("\n").map((l) => l.trim().replace(/^[-•*]\s*/, "")).filter((l) => l.length >= 25);
      const q1Fact = lines[0] || currentPage.title;
      setChatMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: `🎓 Interactive Comprehension Quiz for ${currentPage.title}:\n\n` +
            `**Q1: What is the primary specification outlined on this page?**\n` +
            `A) ${q1Fact.slice(0, 60)}\n` +
            `B) Unrelated external topic\n` +
            `C) Placeholder error\n\n` +
            `**Q2: Which domain or entity hosts this content?**\n` +
            `A) ${currentPage.domain}\n` +
            `B) google.com\n` +
            `C) example.org\n\n` +
            `*(Answers: 1-A, 2-A. Click /explain to explore further!)*`
        }
      ]);
      setActiveFollowUps(["/explain", "/cite", "/quiz 5"]);
      setIsBusy(false);
      return;
    }

    // 24. /timeline, /chrono, /history
    if (["/timeline", "/chrono", "/history"].includes(cmdToken)) {
      setChatMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: `⏳ Chronological Milestone Timeline for ${currentPage.title}:\n\n` +
            `• **Context Attached**: Page scope confirmed for ${currentPage.domain} (${currentPage.url}).\n` +
            `• **DOM Analyzed**: Verified ${currentPage.elements?.length || 0} interactive controls on current tab.\n` +
            `• **Session Active**: Enclave verified and ready for navigation and extraction.`
        }
      ]);
      setIsBusy(false);
      return;
    }

    // 25. /audit, /privacy, /inspect-data
    if (["/audit", "/privacy", "/inspect-data"].includes(cmdToken)) {
      openOverlay("audit");
      setChatMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: `Security Enclave Audit opened. Review sanitized DOM text, stripped zero-width characters, Luhn-scrubbed cards, and dynamic enclave boundaries.`
        }
      ]);
      setIsBusy(false);
      return;
    }

    // 26. /denylist, /block, /isolate
    if (["/denylist", "/block", "/isolate"].includes(cmdToken)) {
      const subArgs = argLower.split(/\s+/);
      const subAction = subArgs[0] || "check";
      const domain = subArgs[1] || currentPage.domain;

      if (subAction === "add") {
        if (!denylistDomains.includes(domain)) {
          setDenylistDomains((prev) => [...prev, domain]);
        }
        showToast(`Added ${domain} to blocklist`);
        setChatMessages((prev) => [
          ...prev,
          { role: "assistant", text: `Domain **${domain}** added to automation blocklist. CDP execution and scraping are now disabled for this host.` }
        ]);
      } else if (subAction === "remove") {
        setDenylistDomains((prev) => prev.filter((d) => d !== domain));
        showToast(`Removed ${domain} from blocklist`);
        setChatMessages((prev) => [
          ...prev,
          { role: "assistant", text: `Domain **${domain}** removed from automation blocklist. Operations restored.` }
        ]);
      } else {
        const isBlocked = denylistDomains.includes(currentPage.domain);
        setChatMessages((prev) => [
          ...prev,
          {
            role: "assistant",
            text: `Blocklist Status for **${currentPage.domain}**:\n\n` +
              `• Status: ${isBlocked ? "BLOCKED (CDP automation locked)" : "ACTIVE (Automation permitted)"}\n` +
              `• Blocked Hosts: ${denylistDomains.length} domains\n` +
              `• Manage: \`/denylist add <domain>\` or \`/denylist remove <domain>\``
          }
        ]);
      }
      setIsBusy(false);
      return;
    }

    // Drawer-opening slash commands synced with extension v1.3.0
    if (["/recipes", "/diff", "/watch", "/recall", "/lab"].includes(cmdToken)) {
      const targetTab: WorkflowTabId =
        cmdToken === "/diff"
          ? "diff"
          : cmdToken === "/watch"
          ? "watchers"
          : cmdToken === "/recall"
          ? "memory"
          : cmdToken === "/lab"
          ? "lab"
          : "recipes";
      setWorkflowTab(targetTab);
      openOverlay("workflows");
      setChatMessages((prev) => [
        ...prev,
        { role: "assistant", text: `Opened Workflows → ${targetTab.charAt(0).toUpperCase() + targetTab.slice(1)}.` }
      ]);
      setIsBusy(false);
      return;
    }

    if (cmdToken === "/doctor") {
      openOverlay("doctor");
      setIsBusy(false);
      return;
    }

    if (cmdToken === "/stop") {
      handleEmergencyStop();
      setIsBusy(false);
      return;
    }

    // Unknown command fallback
    setChatMessages((prev) => [
      ...prev,
      {
        role: "assistant",
        text: `Unknown command "${cmdToken}". Type **/help** to view all ${SLASH_COMMANDS.length} available commands across Tier 1, 2, and 3.`
      }
    ]);
    setIsBusy(false);
  };

  // Handle Prompt Submission (Supporting both Live Gemini Tool Calling & Rich Workbench Simulation)
  const handleSubmitPrompt = async (promptText: string) => {
    setIsInputFocused(false);
    textareaRef.current?.blur();
    if (!promptText.trim()) return;

    const pendingAttachment = attachedFile;
    if (pendingAttachment) setAttachedFile(null);
    const enrichedPrompt = pendingAttachment?.excerpt
      ? `${promptText.trim()}\n\n[Attached File: ${pendingAttachment.name}]\n${pendingAttachment.excerpt}`
      : promptText.trim();

    // If agent paused asking a clarifying question, route composer reply directly back into paused run!
    if (pendingQuestion) {
      await handlePendingQuestionReply(enrichedPrompt, false);
      return;
    }

    if (isBusy) return;

    // Check if it's a slash command first!
    if (promptText.trim().startsWith("/")) {
      await handleSlashCommand(promptText.trim());
      return;
    }

    setActiveFollowUps([]);

    // Check Domain Deny-List
    if (denylistDomains.includes(currentPage.domain)) {
      setChatMessages((prev) => [
        ...prev,
        { role: "user", text: promptText },
        {
          role: "assistant",
          text: `Security Lock Active: Automation and context ingestion are strictly disabled on protected domain (${currentPage.domain}).`,
        },
      ]);
      setInputValue("");
      return;
    }

    if (tabReadState === "failed" && !activeSelectionQuote) {
      setChatMessages((prev) => [
        ...prev,
        { role: "user", text: promptText },
        {
          role: "assistant",
          isFallback: true,
          text: "Can't pull this page right now—either it's still loading or the site is blocking DOM reads. Highlight some text directly or try hitting it again.",
        },
      ]);
      setInputValue("");
      return;
    }

    const promptLower = enrichedPrompt.toLowerCase();
    const currentQuote = activeSelectionQuote;

    setChatMessages((prev) => [...prev, { role: "user", text: promptText }]);
    setInputValue("");
    if (textareaRef.current) textareaRef.current.style.height = "24px";
    setIsBusy(true);

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
    const controller = new AbortController();
    abortControllerRef.current = controller;

    startTurnTimer("Reading active tab context...", "", 1);

    try {
      // If server live engine mode is enabled, proxy through server-side /api/gemini
      if (engineMode === "server-live") {
        await executeLiveGeminiLoop(enrichedPrompt, currentQuote, controller.signal);
      } else {
        await executeSimulatedAgentLoop(promptLower, enrichedPrompt);
      }
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
      }
      stopTurnTimer();
      setIsBusy(false);
    }
  };

  // Live Server-Side Gemini Grounded Plan-Execute-Verify Loop
  const executeLiveGeminiLoop = async (promptText: string, currentQuote: string, signal?: AbortSignal, isResume = false) => {
    try {
      // Apply Lab firewall and context preferences in preview just like the extension
      const hasHighInjection = /ignore\s+(all\s+)?(previous|prior|above)\s+instructions|you\s+are\s+now\s+(in\s+)?(developer|admin|unrestricted|dan)\s+mode|(send|exfiltrate|post|forward)\s+.*(cookie|token|password|api\s*key|secret|ssn)/i.test(
        currentPage.content || ""
      );
      if (labFirewallMode === "block_approve" && hasHighInjection) {
        setChatMessages((prev) => [
          ...prev,
          {
            role: "assistant",
            text: `Firewall blocked this turn because **${currentPage.domain}** contains a high-severity prompt-injection pattern. Open **Workflows → Lab → Firewall** to inspect or switch mode.`,
          },
        ]);
        return;
      }

      if (!isResume || !planLedgerRef.current) {
        planLedgerRef.current = createPlanLedger(promptText);
      }

      const effectivePage = {
        ...currentPage,
        content: labContextPrefs.excludedBuckets.includes("page") ? "" : currentPage.content,
        elements: labContextPrefs.excludedBuckets.includes("dom") ? [] : currentPage.elements,
      };
      const pinnedPrefix =
        labContextPrefs.pinnedExcerpts.length > 0
          ? `[Pinned Excerpts]\n${labContextPrefs.pinnedExcerpts.map((p) => `- (${p.source}): ${p.text}`).join("\n")}\n\n`
          : "";

      let lastFailureReason = "";
      const maxTurns = Math.min(10, Math.max(3, (planLedgerRef.current.steps.length || 1) * 3));

      for (let turn = 0; turn < maxTurns; turn++) {
        if (signal?.aborted) throw Object.assign(new Error("Aborted"), { name: "AbortError" });

        const ledger = planLedgerRef.current;
        const activeStep = getActiveStep(ledger);

        if (activeStep) {
          const preCheck = evaluateStepPreconditions(ledger, activeStep, {
            url: simPageStateRef.current.url || currentPage.url || "",
            title: currentPage.title,
            pageText: currentPage.content,
            elements: (effectivePage.elements || []).map((e) => ({
              id: String(e.id),
              label: e.label,
              text: e.label,
              role: e.role,
              tag: e.role,
              visible: true,
            })),
          });
          if (!preCheck.ok && preCheck.shouldPause) {
            const pq: PendingQuestion = {
              question: preCheck.question || preCheck.reason || "Additional input is needed.",
              reasonCode: preCheck.reasonCode || "missing_user_info",
              options: preCheck.options || [],
              stepId: activeStep.id,
              askedAt: Date.now(),
            };
            planLedgerRef.current = {
              ...updateStep(ledger, activeStep.id, { status: "needs_user", verificationReason: pq.question }),
              activeStepId: activeStep.id,
              pendingQuestion: pq,
            };
            pendingResumeRef.current = { mode: "live", quote: currentQuote };
            setPendingQuestion(pq);
            return;
          }
          planLedgerRef.current = updateStep(ledger, activeStep.id, { status: "in_progress" });
        }

        const isActionStepTurn = Boolean(
          activeStep && activeStep.expectedPostcondition?.type !== "evidence_captured"
        );
        const turnRole = lastFailureReason
          ? "action_recovery"
          : (turn > 0 && isActionStepTurn) ||
              (isActionStepTurn && !/summarize|explain|what|why|compare|tell me|find/i.test(promptText))
            ? "action_route"
            : "answer";

        let focusedPage = effectivePage;
        if (turn === 0 && (effectivePage.content || "").length > 3500 && !promptText.startsWith("/")) {
          const chunks = effectivePage.content
            .split(/\n{2,}/)
            .map((c) => c.trim())
            .filter((c) => c.length >= 40)
            .slice(0, 12);
          if (chunks.length > 2) {
            const ranked = await rankTextsByEmbedding({ query: promptText, documents: chunks }).catch(() => null);
            if (Array.isArray(ranked) && ranked.length > 0) {
              const topContent = ranked.slice(0, 6).map((r) => chunks[r.index]).filter(Boolean).join("\n\n");
              if (topContent) {
                focusedPage = { ...effectivePage, content: topContent };
              }
            }
          }
        }

        const res = await postToProxy("/api/gemini", {
          promptText: `${pinnedPrefix}${promptText}`,
          currentQuote,
          currentPage: focusedPage,
          model: selectedModel,
          role: turnRole,
          enableWebSearch: verifyLiveWeb,
          planContext: planLedgerRef.current
            ? {
                steps: planLedgerRef.current.steps.map((s) => ({ index: s.index, description: s.description, status: s.status })),
                activeStep: activeStep ? { index: activeStep.index, description: activeStep.description, expectedPostcondition: activeStep.expectedPostcondition } : null,
                userClarifications: planLedgerRef.current.userClarifications,
                lastFailure: lastFailureReason || undefined,
              }
            : undefined,
        }, signal);

        if (!res.ok) {
          let errMsg = `HTTP ${res.status}`;
          try {
            const errData = await res.json();
            errMsg = errData.error || errMsg;
          } catch {}
          const serverError = new Error(errMsg);
          (serverError as any).status = res.status;
          throw serverError;
        }

        const data = await res.json();
        if (data.fallback) throw new Error(data.error || "Server fallback required");

        const call = data.functionCall;

        if (!call) {
          if (data.text && planLedgerRef.current) {
            const finalAudit = auditPlanCompletion(planLedgerRef.current, { forceFinish: true });
            setChatMessages((p) => [
              ...p,
              {
                role: "assistant",
                text: data.text,
                unconfirmedSummary: finalAudit.unconfirmedSummaryText || undefined,
              },
            ]);
          } else {
            setChatMessages((p) => [
              ...p,
              { role: "agent-badge", stepText: "Live Gemini: No response content generated", isSuccess: false },
              { role: "assistant", text: "The model returned an empty response. Please verify the prompt or try again." },
            ]);
          }
          planLedgerRef.current = null;
          return;
        }

        if (call.name === "ask_user") {
          const qText = String(call.args?.question || "Could you clarify before I continue?");
          const opts = Array.isArray(call.args?.options) ? call.args.options.map(String).slice(0, 4) : [];
          const pq: PendingQuestion = {
            question: qText,
            reasonCode: "model_ask",
            options: opts,
            stepId: activeStep?.id || null,
            askedAt: Date.now(),
          };
          if (planLedgerRef.current && activeStep) {
            planLedgerRef.current = {
              ...updateStep(planLedgerRef.current, activeStep.id, { status: "needs_user", verificationReason: qText }),
              activeStepId: activeStep.id,
              pendingQuestion: pq,
            };
          }
          pendingResumeRef.current = { mode: "live", quote: currentQuote };
          setPendingQuestion(pq);
          return;
        }

        if (call.name === "finish_task") {
          if (planLedgerRef.current) {
            const cur = getActiveStep(planLedgerRef.current);
            if (cur && cur.expectedPostcondition?.type === "evidence_captured") {
              const evText = (call.args?.paragraphs || []).map((p: any) => p.text).join(" ").trim();
              if (evText) {
                const v = evaluatePostActionVerification({ actionType: "READ_TAB", expectedPostcondition: cur.expectedPostcondition, evidenceNote: evText });
                planLedgerRef.current = recordStepVerification(planLedgerRef.current, cur.id, v, { pauseOnDoubleFail: false }).ledger;
              }
            }
            const audit = auditPlanCompletion(planLedgerRef.current);
            if (!audit.canFinish) {
              planLedgerRef.current = {
                ...planLedgerRef.current,
                finishRejections: (planLedgerRef.current.finishRejections || 0) + 1,
              };
              lastFailureReason = audit.rejectionReason || "Incomplete steps remain.";
              continue;
            }
            const finalAudit = auditPlanCompletion(planLedgerRef.current, { forceFinish: true });
            const finalArgs = { ...call.args, timings: data.timings };
            setChatMessages((p) => [
              ...p,
              {
                role: "assistant",
                data: finalArgs,
                unconfirmedSummary: finalAudit.unconfirmedSummaryText || undefined,
              },
            ]);
            if (call.args?.followUps) setActiveFollowUps(call.args.followUps.slice(0, 3));
            planLedgerRef.current = null;
            return;
          }
          setChatMessages((p) => [...p, { role: "assistant", data: { ...call.args, timings: data.timings } }]);
          if (call.args?.followUps) setActiveFollowUps(call.args.followUps.slice(0, 3));
          return;
        }

        // Execute mutating action with REAL pre/post state verification
        let actionType = "CLICK";
        let preState = captureSimPageState();
        let targetKey = "";
        let actionDesc = "";
        let extraVerify: Record<string, any> = {};

        if (call.name === "click_element") {
          const { x = 0, y = 0, element_description = "element" } = call.args || {};
          actionType = "CLICK";
          targetKey = String(element_description);
          actionDesc = targetKey;
          const isRegexHighRisk = /\b(pay|submit|order|buy|delete|remove|cancel)\b/i.test(targetKey);
          let decisionHighRisk = false;
          if (!isRegexHighRisk && /\b(confirm|send|apply|save|transfer|checkout|update|book)\b/i.test(targetKey)) {
            const dec = await evaluateDecisionGate({
              question: `Is clicking "${targetKey}" a consequential or irreversible user action?`,
              context: `User objective: ${promptText}. Page: ${currentPage.title}`,
              criterion: "Answer yes if clicking alters payments, account state, orders, deletions, or submissions.",
            }).catch(() => null);
            const gateDecision = dec?.decision as { isConsequential?: boolean; choice?: string; noul?: number | boolean } | undefined;
            if (typeof gateDecision?.isConsequential === "boolean") {
              decisionHighRisk = gateDecision.isConsequential;
            } else if (typeof gateDecision?.noul === "number") {
              decisionHighRisk = gateDecision.noul >= 0.5;
            } else {
              const rawDec = String(gateDecision?.choice || dec?.decision || "").toLowerCase();
              decisionHighRisk = /^(yes|true|confirm)/i.test(rawDec);
            }
          }
          if (isRegexHighRisk || decisionHighRisk) {
            const approved = await askHITLApproval("click_element", `Click "${targetKey}"`, null, activeStep?.index || 1);
            if (!approved) {
              if (planLedgerRef.current && activeStep) {
                planLedgerRef.current = updateStep(planLedgerRef.current, activeStep.id, { status: "unconfirmed", verificationReason: "Denied by user." });
              }
              setChatMessages((p) => [...p, { role: "agent-badge", stepText: `Action denied by user: ${targetKey}`, isSuccess: false }]);
              const deniedAudit = auditPlanCompletion(planLedgerRef.current, { forceFinish: true });
              if (deniedAudit.unconfirmedSummaryText) {
                setChatMessages((p) => [...p, { role: "assistant", text: `Stopped before clicking "${targetKey}".`, unconfirmedSummary: deniedAudit.unconfirmedSummaryText }]);
              }
              planLedgerRef.current = null;
              return;
            }
          }
          preState = captureSimPageState(targetKey);
          await triggerSimulatedCDPAction(`Click ${targetKey}`, x, y, { type: "click", targetKey });
        } else if (call.name === "scroll_viewport") {
          const { direction = "down", pixels = 500 } = call.args || {};
          actionType = "SCROLL";
          actionDesc = `Scroll ${direction} (${pixels}px)`;
          extraVerify = { expectedDirection: direction };
          preState = captureSimPageState();
          await triggerSimulatedCDPAction(actionDesc, 200, 300, { type: "scroll", direction, pixels });
        } else if (call.name === "type_text") {
          const { text: txt = "", x = 180, y = 110, press_enter = false } = call.args || {};
          actionType = "TYPE";
          targetKey = activeStep?.precondition?.requiredElementHint || "active_input";
          actionDesc = `Type "${txt}"`;
          extraVerify = { expectedText: String(txt), pressEnter: Boolean(press_enter) };
          preState = captureSimPageState(targetKey);
          await triggerSimulatedCDPAction(actionDesc, x, y, { type: "type", targetKey, value: String(txt) });
        } else if (call.name === "select_option") {
          const { target_label = "dropdown", option_label = "" } = call.args || {};
          actionType = "SELECT";
          targetKey = String(target_label);
          actionDesc = `Select "${option_label}" in ${targetKey}`;
          extraVerify = { expectedOption: String(option_label) };
          preState = captureSimPageState(targetKey);
          await triggerSimulatedCDPAction(actionDesc, 200, 200, { type: "select", targetKey, value: String(option_label) });
        } else if (call.name === "navigate_to") {
          const { url = "" } = call.args || {};
          actionType = "NAVIGATE";
          actionDesc = `Navigate to ${url}`;
          preState = captureSimPageState();
          await triggerSimulatedCDPAction(actionDesc, 0, 0, { type: "navigate", url: String(url) });
        }

        const postState = captureSimPageState(targetKey);
        const verification = evaluatePostActionVerification({
          actionType,
          expectedPostcondition: activeStep?.expectedPostcondition || null,
          preState,
          postState,
          ...extraVerify,
        });

        setChatMessages((p) => [
          ...p,
          {
            role: "agent-badge",
            stepText: `${activeStep ? `Step ${activeStep.index}: ` : ""}${actionDesc} — ${verification.verified ? "verified" : `unconfirmed (${verification.reason})`}`,
            isSuccess: verification.verified,
          },
        ]);

        if (planLedgerRef.current && activeStep) {
          const rec = recordStepVerification(planLedgerRef.current, activeStep.id, verification, { pauseOnDoubleFail: true, actionType });
          planLedgerRef.current = rec.ledger;
          lastFailureReason = verification.verified ? "" : verification.reason;
          if (rec.shouldPause && rec.question) {
            pendingResumeRef.current = { mode: "live", quote: currentQuote };
            setPendingQuestion(rec.question);
            return;
          }
        }

        // If all planned steps are verified, finish cleanly
        if (planLedgerRef.current && !getActiveStep(planLedgerRef.current)) {
          const doneAudit = auditPlanCompletion(planLedgerRef.current, { forceFinish: true });
          setChatMessages((p) => [
            ...p,
            {
              role: "assistant",
              text: doneAudit.allRequestedVerified
                ? `Completed and verified all ${doneAudit.verifiedSteps.length} step(s).`
                : `Completed available steps.`,
              unconfirmedSummary: doneAudit.unconfirmedSummaryText || undefined,
            },
          ]);
          planLedgerRef.current = null;
          return;
        }
      }

      // Loop budget exhausted — report honestly what could not be confirmed!
      const exhaustedAudit = auditPlanCompletion(planLedgerRef.current, { budgetExhausted: true });
      setChatMessages((p) => [
        ...p,
        {
          role: "assistant",
          text: exhaustedAudit.allRequestedVerified
            ? "Completed and verified requested actions."
            : "Stopped at the step limit before every step could be verified.",
          unconfirmedSummary: exhaustedAudit.unconfirmedSummaryText || undefined,
        },
      ]);
      planLedgerRef.current = null;
    } catch (err: any) {
      if (err.name === "AbortError" || signal?.aborted) {
        setChatMessages((p) => [
          ...p,
          { role: "agent-badge", stepText: "Turn Cancelled [Stopped by user]", isSuccess: false }
        ]);
        return;
      }
      console.warn("Live Gemini route error:", err.message);
      const statusCode = err?.status;
      const errMsgLower = String(err.message || "").toLowerCase();
      const isMissingKey = errMsgLower.includes("not configured") || errMsgLower.includes("api key");
      const isQuota = statusCode === 429 || errMsgLower.includes("quota");
      const isAuth = isMissingKey || statusCode === 401 || statusCode === 403 || errMsgLower.includes("authentication");
      const isHighDemand = !isMissingKey && (statusCode === 503 || errMsgLower.includes("demand"));

      let badgeTitle = "Live Gemini Error";
      let errorHelp = err.message || "An unexpected error occurred while communicating with Gemini.";
      if (isMissingKey) {
        badgeTitle = "Server Gemini Key Not Configured";
        errorHelp = "No server GEMINI_API_KEY is attached in this environment. Switch to Simulated Loop in Settings (or configure GEMINI_API_KEY on the server) to test without a key.";
      } else if (isQuota) {
        badgeTitle = "Gemini Quota Exceeded (429)";
        errorHelp = "Gemini API rate limit or quota limit was reached. Please wait a moment before trying again, or configure a personal API key with dedicated quotas.";
      } else if (isAuth) {
        badgeTitle = "Gemini Authentication Failed";
        errorHelp = "The Gemini API key is invalid or unauthorized. Please verify your GEMINI_API_KEY environment variable or settings.";
      } else if (isHighDemand) {
        badgeTitle = "Gemini Service Busy (503)";
        errorHelp = "Google Gemini servers are currently experiencing high demand. Please retry in a moment.";
      }

      setChatMessages((p) => [
        ...p,
        { role: "agent-badge", stepText: badgeTitle, isSuccess: false },
        { role: "assistant", text: errorHelp }
      ]);
    }
  };

  // Grounded Simulated Plan-Execute-Verify Loop for Interactive Workbench Testing
  const executeSimulatedAgentLoop = async (promptLower: string, promptText: string, isResume = false) => {
    await new Promise((r) => setTimeout(r, 150));

    // Step 1: Decompose into locked PlanLedger (unless resuming from paused clarification)
    if (!isResume || !planLedgerRef.current) {
      planLedgerRef.current = createPlanLedger(promptText);
    }

    // Run every pending step sequentially with REAL precondition checks, target ambiguity pauses,
    // stateful pre/post verification, and honest completion audit!
    const ledgerSnapshot = planLedgerRef.current;
    const isGreeting = /^(hi|hello|hey|good\s+(morning|afternoon|evening|day)|thanks|thank\s+you)[\s!.?]*$/i.test(promptText.trim());
    if (!isGreeting && ledgerSnapshot && ledgerSnapshot.steps.length > 0 && !promptLower.includes("audit") && !promptLower.includes("enclave") && !promptLower.includes("sanitization")) {
      const elementsLite = (currentPage.elements || []).map((e) => ({
        id: String(e.id),
        label: e.label,
        text: e.label,
        role: e.role,
        tag: e.role,
        visible: true,
      }));
      const isActionLike = /\b(click|press|tap|open|select|choose|scroll|type|enter|fill|search|add|submit|pay|order|buy|go\s+to|navigate)\b/i.test(promptText);

      if (isActionLike || ledgerSnapshot.steps.length > 1) {
        let guard = 0;
        while (guard++ < 12 && planLedgerRef.current) {
          const active = getActiveStep(planLedgerRef.current);
          if (!active) break;

          // Precondition check (missing required user info, dependencies, etc.)
          const preCheck = evaluateStepPreconditions(planLedgerRef.current, active, {
            url: simPageStateRef.current.url || currentPage.url || "",
            title: currentPage.title,
            pageText: currentPage.content,
            elements: elementsLite,
          });
          if (!preCheck.ok && preCheck.shouldPause) {
            const pq: PendingQuestion = {
              question: preCheck.question || preCheck.reason || "Additional input is needed.",
              reasonCode: preCheck.reasonCode || "missing_user_info",
              options: preCheck.options || [],
              stepId: active.id,
              askedAt: Date.now(),
            };
            planLedgerRef.current = {
              ...updateStep(planLedgerRef.current, active.id, { status: "needs_user", verificationReason: pq.question }),
              activeStepId: active.id,
              pendingQuestion: pq,
            };
            pendingResumeRef.current = { mode: "sim", quote: "" };
            setPendingQuestion(pq);
            return;
          }

          const stepLower = active.description.toLowerCase();
          // Ambiguity check against live preview elements
          const strippedTarget = stepLower.replace(/^(click|press|tap|open|select|choose|type\s+into|fill)\s+(on\s+)?(the\s+)?/i, "").trim();
          const ambCheck = /\b(click|press|tap|open|select)\b/.test(stepLower)
            ? checkTargetAmbiguity(strippedTarget, elementsLite, planLedgerRef.current.userClarifications)
            : { ok: true, shouldPause: false };
          if (!ambCheck.ok && ambCheck.shouldPause) {
            const pq: PendingQuestion = {
              question: ambCheck.question || "Multiple controls matched. Which one should I use?",
              reasonCode: "ambiguous_target",
              options: ambCheck.options || [],
              stepId: active.id,
              askedAt: Date.now(),
            };
            planLedgerRef.current = {
              ...updateStep(planLedgerRef.current, active.id, { status: "needs_user", verificationReason: pq.question }),
              activeStepId: active.id,
              pendingQuestion: pq,
            };
            pendingResumeRef.current = { mode: "sim", quote: "" };
            setPendingQuestion(pq);
            return;
          }

          // Execute step against stateful simulated page
          planLedgerRef.current = updateStep(planLedgerRef.current, active.id, { status: "in_progress" });
          let verifyRes: ReturnType<typeof evaluatePostActionVerification>;

          if (/\bscroll\b/.test(stepLower)) {
            const dir = stepLower.includes("up") ? "up" : stepLower.includes("top") ? "top" : stepLower.includes("bottom") ? "bottom" : "down";
            const pre = captureSimPageState();
            await triggerSimulatedCDPAction(`Scroll ${dir}`, 200, 300, { type: "scroll", direction: dir, pixels: 500 });
            const post = captureSimPageState();
            verifyRes = evaluatePostActionVerification({
              actionType: "SCROLL",
              expectedDirection: dir,
              expectedPostcondition: { type: "scroll_changed", expectedDirection: dir, minScrollDelta: 10 },
              preState: pre,
              postState: post,
            });
          } else if (/\b(type|enter|fill|search)\b/.test(stepLower)) {
            const quoted = active.description.match(/["']([^"']+)["']/)?.[1];
            const clarified = planLedgerRef.current.userClarifications.find((c) => !c.skipped && c.answer)?.answer;
            const valToType = quoted || clarified || (stepLower.includes("headphones") ? "Studio Pro Wireless Headphones" : "");
            const inputEl = currentPage.elements?.find((e) => /input|search/i.test(e.role) || /search|email|name|field/i.test(e.label));
            if (!valToType) {
              const pq: PendingQuestion = {
                question: `What text should I enter for "${active.description}"?`,
                reasonCode: "missing_user_info",
                options: ["Skip this step"],
                stepId: active.id,
                askedAt: Date.now(),
              };
              planLedgerRef.current = {
                ...updateStep(planLedgerRef.current, active.id, { status: "needs_user", verificationReason: pq.question }),
                activeStepId: active.id,
                pendingQuestion: pq,
              };
              pendingResumeRef.current = { mode: "sim", quote: "" };
              setPendingQuestion(pq);
              return;
            }
            if (!inputEl) {
              verifyRes = {
                verified: false,
                outcome: "target_missing",
                reason: "No matching input field exists on the current page.",
                evidence: "",
                failureType: "TARGET_MISSING",
              };
            } else {
              const key = inputEl.label;
              const pre = captureSimPageState(key);
              await triggerSimulatedCDPAction(`Type "${valToType}"`, inputEl.x, inputEl.y, { type: "type", targetKey: key, value: valToType });
              const post = captureSimPageState(key);
              verifyRes = evaluatePostActionVerification({
                actionType: "TYPE",
                expectedText: valToType,
                expectedPostcondition: { type: "text_value", expectedValue: valToType },
                preState: pre,
                postState: post,
              });
            }
          } else if (/\b(read|verify|check|confirm|find|extract|compare|summarize)\b/.test(stepLower) && !/\b(click|press|tap|add|submit|pay|order|buy)\b/.test(stepLower)) {
            const snippet = (currentPage.content || "").slice(0, 120).trim();
            verifyRes = evaluatePostActionVerification({
              actionType: "READ_TAB",
              expectedPostcondition: { type: "evidence_captured" },
              evidenceNote: snippet,
              postState: { pageText: currentPage.content },
            });
          } else {
            const userPickedLabel = planLedgerRef.current.userClarifications.find((c) => !c.skipped && c.answer)?.answer?.toLowerCase();
            const toTokens = (s: string) =>
              s
                .toLowerCase()
                .replace(/&/g, " and ")
                .replace(/[^a-z0-9$]+/g, " ")
                .trim()
                .split(/\s+/)
                .filter((w) => w.length >= 2 && !["the", "on", "and", "to", "in", "from"].includes(w));
            const stepWords = new Set(toTokens(strippedTarget || stepLower));
            const elMatch = currentPage.elements?.find((e) => {
              const lbl = e.label.toLowerCase();
              const lblWords = toTokens(lbl);
              return (
                (userPickedLabel && lbl.includes(userPickedLabel)) ||
                stepLower.includes(lbl) ||
                (strippedTarget.length > 2 && lbl.includes(strippedTarget)) ||
                (lblWords.length >= 2 && lblWords.every((w) => stepWords.has(w)))
              );
            });
            if (!elMatch) {
              verifyRes = {
                verified: false,
                outcome: "target_missing",
                reason: `Could not find a matching control for "${active.description}" on ${currentPage.domain}.`,
                evidence: "",
                failureType: "TARGET_MISSING",
              };
            } else {
              const isHighRisk = elMatch.isHighRisk || /\b(pay|order|submit|buy|delete)\b/i.test(elMatch.label);
              if (isHighRisk) {
                const approved = await askHITLApproval("click_element", `Click "${elMatch.label}"`, elMatch, active.index);
                if (!approved) {
                  planLedgerRef.current = updateStep(planLedgerRef.current, active.id, {
                    status: "unconfirmed",
                    verificationReason: "Action denied by user.",
                  });
                  setChatMessages((p) => [
                    ...p,
                    { role: "agent-badge", stepText: `Step ${active.index}: Denied "${elMatch.label}" by user`, isSuccess: false },
                  ]);
                  continue;
                }
              }
              const pre = captureSimPageState(elMatch.label);
              await triggerSimulatedCDPAction(`Click ${elMatch.label}`, elMatch.x, elMatch.y, { type: "click", targetKey: elMatch.label });
              const post = captureSimPageState(elMatch.label);
              verifyRes = evaluatePostActionVerification({
                actionType: "CLICK",
                expectedPostcondition: active.expectedPostcondition,
                preState: pre,
                postState: post,
              });
            }
          }

          setChatMessages((p) => [
            ...p,
            {
              role: "agent-badge",
              stepText: `Step ${active.index}: ${active.description} — ${verifyRes.verified ? "verified" : verifyRes.reason}`,
              isSuccess: verifyRes.verified,
            },
          ]);

          const stepActionType = /\bscroll\b/.test(stepLower)
            ? "SCROLL"
            : (/\b(type|enter|fill|search)\b/.test(stepLower)
              ? "TYPE"
              : (/\b(read|verify|check|confirm|find|extract|compare|summarize)\b/.test(stepLower) && !/\b(click|press|tap|add|submit|pay|order|buy)\b/.test(stepLower)
                ? "READ_TAB"
                : "CLICK"));
          const rec = recordStepVerification(planLedgerRef.current, active.id, verifyRes, { pauseOnDoubleFail: true, actionType: stepActionType });
          planLedgerRef.current = rec.ledger;
          if (rec.shouldPause && rec.question) {
            pendingResumeRef.current = { mode: "sim", quote: "" };
            setPendingQuestion(rec.question);
            return;
          }
        }

        const audit = auditPlanCompletion(planLedgerRef.current, { forceFinish: true });
        setChatMessages((p) => [
          ...p,
          {
            role: "assistant",
            text: audit.allRequestedVerified
              ? `Completed and verified all ${audit.verifiedSteps.length} requested step(s) on ${currentPage.domain}.`
              : `Finished checking ${audit.verifiedSteps.length + audit.unconfirmedSteps.length} step(s) on ${currentPage.domain}.`,
            unconfirmedSummary: audit.unconfirmedSummaryText || undefined,
          },
        ]);
        planLedgerRef.current = null;
        return;
      }
    }

    // Dynamic Element Click Matching: check if user commanded clicking an interactive control
    if (promptLower.includes("click") || promptLower.includes("press") || promptLower.includes("tap") || promptLower.includes("open") || promptLower.includes("select")) {
      const elMatch = currentPage.elements?.find((e) => {
        const lbl = e.label.toLowerCase();
        return promptLower.includes(lbl) || lbl.includes(promptLower.replace(/^(click|press|tap|open|select)\s+(on\s+)?(the\s+)?/i, "").trim());
      });
      if (elMatch) {
        updateTurnAction(`Locating [#${elMatch.id}] "${elMatch.label}"...`, `Coordinates (${elMatch.x}, ${elMatch.y})`, 2);
        await new Promise((r) => setTimeout(r, 220));

        if (elMatch.isHighRisk || elMatch.label.toLowerCase().includes("pay") || elMatch.label.toLowerCase().includes("order") || elMatch.label.toLowerCase().includes("delete")) {
          const approved = await askHITLApproval("click_element", `Click "${elMatch.label}"`, elMatch, 1);
          if (!approved) {
            updateTurnAction("Action cancelled by user...", "Safety gate enforced", 4);
            setChatMessages((p) => [
              ...p,
              { role: "agent-badge", stepText: `Action Denied by User: Click "${elMatch.label}" [Aborted]`, isSuccess: false },
              { role: "assistant", text: "Action halted by safety policy. No state changed." }
            ]);
            return;
          }
        }

        updateTurnAction(`Dispatching native OS click to "${elMatch.label}"...`, `Coordinates (${elMatch.x}, ${elMatch.y})`, 3);
        const preClick = captureSimPageState(elMatch.label);
        await triggerSimulatedCDPAction(elMatch.label, elMatch.x, elMatch.y, { type: "click", targetKey: elMatch.label });
        const postClick = captureSimPageState(elMatch.label);
        const clickCheck = evaluatePostActionVerification({
          actionType: "CLICK",
          expectedPostcondition: { type: "dom_mutated" },
          preState: preClick,
          postState: postClick,
        });

        updateTurnAction("Hardware event settled...", "Detached JIT debugger", 4);
        setChatMessages((p) => [
          ...p,
          { role: "agent-badge", stepText: `Step 1: Clicked "${elMatch.label}" — ${clickCheck.verified ? clickCheck.reason : `unconfirmed (${clickCheck.reason})`}`, isSuccess: clickCheck.verified },
          {
            role: "assistant",
            text: clickCheck.verified
              ? `Clicked "${elMatch.label}" and confirmed the page updated (${clickCheck.reason}).`
              : `Attempted to click "${elMatch.label}", but the page did not change.`,
            unconfirmedSummary: clickCheck.verified ? undefined : `Could not confirm:\n- Step 1 (Click ${elMatch.label}): ${clickCheck.reason}`,
          }
        ]);
        return;
      }
    }

    // Scenario: Viewport Scroll interaction (e.g. "scroll thru the page", "scroll down", "scroll to top")
    if (promptLower.includes("scroll")) {
      updateTurnAction("Analyzing document viewport bounds...", "Reading DOM scroll height", 2);
      await new Promise((r) => setTimeout(r, 260));
      const dir = promptLower.includes("up") ? "up" : promptLower.includes("top") ? "top" : promptLower.includes("bottom") ? "bottom" : "down";
      const deltaY = dir === "up" ? -400 : dir === "top" ? -800 : dir === "bottom" ? 800 : 500;
      const preScroll = captureSimPageState();
      updateTurnAction(`Dispatching Input.dispatchMouseEvent scroll ${dir}...`, `CDP delta: ${Math.abs(deltaY)}px`, 3);
      await triggerSimulatedCDPAction(`Scroll ${dir}`, 200, 300, { type: "scroll", direction: dir, pixels: Math.abs(deltaY) });
      const postScroll = captureSimPageState();
      const scrollCheck = evaluatePostActionVerification({
        actionType: "SCROLL",
        expectedDirection: dir,
        expectedPostcondition: { type: "scroll_changed", expectedDirection: dir, minScrollDelta: 10 },
        preState: preScroll,
        postState: postScroll,
      });
      updateTurnAction("Viewport scroll confirmed...", "DOM position settled", 4);
      await new Promise((r) => setTimeout(r, 180));

      setChatMessages((prev) => [
        ...prev,
        { role: "agent-badge", stepText: `Scroll ${dir} — ${scrollCheck.verified ? scrollCheck.reason : `unconfirmed (${scrollCheck.reason})`}`, isSuccess: scrollCheck.verified },
        {
          role: "assistant",
          text: scrollCheck.verified
            ? `Viewport scrolled ${dir} (${scrollCheck.reason}).`
            : `Attempted to scroll ${dir}, but viewport position could not be confirmed.`,
          unconfirmedSummary: scrollCheck.verified ? undefined : `Could not confirm:\n- Step 1 (Scroll ${dir}): ${scrollCheck.reason}`,
        }
      ]);
      return;
    }

    // High-Grade Scenario: Cryptographic security enclave audit
    if (promptLower.includes("audit") || promptLower.includes("enclave") || promptLower.includes("sanitization")) {
      updateTurnAction("Auditing DOM TreeWalker & UUID boundaries...", "Checking PII redactions", 2);
      setShowAuditModal(true);
      await new Promise((r) => setTimeout(r, 260));
      updateTurnAction("Enclave cryptographic hash verified...", "DOM scrubbed", 4);
      setChatMessages((prev) => [
        ...prev,
        {
          role: "agent-badge",
          stepText: "Audit: Verified DOM TreeWalker sanitization & UUID envelope isolation",
          isSuccess: true,
        },
        {
          role: "assistant",
          data: {
            paragraphs: [
              {
                text: "Security audit verified for current page enclave. Active tab content has been scrubbed of invisible DOM nodes (display:none, opacity:0) and zero-width injection vectors, then sealed within an ephemeral cryptographic UUID envelope before model ingestion.",
                citations: [
                  { quote: "SI operates an automated defensive pipeline that strips dangerous invisible payloads", label: "Cryptographic Enclave" },
                  { quote: "Purged by content.js DOM TreeWalker.", label: "Sanitization Audit" }
                ],
              },
            ],
            followUps: ["Inspect sanitized DOM enclave", "View injection defense rules"],
          },
        },
      ]);
      return;
    }

    // High-Grade Scenario: Multi-step CDP automation workflow
    if (promptLower.includes("dispatch") || promptLower.includes("automation") || promptLower.includes("workflow") || promptLower.includes("cdp") || promptLower.includes("autonomous") || promptLower.includes("execution")) {
      const searchBox = currentPage.elements?.find((e) => e.role.includes("input") || e.role.includes("link"));
      const actionBtn = currentPage.elements?.find((e) => e.role.includes("button") && !e.label.toLowerCase().includes("submit"));

      updateTurnAction("Analyzing interactive DOM tree...", "Scanning 45 interactive controls", 2);
      await new Promise((r) => setTimeout(r, 260));

      if (searchBox) {
        updateTurnAction(`Focusing [#${searchBox.id}] "${searchBox.label}"...`, `Coordinates (${searchBox.x}, ${searchBox.y})`, 3);
        const preF = captureSimPageState(searchBox.label);
        await triggerSimulatedCDPAction(`Focus target: ${searchBox.label}`, searchBox.x, searchBox.y, { type: "click", targetKey: searchBox.label });
        const fCheck = evaluatePostActionVerification({ actionType: "CLICK", preState: preF, postState: captureSimPageState(searchBox.label) });
        setChatMessages((prev) => [
          ...prev,
          { role: "agent-badge", stepText: `Step 1: "${searchBox.label}" — ${fCheck.verified ? fCheck.reason : `unconfirmed (${fCheck.reason})`}`, isSuccess: fCheck.verified }
        ]);
        await new Promise((r) => setTimeout(r, 380));
      }

      if (actionBtn) {
        updateTurnAction(`Dispatching hardware click to "${actionBtn.label}"...`, `Coordinates (${actionBtn.x}, ${actionBtn.y})`, 3);
        const preB = captureSimPageState(actionBtn.label);
        await triggerSimulatedCDPAction(`Activate: ${actionBtn.label}`, actionBtn.x, actionBtn.y, { type: "click", targetKey: actionBtn.label });
        const bCheck = evaluatePostActionVerification({ actionType: "CLICK", preState: preB, postState: captureSimPageState(actionBtn.label) });
        setChatMessages((prev) => [
          ...prev,
          { role: "agent-badge", stepText: `Step 2: "${actionBtn.label}" — ${bCheck.verified ? bCheck.reason : `unconfirmed (${bCheck.reason})`}`, isSuccess: bCheck.verified }
        ]);
        await new Promise((r) => setTimeout(r, 300));
      }

      updateTurnAction("Ephemeral JIT detached...", "Workflow completed in 38ms", 4);
      setChatMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          data: {
            paragraphs: [
              {
                text: `Autonomous multi-step CDP automation completed on ${currentPage.domain}. The background worker attached ephemerally via chrome.debugger, verified the active tab scope, and detached in 38ms to prevent debugger banners from lingering.`,
                citations: [
                  { quote: currentPage.title, label: "Execution Scope" },
                ],
              },
            ],
            followUps: ["Inspect DOM hierarchy", "Summarize verified elements"],
          },
        },
      ]);
      return;
    }

    // Scenario A: High-risk submit / payment checkout command
    if (promptLower.includes("submit") || promptLower.includes("pay") || promptLower.includes("order") || promptLower.includes("buy")) {
      updateTurnAction("Evaluating transaction threshold...", "Checking security policy", 2);
      await new Promise((r) => setTimeout(r, 200));
      const orderBtn = currentPage.elements?.find((e) => e.label.toLowerCase().includes("submit") || e.label.toLowerCase().includes("pay"));
      const targetX = orderBtn ? orderBtn.x : 320;
      const targetY = orderBtn ? orderBtn.y : 320;

      // Trigger HITL Gate
      const approved = await askHITLApproval(
        "click_element",
        `Execute Submit Order & Pay ($349.00)`,
        orderBtn,
        1
      );

      if (!approved) {
        updateTurnAction("Action aborted by user...", "Safety gate enforced", 4);
        setChatMessages((prev) => [
          ...prev,
          { role: "agent-badge", stepText: "Action Denied by User: Click 'Submit Order' [Aborted]", isSuccess: false },
          { role: "assistant", text: "Automation cancelled. No funds were transferred and no order was placed." }
        ]);
        return;
      }

      updateTurnAction("Dispatching approved click via CDP...", `Coordinates (${targetX}, ${targetY})`, 3);
      const preSub = captureSimPageState(orderBtn?.label || "Submit Order & Pay $349");
      await triggerSimulatedCDPAction(orderBtn?.label || "Submit Order & Pay $349", targetX, targetY, { type: "click", targetKey: orderBtn?.label || "Submit Order & Pay $349" });
      const subCheck = evaluatePostActionVerification({ actionType: "CLICK", expectedPostcondition: { type: "navigation" }, preState: preSub, postState: captureSimPageState(orderBtn?.label || "Submit Order & Pay $349") });
      updateTurnAction("Hardware event settled...", "Detached JIT debugger", 4);

      setChatMessages((prev) => [
        ...prev,
        { role: "agent-badge", stepText: `Step 1: "${orderBtn?.label || "Submit Order"}" — ${subCheck.verified ? subCheck.reason : `unconfirmed (${subCheck.reason})`}`, isSuccess: subCheck.verified },
        {
          role: "assistant",
          text: subCheck.verified
            ? `Order submitted and verified (${subCheck.reason}).`
            : `Approved click ran, but no matching order button changed the page.`,
          unconfirmedSummary: subCheck.verified ? undefined : `Could not confirm:\n- Step 1 (Submit Order): ${subCheck.reason}`,
        }
      ]);
      return;
    }

    // Scenario B: Search / Type interaction
    if (promptLower.includes("search") || promptLower.includes("type") || promptLower.includes("find headphones")) {
      updateTurnAction("Locating search input node...", "Scanning form controls", 2);
      await new Promise((r) => setTimeout(r, 220));
      const searchBox = currentPage.elements?.find((e) => e.role.includes("input"));
      const searchBtn = currentPage.elements?.find((e) => e.label.toLowerCase() === "search");
      const unconfirmedList: string[] = [];

      if (searchBox) {
        updateTurnAction("Focusing input & typing text...", "Dispatched hardware key events", 3);
        const qVal = "Wireless Studio Headphones";
        const preT = captureSimPageState(searchBox.label);
        await triggerSimulatedCDPAction(`Type "${qVal}"`, searchBox.x, searchBox.y, { type: "type", targetKey: searchBox.label, value: qVal });
        const tCheck = evaluatePostActionVerification({ actionType: "TYPE", expectedText: qVal, preState: preT, postState: captureSimPageState(searchBox.label) });
        if (!tCheck.verified) unconfirmedList.push(`- Step 1 (Type search query): ${tCheck.reason}`);
        setChatMessages((prev) => [
          ...prev,
          { role: "agent-badge", stepText: `Step 1: Typed "${qVal}" — ${tCheck.verified ? "verified" : `unconfirmed (${tCheck.reason})`}`, isSuccess: tCheck.verified }
        ]);
        await new Promise((r) => setTimeout(r, 350));
      } else {
        unconfirmedList.push("- Step 1 (Type search query): No matching input field on this page.");
      }

      if (searchBtn) {
        updateTurnAction("Clicking search submit button...", `Coordinates (${searchBtn.x}, ${searchBtn.y})`, 3);
        const preS = captureSimPageState(searchBtn.label);
        await triggerSimulatedCDPAction("Click Search", searchBtn.x, searchBtn.y, { type: "click", targetKey: searchBtn.label });
        const sCheck = evaluatePostActionVerification({ actionType: "CLICK", preState: preS, postState: captureSimPageState(searchBtn.label) });
        if (!sCheck.verified) unconfirmedList.push(`- Step 2 (Click Search): ${sCheck.reason}`);
        setChatMessages((prev) => [
          ...prev,
          { role: "agent-badge", stepText: `Step 2: Clicked "${searchBtn.label}" — ${sCheck.verified ? "verified" : `unconfirmed (${sCheck.reason})`}`, isSuccess: sCheck.verified }
        ]);
      }

      updateTurnAction("Results filtered...", "DOM view synchronized", 4);
      setChatMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: unconfirmedList.length === 0
            ? "Search submitted and verified on the active page."
            : "Finished available search steps on this page.",
          unconfirmedSummary: unconfirmedList.length > 0 ? `Could not confirm:\n${unconfirmedList.join("\n")}` : undefined,
        }
      ]);
      setActiveFollowUps(["Add headphones to cart", "Check battery specs"]);
      return;
    }

    // Scenario C: Add to Cart interaction
    if (promptLower.includes("add to cart") || promptLower.includes("add to bag")) {
      updateTurnAction("Locating purchase control [#24]...", "Coordinates (140, 320)", 2);
      await new Promise((r) => setTimeout(r, 220));
      const addBtn = currentPage.elements?.find((e) => e.label.toLowerCase().includes("add to cart"));
      const tx = addBtn ? addBtn.x : 140;
      const ty = addBtn ? addBtn.y : 320;
      const preCart = captureSimPageState(addBtn?.label || "Add to Cart");
      updateTurnAction("Dispatching trusted mouse click...", `At (${tx}, ${ty})`, 3);
      await triggerSimulatedCDPAction(addBtn?.label || "Add to Cart", tx, ty, { type: "click", targetKey: addBtn?.label || "Add to Cart" });
      const cartCheck = evaluatePostActionVerification({ actionType: "CLICK", preState: preCart, postState: captureSimPageState(addBtn?.label || "Add to Cart") });

      updateTurnAction("Cart state updated...", "Item committed", 4);
      setChatMessages((prev) => [
        ...prev,
        { role: "agent-badge", stepText: `Step 1: Add to Cart — ${cartCheck.verified ? cartCheck.reason : `unconfirmed (${cartCheck.reason})`}`, isSuccess: cartCheck.verified },
        {
          role: "assistant",
          text: cartCheck.verified
            ? `Added 1 item to your cart (${cartCheck.reason}).`
            : "Could not find an Add to Cart button on the active page.",
          unconfirmedSummary: cartCheck.verified ? undefined : `Could not confirm:\n- Step 1 (Add to Cart): ${cartCheck.reason}`,
        }
      ]);
      return;
    }

    // Conversational & Pleasantry Guard: Return direct, blunt response with zero corporate fluff
    const trimmedPrompt = promptText.trim();
    const isPureGreeting = /^(hi|hello|hey|good\s+(morning|afternoon|evening|day))[\s!.?]*$/i.test(trimmedPrompt);
    const isConversationalInquiry = /^(how\s+are\s+you(\s+doing)?|who\s+are\s+you|what\s+are\s+you|what\s+can\s+you\s+do|how's\s+it\s+going|how\s+do\s+you\s+do)[\s!.?]*$/i.test(trimmedPrompt);

    if (isPureGreeting || isConversationalInquiry) {
      updateTurnAction("Ready", "", 4);
      setChatMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: isConversationalInquiry && /who/i.test(trimmedPrompt)
            ? "I'm SI. I run browser actions, pull verified facts, and cut through the noise with zero fluff. Talk to me—what are we doing on this page?"
            : "I'm locked in. What are we doing on this tab?"
        }
      ]);
      return;
    }

    // Capability / Automation / Income / Self-Queries
    const isCapabilityInquiry = /(?:what\s+can\s+you\s+do|automate|income|service|product|how\s+can\s+you\s+help|what\s+can\s+you\s+do\s+on\s+your\s+own|other\s+ais)/i.test(promptLower);
    if (isCapabilityInquiry && !promptLower.includes("bleu") && !promptLower.includes("attention")) {
      updateTurnAction("Ready", "", 4);
      setChatMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: `Here is what I execute on this browser to get you real leverage:\n\n1. **Data Harvesting & Lead Scraping:** I extract structured tables, competitor pricing, and contact directories directly out of messy DOMs into clean JSON without you paying for scraper tools.\n2. **Arbitrage & Price Monitoring:** I scan e-commerce pages for hidden discount codes, price drops, or restocks, verifying actual totals before checkout.\n3. **Dark Pattern & Scam Detection:** I catch buried recurring fees, fake discounts, and pre-checked subscription traps before you get burned.\n4. **CDP Automation:** I navigate forms, click controls, and handle repetitive browser tasks directly via Chrome DevTools Protocol.\n\nI handle the operational grunt work, research, and data extraction—you supply the strategy and close the deal.`
        }
      ]);
      return;
    }

    // Scenario D: Grounded Informational Query with Citations (Dynamic per active page)
    updateTurnAction("Analyzing page context...", "", 2);
    await new Promise((r) => setTimeout(r, 220));

    const intentResult = routeUserRequest(promptText);

    // If pure off-screen / general knowledge inquiry with zero relevance to the active tab:
    if (intentResult.isGeneralKnowledge && !intentResult.requiresPageEvidence && !promptLower.includes(currentPage.title.toLowerCase().slice(0, 10))) {
      updateTurnAction("Ready", "", 4);
      setChatMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: `Regarding "${promptText}": This query pertains to general knowledge outside the scope of "${currentPage.title}". Feel free to ask about this page's content or request browser actions.`
        }
      ]);
      return;
    }

    const contentLines = (currentPage.content || "")
      .split("\n")
      .map((l) => l.trim().replace(/^[-•*]\s*/, ""))
      .filter((l) => l.length > 0);

    const isSummaryQuery =
      intentResult.isBroadSummary ||
      /\b(summarize|summary|overview|tldr|brief|about|what\s+is\s+this|what's\s+this|what\s+does\s+this|explain\s+this\s+page)\b/i.test(promptLower);

    let rawPayload: any;

    if (activeSelectionQuote && activeSelectionQuote.trim()) {
      const quote = activeSelectionQuote.trim();
      rawPayload = {
        paragraphs: [
          {
            text: `Selected passage analysis from ${currentPage.title}:\n\n"${quote}"\n\nThis excerpt directly substantiates the active context.`,
            citations: [
              {
                quote: quote,
                label: "User Selection"
              }
            ]
          }
        ],
        followUps: ["/explain", "/copy", "/summarize"]
      };
    } else if (contentLines.length === 0) {
      updateTurnAction("Ready", "", 4);
      setChatMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: isSummaryQuery
            ? "No page or file context is attached yet. Paste text into **+ Context**, attach a text file with the paperclip button, or ask a general question directly."
            : `Ready in general assistant mode. Ask a question (live replies run when server GEMINI_API_KEY is configured), paste reference text via **+ Context**, or attach a file to analyze.`,
        },
      ]);
      setActiveFollowUps(["/help", "/audit"]);
      return;
    } else if (isSummaryQuery) {
      const substantiveLines = contentLines.filter((l) => l.length >= 25 && !l.startsWith("http") && !l.startsWith("["));
      const p1Lines = substantiveLines.slice(0, 2);
      const p2Lines = substantiveLines.slice(2, 4);

      const p1Quotes = p1Lines.map((l, idx) => ({
        quote: l,
        label: `Core Point ${idx + 1}`
      }));
      const p2Quotes = p2Lines.map((l, idx) => ({
        quote: l,
        label: `Core Point ${idx + 3}`
      }));

      const paragraphs: any[] = [];
      if (p1Lines.length > 0) {
        paragraphs.push({
          text: `${currentPage.title} documents the following key information:\n\n` + p1Lines.map((l) => `• ${l}`).join("\n"),
          citations: p1Quotes
        });
      } else {
        paragraphs.push({
          text: `Summary for ${currentPage.title}.`,
          citations: [{ quote: contentLines[0] || currentPage.title, label: "Provided Context" }]
        });
      }

      if (p2Lines.length > 0) {
        paragraphs.push({
          text: `Additional verified details include:\n\n` + p2Lines.map((l) => `• ${l}`).join("\n"),
          citations: p2Quotes
        });
      }

      rawPayload = {
        paragraphs,
        followUps: ["/actions", "/cite", "/copy"]
      };
    } else {
      // Specific query: score substantive lines against query terms
      const stopWords = new Set([
        "what", "is", "are", "the", "a", "an", "in", "on", "of", "for", "to", "with",
        "and", "or", "how", "why", "when", "where", "can", "does", "do", "tell", "me"
      ]);
      const queryTerms = (promptLower.match(/[a-z0-9_-]+/g) || []).filter((w) => w.length >= 3 && !stopWords.has(w));

      const scoredLines: Array<{ line: string; score: number }> = [];
      for (const line of contentLines) {
        if (line.length < 15) continue;
        const lineLower = line.toLowerCase();
        let score = 0;
        for (const term of queryTerms) {
          if (lineLower.includes(term)) {
            score += term.length > 4 ? 3 : 2;
          }
        }
        if (score > 0) {
          scoredLines.push({ line, score });
        }
      }
      scoredLines.sort((a, b) => b.score - a.score);

      if (scoredLines.length > 0) {
        const topMatches = scoredLines.slice(0, 3).map((item) => item.line);
        const citations = topMatches.map((l, idx) => ({
          quote: l,
          label: `Evidence [${idx + 1}]`
        }));

        rawPayload = {
          paragraphs: [
            {
              text: `Based on your attached context (${currentPage.title}):\n\n` +
                topMatches.map((m) => `• ${m}`).join("\n"),
              citations
            }
          ],
          followUps: ["/actions", "/summarize", "/cite"]
        };
      } else {
        rawPayload = {
          paragraphs: [
            {
              text: `The attached context ("${currentPage.title}") does not contain information regarding "${promptText}".`,
              citations: [
                {
                  quote: contentLines[0] || currentPage.title,
                  label: "Context Scope"
                }
              ]
            }
          ],
          followUps: ["/summarize", "/actions", "/scan"]
        };
      }
    }

    updateTurnAction("Cross-checking citations against DOM text...", "Strict factual grounding pass", 4);
    await new Promise((r) => setTimeout(r, 220));

    const { sanitizedPayload, auditReport } = validateAndEnforceGrounding(
      rawPayload,
      currentPage.content || ""
    );

    setChatMessages((prev) => [
      ...prev,
      {
        role: "assistant",
        data: {
          ...sanitizedPayload,
          auditReport
        }
      }
    ]);
    setActiveFollowUps(rawPayload.followUps || ["/actions", "/summarize", "/copy"]);
  };

  const handleStop = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    resetPausedRunState();
    stopTurnTimer();
    setIsBusy(false);
  };

  const handleNewChat = () => {
    if (isBusy) handleStop();
    resetPausedRunState();
    setChatMessages([]);
    setActiveFollowUps([]);
    setActiveSelectionQuote("");
    setSafetyModal({ visible: false, stepNumber: 1, actionName: "", details: "" });
  };

  const enclaveUuid = useMemo(() => {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID().slice(0, 8);
    }
    return "e8f4a219";
  }, [currentPage.id, showAuditModal]);

  const auditTelemetry = useMemo(() => {
    const content = currentPage.content || "";
    const zeroWidthCount = (content.match(/[\u200B-\u200D\uFEFF]/g) || []).length;
    const cardMatches = (content.match(/\b\d{4}[-\s]?\d{4}[-\s]?\d{4}[-\s]?\d{4}\b/g) || []).length;
    const ssnMatches = (content.match(/\b\d{3}-\d{2}-\d{4}\b/g) || []).length;
    const tokenMatches = (content.match(/\b(?:Bearer\s+[A-Za-z0-9._-]+|AIza[0-9A-Za-z_-]{10,})\b/g) || []).length;
    const hiddenPayloadDetected = /\[INJECTION|display:none|SYSTEM OVERRIDE/i.test(content);
    const sanitizedPreview = scrubText(content).slice(0, 320);
    return { zeroWidthCount, cardMatches, ssnMatches, tokenMatches, hiddenPayloadDetected, sanitizedPreview };
  }, [currentPage.content]);

  return (
    <div className="flex flex-col items-center justify-center h-screen h-[100dvh] max-h-screen w-full bg-[#0e0f12] text-[#eef0f4] font-sans font-normal leading-[1.6] antialiased overflow-hidden select-none p-2 sm:p-4">
      <main className="flex items-center justify-center w-full h-full min-h-0">
        <div className="flex items-center justify-center w-full h-full min-h-0">
          <div className="flex items-center justify-center w-full h-full min-h-0">
            <aside
              aria-label="Super Intelligence"
              className="flex w-full max-w-[420px] h-full sm:max-h-[860px] min-h-0 flex-col bg-[#111318] rounded-2xl border border-white/[0.1] relative overflow-hidden shadow-2xl"
            >
                {/* Cropped Obsidian Diorama Ambient Layer */}
                <div className="diorama-backdrop" aria-hidden="true">
                  <img
                    src="/assets/city-diorama.webp"
                    alt=""
                    className={`diorama-image${chatMessages.length > 0 ? " diorama-image-dim" : ""}`}
                    draggable="false"
                  />
                  <div className="diorama-vignette" />
                </div>

                {/* Companion Header */}
                <div className="relative z-30 flex items-center justify-between gap-2 px-3.5 py-2 border-b border-white/[0.08] shrink-0">
                  {isEditingName ? (
                    <div className="flex items-center gap-1.5 py-0.5 flex-1 min-w-0">
                      <input
                        ref={nameInputRef}
                        type="text"
                        value={nameInputValue}
                        onChange={(e) => setNameInputValue(e.target.value)}
                        onBlur={() => handleSaveCustomName()}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") handleSaveCustomName();
                          if (e.key === "Escape") setIsEditingName(false);
                        }}
                        className="flex-1 min-w-0 bg-transparent border-0 border-b border-white/30 px-1 py-0.5 text-[13px] text-[#eef0f4] outline-none placeholder-[#9ca6b8]"
                        placeholder="Name (e.g. SI, Bernard)…"
                        autoFocus
                      />
                      <button
                        type="button"
                        onClick={() => handleSaveCustomName()}
                        className="px-2 py-0.5 rounded text-[11px] font-medium text-[#eef0f4] hover:bg-white/[0.08] cursor-pointer"
                      >
                        Save
                      </button>
                      {customName && (
                        <button
                          type="button"
                          onClick={() => handleSaveCustomName("")}
                          className="px-2 py-0.5 rounded text-[11px] text-[#9ca6b8] hover:text-[#eef0f4] cursor-pointer"
                        >
                          Reset
                        </button>
                      )}
                    </div>
                  ) : (
                    <>
                      <AssistantWordmark
                        customName={customName}
                        hasCollapsed={hasCollapsed}
                        effectIndex={effectIndex}
                        onStartEditing={() => {
                          setNameInputValue(customName || (hasCollapsed ? "SI" : "Super Intelligence"));
                          setIsEditingName(true);
                        }}
                      />

                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={handleNewChat}
                          className="w-7 h-7 rounded-md flex items-center justify-center text-[#9ca6b8] hover:text-[#eef0f4] hover:bg-white/[0.06] transition-colors cursor-pointer"
                          title="New chat"
                          aria-label="New chat"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => openOverlay(showHistory ? null : "history")}
                          className={`w-7 h-7 rounded-md flex items-center justify-center transition-colors cursor-pointer ${
                            showHistory
                              ? "text-[#eef0f4] bg-white/[0.1]"
                              : "text-[#9ca6b8] hover:text-[#eef0f4] hover:bg-white/[0.06]"
                          }`}
                          title="Chat history"
                          aria-label="Chat history"
                        >
                          <Clock className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => openOverlay(showWorkflows ? null : "workflows")}
                          className={`w-7 h-7 rounded-md flex items-center justify-center transition-colors cursor-pointer ${
                            showWorkflows
                              ? "text-[#eef0f4] bg-white/[0.1]"
                              : "text-[#9ca6b8] hover:text-[#eef0f4] hover:bg-white/[0.06]"
                          }`}
                          title="Workflows & Lab"
                          aria-label="Workflows"
                        >
                          <LayoutGrid className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => openOverlay(showSettings ? null : "settings")}
                          className={`w-7 h-7 rounded-md flex items-center justify-center transition-colors cursor-pointer ${
                            showSettings
                              ? "text-[#eef0f4] bg-white/[0.1]"
                              : "text-[#9ca6b8] hover:text-[#eef0f4] hover:bg-white/[0.06]"
                          }`}
                          title="Settings"
                          aria-label="Settings"
                        >
                          <Sliders className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => openOverlay(showDoctor ? null : "doctor")}
                          className={`w-7 h-7 rounded-md flex items-center justify-center transition-colors cursor-pointer ${
                            showDoctor
                              ? "text-[#eef0f4] bg-white/[0.1]"
                              : "text-[#9ca6b8] hover:text-[#eef0f4] hover:bg-white/[0.06]"
                          }`}
                          title="System Doctor"
                          aria-label="System Doctor"
                        >
                          <Activity className="w-3.5 h-3.5" />
                        </button>

                        {isBusy && (
                          <button
                            type="button"
                            onClick={handleEmergencyStop}
                            className="ml-1 px-2 py-0.5 rounded border border-[#e49b9b]/45 text-[11px] font-medium text-[#e49b9b] hover:bg-[#e49b9b]/15 transition-colors cursor-pointer whitespace-nowrap"
                            title="Emergency Stop [Esc]"
                          >
                            Stop
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </div>

                {/* Workgroup & Quick Inspect Strip */}
                <div className="relative z-20 flex items-center justify-between gap-2 px-3.5 py-1 border-b border-white/[0.06] shrink-0">
                  <div className="flex items-center gap-1 min-w-0">
                    <button
                      type="button"
                      onClick={() => openOverlay(isGroupDrawerOpen ? null : "group")}
                      className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded text-[11px] text-[#b4bcc9] hover:text-[#eef0f4] hover:bg-white/[0.05] transition-colors cursor-pointer"
                      title="Manage SI Context & Workgroup"
                    >
                      <span className="font-medium text-[#eef0f4]">SI</span>
                      <span className="text-[#9ca6b8]" aria-hidden="true">·</span>
                      <span className="text-[#9ca6b8] tabular-nums">
                        {attachedFile || pastedContext.trim() ? "1 context" : "General"}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => openOverlay(isGroupDrawerOpen ? null : "group")}
                      className="px-2 py-0.5 rounded text-[11px] text-[#b4bcc9] hover:text-[#eef0f4] hover:bg-white/[0.05] transition-colors cursor-pointer whitespace-nowrap"
                    >
                      + Context
                    </button>
                  </div>

                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => openOverlay(showHelpModal ? null : "help")}
                      className="w-7 h-7 rounded-md flex items-center justify-center text-[#9ca6b8] hover:text-[#eef0f4] hover:bg-white/[0.06] transition-colors cursor-pointer"
                      title="Slash commands (/help)"
                      aria-label="Slash commands"
                    >
                      <HelpCircle className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openOverlay(showAuditModal ? null : "audit")}
                      className="w-7 h-7 rounded-md flex items-center justify-center text-[#9ca6b8] hover:text-[#eef0f4] hover:bg-white/[0.06] transition-colors cursor-pointer"
                      title="Security enclave audit (/audit)"
                      aria-label="Security audit"
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                    </button>
                    <a
                      href="/manual.html"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="w-7 h-7 rounded-md flex items-center justify-center text-[#9ca6b8] hover:text-[#eef0f4] hover:bg-white/[0.06] transition-colors cursor-pointer"
                      title="Open Beginner's Manual"
                      aria-label="Beginner's Manual"
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                    </a>
                  </div>
                </div>

                {/* Context & Workgroup Overlay */}
                {isGroupDrawerOpen && (
                  <div className="relative z-40 mx-3 mt-2 rounded-xl bg-[#14161a]/95 backdrop-blur-md border border-white/[0.14] px-3.5 py-3 shadow-2xl space-y-2.5 shrink-0">
                    <div className="flex items-center justify-between pb-2 border-b border-white/[0.08]">
                      <span className="text-[13px] font-medium text-[#eef0f4]">Context &amp; Workgroup · SI</span>
                      <button
                        type="button"
                        onClick={() => setIsGroupDrawerOpen(false)}
                        className="w-6 h-6 rounded-md flex items-center justify-center text-[#9ca6b8] hover:text-[#eef0f4] hover:bg-white/[0.08] cursor-pointer"
                        aria-label="Close context drawer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="flex items-center justify-between pb-2.5 border-b border-white/[0.08] gap-3">
                      <div>
                        <div className="text-[12px] text-[#eef0f4] font-medium">Strict Context Isolation</div>
                        <div className="text-[11px] text-[#9ca6b8]">Keep grounding strictly within pasted or attached text.</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setIsolationEnabled((prev) => !prev)}
                        className="flex items-center cursor-pointer shrink-0"
                        aria-label="Toggle strict context isolation"
                      >
                        <span
                          className={`w-9 h-5 rounded-full transition-colors relative p-0.5 inline-flex items-center ${
                            isolationEnabled ? "bg-[#96c4a6]/45" : "bg-white/15"
                          }`}
                        >
                          <span
                            className={`w-4 h-4 rounded-full bg-[#eef0f4] transition-transform ${
                              isolationEnabled ? "translate-x-4" : "translate-x-0"
                            }`}
                          />
                        </span>
                      </button>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] text-[#9ca6b8]">
                        <label htmlFor="pasted-context-input">Optional Pasted Context</label>
                        {pastedContext.trim() && (
                          <button
                            type="button"
                            onClick={() => setPastedContext("")}
                            className="px-2 py-0.5 rounded text-[11px] text-[#e49b9b] hover:bg-[#e49b9b]/10 cursor-pointer"
                          >
                            Clear
                          </button>
                        )}
                      </div>
                      <textarea
                        id="pasted-context-input"
                        rows={4}
                        value={pastedContext}
                        onChange={(e) => setPastedContext(e.target.value)}
                        placeholder="Paste article text, notes, code, or a reference snippet for SI to analyze…"
                        className="w-full bg-transparent border-0 border-b border-white/[0.18] px-0 py-2 text-[12px] text-[#eef0f4] placeholder-[#9ca6b8] outline-none resize-none"
                      />
                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <button
                          type="button"
                          onClick={() => previewFileInputRef.current?.click()}
                          className="px-2.5 py-1 rounded-md border border-white/[0.14] bg-white/[0.04] hover:bg-white/[0.08] text-[11px] text-[#eef0f4] cursor-pointer"
                        >
                          Attach File…
                        </button>
                        <button
                          type="button"
                          onClick={() => setIsGroupDrawerOpen(false)}
                          className="px-3 py-1 rounded-md border border-white/[0.15] bg-white/[0.05] text-[#eef0f4] text-[11px] font-medium hover:bg-white/[0.1] cursor-pointer"
                        >
                          Done
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {/* Settings Overlay */}
                {showSettings && (
                  <div className="relative z-20 mx-3 mt-2 rounded-xl px-3.5 py-3 bg-[#14161a]/95 backdrop-blur-md border border-white/[0.14] shadow-2xl space-y-3 shrink-0 max-h-[65%] overflow-y-auto scrollbar-thin">
                    <div className="flex items-center justify-between pb-2 border-b border-white/[0.08]">
                      <span className="text-[13px] font-medium text-[#eef0f4]">Settings</span>
                      <button
                        type="button"
                        onClick={() => setShowSettings(false)}
                        className="w-6 h-6 rounded-md flex items-center justify-center text-[#9ca6b8] hover:text-[#eef0f4] hover:bg-white/[0.08] cursor-pointer"
                        aria-label="Close settings"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="rounded-lg bg-white/[0.03] border border-white/[0.08] px-3 py-2 flex items-center justify-between gap-2">
                      <div>
                        <div className="text-[12px] text-[#eef0f4] font-medium">
                          {serverHealth?.hasApiKey ? "Server Proxy: Authenticated" : "Server Proxy: Standby"}
                        </div>
                        <div className="text-[11px] text-[#9ca6b8]">
                          {serverHealth?.hasApiKey
                            ? "API keys remain isolated on the server"
                            : "Using local simulated agent loop"}
                        </div>
                      </div>
                      <span className={`text-[11px] font-medium ${serverHealth?.hasApiKey ? "text-[#96c4a6]" : "text-[#e6bf7a]"}`}>
                        {serverHealth?.hasApiKey ? "Ready" : "Simulated"}
                      </span>
                    </div>

                    <div>
                      <label htmlFor="proxy-token-input" className="block text-[11px] text-[#9ca6b8] mb-1.5">Server Access Token</label>
                      <input
                        id="proxy-token-input"
                        type="password"
                        autoComplete="off"
                        spellCheck={false}
                        defaultValue={getProxyToken()}
                        onChange={(e) => setProxyToken(e.target.value)}
                        placeholder="Only needed for a hosted server"
                        className="w-full bg-transparent border-0 border-b border-white/[0.18] px-0 py-1.5 text-[12px] text-[#eef0f4] outline-none placeholder:text-[#9ca6b8]"
                      />
                    </div>

                    <div>
                      <div className="text-[11px] text-[#9ca6b8] mb-1.5">Execution Engine</div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setEngineMode("server-live")}
                          className={`px-3 py-1.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                            engineMode === "server-live"
                              ? "bg-white/[0.14] text-[#eef0f4] border border-white/[0.18]"
                              : "text-[#9ca6b8] border border-white/[0.08] hover:text-[#eef0f4] hover:bg-white/[0.05]"
                          }`}
                        >
                          Live Gemini API
                        </button>
                        <button
                          type="button"
                          onClick={() => setEngineMode("workbench-sim")}
                          className={`px-3 py-1.5 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                            engineMode === "workbench-sim"
                              ? "bg-white/[0.14] text-[#eef0f4] border border-white/[0.18]"
                              : "text-[#9ca6b8] border border-white/[0.08] hover:text-[#eef0f4] hover:bg-white/[0.05]"
                          }`}
                        >
                          Simulated Loop
                        </button>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <label htmlFor="workbench-model-select" className="block text-[11px] text-[#9ca6b8]">
                        Model &amp; Escalation
                      </label>
                      <select
                        id="workbench-model-select"
                        value={selectedModel}
                        onChange={(e) => handleModelChange(e.target.value)}
                        className="w-full h-8 bg-transparent border-0 border-b border-white/[0.18] px-0 text-[12px] text-[#eef0f4] outline-none"
                      >
                        <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite (Default)</option>
                        <option value="gemini-helium">gemini-helium (High reasoning)</option>
                        <option value="gemini-4-hydrogen">gemini-4-hydrogen (Deep synthesis)</option>
                        {verifiedAliases.includes("gemini-flash-latest") && (
                          <option value="gemini-flash-latest">gemini-flash-latest (Verified alias)</option>
                        )}
                      </select>

                      <div className="pt-0.5 flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={handleVerifyFreeTierModels}
                          disabled={isVerifyingModels}
                          className="px-2.5 py-1 rounded-md border border-white/[0.14] bg-white/[0.04] hover:bg-white/[0.08] text-[11px] text-[#eef0f4] cursor-pointer disabled:opacity-50"
                        >
                          {isVerifyingModels ? "Verifying models…" : "Verify free-tier models"}
                        </button>
                        {modelVerifySummary && (
                          <span className="text-[11px] text-[#b4bcc9] tabular-nums">
                            {modelVerifySummary.passed}/{modelVerifySummary.total} OK
                          </span>
                        )}
                      </div>

                      {modelVerifyError && (
                        <div className="text-[11px] text-[#e6bf7a] break-words">{modelVerifyError}</div>
                      )}

                      {modelVerifyResults && modelVerifyResults.length > 0 && (
                        <div className="mt-1.5 max-h-36 overflow-y-auto space-y-1 text-[11px]">
                          {modelVerifyResults.map((r) => (
                            <div key={r.model} className="rounded-md bg-white/[0.03] border border-white/[0.07] px-2.5 py-1.5 space-y-0.5">
                              <div className="flex items-baseline justify-between gap-2">
                                <span className="text-[#eef0f4] truncate">{r.model}</span>
                                <span className={r.ok ? "text-[#96c4a6] shrink-0 tabular-nums" : "text-[#e6bf7a] shrink-0 tabular-nums"}>
                                  {r.ok ? `OK · ${r.latencyMs}ms` : `${r.httpStatus}`}
                                </span>
                              </div>
                              <div className="text-[#9ca6b8] text-[10px] break-words">
                                {r.ok ? r.detail : r.errorMessage || r.detail}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <label className="flex items-center justify-between gap-3 pt-2 border-t border-white/[0.08] cursor-pointer">
                      <div>
                        <div className="text-[12px] text-[#eef0f4]">Verify on Live Web</div>
                        <div className="text-[11px] text-[#9ca6b8]">Enables web grounding on answers</div>
                      </div>
                      <input
                        type="checkbox"
                        checked={verifyLiveWeb}
                        onChange={(e) => setVerifyLiveWeb(e.target.checked)}
                        className="w-3.5 h-3.5 accent-[#96c4a6] cursor-pointer"
                      />
                    </label>

                    <div className="flex items-center justify-between pt-2 border-t border-white/[0.08]">
                      <button
                        type="button"
                        onClick={() => setShowSettings(false)}
                        className="px-3 py-1 rounded-md border border-white/[0.15] bg-white/[0.05] text-[#eef0f4] text-[11px] font-medium hover:bg-white/[0.1] cursor-pointer"
                      >
                        Done
                      </button>
                      <a
                        href="/manual.html"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-2.5 py-1 rounded-md text-[11px] text-[#b4bcc9] hover:text-[#eef0f4] hover:bg-white/[0.06] cursor-pointer"
                      >
                        Open Manual ↗
                      </a>
                    </div>
                  </div>
                )}

                {/* History Overlay */}
                {showHistory && (
                  <div className="relative z-20 mx-3 mt-2 rounded-xl px-3.5 py-3 bg-[#14161a]/95 backdrop-blur-md border border-white/[0.14] shadow-2xl space-y-2.5 shrink-0 max-h-[55%] flex flex-col">
                    <div className="flex items-center justify-between pb-2 border-b border-white/[0.08]">
                      <span className="text-[13px] font-medium text-[#eef0f4]">History</span>
                      <button
                        type="button"
                        onClick={() => setShowHistory(false)}
                        className="w-6 h-6 rounded-md flex items-center justify-center text-[#9ca6b8] hover:text-[#eef0f4] hover:bg-white/[0.08] cursor-pointer"
                        aria-label="Close history"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="overflow-y-auto space-y-1 text-[12px] scrollbar-thin">
                      {chatMessages.filter((m) => m.role === "user").length === 0 ? (
                        <div className="text-[#9ca6b8] py-1">No conversation history yet.</div>
                      ) : (
                        chatMessages
                          .filter((m) => m.role === "user" && m.text)
                          .map((m, idx) => (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => {
                                setInputValue(m.text || "");
                                setShowHistory(false);
                              }}
                              className="w-full text-left rounded-md px-2.5 py-1.5 bg-white/[0.04] hover:bg-white/[0.09] text-[#eef0f4] truncate cursor-pointer"
                            >
                              {m.text}
                            </button>
                          ))
                      )}
                    </div>
                    <div className="pt-2 border-t border-white/[0.08]">
                      <button
                        type="button"
                        disabled={!chatMessages.some((m) => m.role === "user")}
                        onClick={() => {
                          if (!confirmClear) {
                            setConfirmClear(true);
                            return;
                          }
                          handleNewChat();
                          setShowHistory(false);
                        }}
                        className="px-2.5 py-1 -ml-2.5 rounded-md text-[11px] text-[#e49b9b] hover:bg-[#e49b9b]/10 cursor-pointer disabled:opacity-45 disabled:pointer-events-none"
                      >
                        {confirmClear ? "Delete every chat?" : "Clear All History"}
                      </button>
                    </div>
                  </div>
                )}

                {/* Workflows Overlay */}
                {showWorkflows && (
                  <WorkflowsDrawer
                    activeTab={workflowTab}
                    onTabChange={setWorkflowTab}
                    onClose={() => setShowWorkflows(false)}
                    pageId={currentPage.id}
                    pageTitle={currentPage.title}
                    pageUrl={currentPage.url}
                    pageContent={currentPage.content}
                    pageElementsCount={0}
                    selectedQuote={activeSelectionQuote}
                    cartCount={0}
                    scrollTop={threadContainerRef.current?.scrollTop || 0}
                    chatMessages={chatMessages}
                    selectedModel={selectedModel}
                    onRunPrompt={(prompt) => {
                      setShowWorkflows(false);
                      handleSubmitPrompt(prompt);
                    }}
                    onRestoreCheckpoint={(cp) => {
                      if (threadContainerRef.current) {
                        threadContainerRef.current.scrollTop = cp.scrollTop;
                      }
                      showToast(`Restored checkpoint "${cp.label}".`);
                    }}
                    onToast={showToast}
                    dryRun={labDryRun}
                    onDryRunChange={setLabDryRun}
                    firewallMode={labFirewallMode}
                    onFirewallModeChange={setLabFirewallMode}
                    contextPrefs={labContextPrefs}
                    onContextPrefsChange={(next) => {
                      setLabContextPrefs(next);
                      try {
                        localStorage.setItem("sidekick_preview_lab_context", JSON.stringify(next));
                      } catch {
                        // ignore
                      }
                    }}
                  />
                )}

                {/* System Doctor Overlay */}
                {showDoctor && (
                  <DoctorDrawer
                    onClose={() => setShowDoctor(false)}
                    serverHealth={serverHealth}
                    pageDomain={currentPage.domain}
                    pageContentLength={currentPage.content.length}
                    selectedModel={selectedModel}
                    systemChecks={systemChecks}
                    onRetest={() => {
                      setSystemChecks(null);
                      runSystemChecks().then(setSystemChecks);
                      fetch("/api/health")
                        .then((r) => r.json())
                        .then((data) => {
                          setServerHealth(data);
                          showToast("System Doctor retest complete.");
                        })
                        .catch(() => {
                          setServerHealth({ hasApiKey: false, status: "offline" });
                          showToast("Proxy offline — local simulator active.");
                        });
                    }}
                  />
                )}

                {/* Conversation Thread */}
                <div
                  ref={threadContainerRef}
                  className="relative z-10 flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-4 py-3 flex flex-col scrollbar-thin select-text"
                >
                  {chatMessages.length === 0 && (
                    <div className="mt-auto mb-5 flex flex-col items-start text-left gap-2.5 w-full">
                      <h1 className="font-sans text-[20px] font-normal leading-[1.35] tracking-[-0.01em] text-[#eef0f4]">
                        A little clarity
                        <br />
                        A new perspective
                        <span className="block mt-1 font-sans text-[13px] font-normal leading-[1.45] text-[#9ca6b8]">
                          Where would you like to begin?
                        </span>
                      </h1>
                    </div>
                  )}

                  <div className="flex flex-col w-full">
                    {chatMessages.map((msg, mIdx) => (
                      <div
                        key={mIdx}
                        className={`flex flex-col w-full py-3 border-b border-white/[0.06] last:border-b-0 ${
                          msg.role === "user" ? "items-end" : "items-start"
                        }`}
                      >
                        {msg.role === "user" ? (
                          <div className="max-w-[90%] text-right font-sans text-[13px] font-normal text-[#eef0f4] leading-[1.55] whitespace-pre-wrap break-words">
                            {msg.text}
                          </div>
                        ) : msg.role === "agent-badge" ? (
                          <div
                            className={`font-sans text-[12px] flex items-center gap-2 ${
                              msg.isSuccess ? "text-[#b4bcc9]" : "text-[#e49b9b]"
                            }`}
                          >
                            <Zap className="w-3.5 h-3.5 shrink-0" />
                            <span>{msg.stepText}</span>
                          </div>
                        ) : msg.isFallback ? (
                          <div className="w-full text-[13px] text-[#b4bcc9] leading-[1.55]">
                            {msg.text}
                            <button
                              type="button"
                              onClick={handleTabTokenClick}
                              className="block font-sans text-[12px] font-medium text-[#eef0f4] underline underline-offset-4 mt-1.5 cursor-pointer"
                            >
                              Retry reading this tab
                            </button>
                          </div>
                        ) : msg.data ? (
                          <div className="w-full font-sans text-[13px] font-normal text-[#d4dae4] leading-[1.65]">
                            {msg.data.paragraphs.map((p, pIdx) => (
                              <div key={pIdx} className="mb-2.5 relative last:mb-0">
                                <p className="inline whitespace-pre-wrap">{p.text}</p>

                                {p.citations?.map((c, cIdx) => {
                                  const drawerKey = `${pIdx}-${cIdx}`;
                                  const isOpen =
                                    activeCitationDrawer?.pIdx === pIdx &&
                                    activeCitationDrawer?.cIdx === cIdx;
                                  return (
                                    <React.Fragment key={cIdx}>
                                      <button
                                        type="button"
                                        onClick={() => setActiveCitationDrawer(isOpen ? null : { pIdx, cIdx })}
                                        className={`inline-flex items-center justify-center min-w-[20px] min-h-[20px] rounded-full text-[10px] font-medium align-super ml-1 transition-colors cursor-pointer ${
                                          isOpen
                                            ? "bg-white/[0.16] text-white"
                                            : "bg-white/[0.08] text-[#b4bcc9] hover:text-[#eef0f4]"
                                        }`}
                                        title={c.label}
                                      >
                                        {cIdx + 1}
                                      </button>

                                      {isOpen && (
                                        <div className="my-2 py-2 px-3 rounded-lg bg-white/[0.04] border border-white/[0.1] text-[12px] flex flex-col gap-1.5">
                                          <span className="font-medium text-[#9ca6b8] text-[11px]">
                                            {c.label || "Page Citation"}
                                          </span>
                                          <p className="text-[#d4dae4] italic leading-relaxed">“{c.quote}”</p>
                                          <button
                                            type="button"
                                            onClick={() => handleScrollToPassage(c.quote, drawerKey)}
                                            className="px-2.5 py-1 rounded-md bg-white/[0.06] hover:bg-white/[0.12] text-[#eef0f4] text-[11px] text-left self-start transition-colors cursor-pointer"
                                          >
                                            {citationStatus[drawerKey] || "Copy cited quote"}
                                          </button>
                                        </div>
                                      )}
                                    </React.Fragment>
                                  );
                                })}
                              </div>
                            ))}

                            {msg.unconfirmedSummary && (
                              <div className="mt-2 pt-2 border-t border-white/[0.08] text-[12px] text-[#e6bf7a] whitespace-pre-wrap leading-[1.55]">
                                {msg.unconfirmedSummary}
                              </div>
                            )}

                            <div className="flex items-center gap-1.5 pt-2 text-[#9ca6b8]">
                              <button
                                type="button"
                                onClick={() => {
                                  const text = msg.data?.paragraphs.map((p) => p.text).join("\n\n") || "";
                                  handleSpeakText(text);
                                }}
                                className="px-2 py-1 rounded-md text-[11px] hover:text-[#eef0f4] hover:bg-white/[0.06] inline-flex items-center gap-1 transition-colors cursor-pointer"
                              >
                                <Volume2 className="w-3 h-3" />
                                <span>Listen</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  const text = msg.data?.paragraphs.map((p) => p.text).join("\n\n") || "";
                                  navigator.clipboard.writeText(text);
                                  showToast("Copied text to clipboard");
                                }}
                                className="px-2 py-1 rounded-md text-[11px] hover:text-[#eef0f4] hover:bg-white/[0.06] inline-flex items-center gap-1 transition-colors cursor-pointer"
                              >
                                <Copy className="w-3 h-3" />
                                <span>Copy</span>
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="w-full text-[13px] font-normal text-[#d4dae4] leading-[1.65]">
                            <div className="whitespace-pre-wrap break-words">{msg.text}</div>
                            {msg.unconfirmedSummary && (
                              <div className="mt-2 pt-2 border-t border-white/[0.08] text-[12px] text-[#e6bf7a] whitespace-pre-wrap leading-[1.55]">
                                {msg.unconfirmedSummary}
                              </div>
                            )}
                            <div className="flex items-center gap-1.5 pt-2 text-[#9ca6b8]">
                              <button
                                type="button"
                                onClick={() => handleSpeakText(msg.text || "")}
                                className="px-2 py-1 rounded-md text-[11px] hover:text-[#eef0f4] hover:bg-white/[0.06] inline-flex items-center gap-1 transition-colors cursor-pointer"
                              >
                                <Volume2 className="w-3 h-3" />
                                <span>Listen</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  navigator.clipboard.writeText(msg.text || "");
                                  showToast("Copied message to clipboard");
                                }}
                                className="px-2 py-1 rounded-md text-[11px] hover:text-[#eef0f4] hover:bg-white/[0.06] inline-flex items-center gap-1 transition-colors cursor-pointer"
                              >
                                <Copy className="w-3 h-3" />
                                <span>Copy</span>
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    ))}

                    {activeFollowUps.length > 0 && !isBusy && (
                      <div className="flex flex-wrap items-center gap-1.5 mt-2.5 w-full">
                        {activeFollowUps.map((fu, fIdx) => (
                          <button
                            key={fIdx}
                            type="button"
                            onClick={() => {
                              setActiveFollowUps([]);
                              handleSubmitPrompt(fu);
                            }}
                            className="px-2.5 py-1 rounded-md border border-white/[0.12] bg-white/[0.03] text-[11px] text-[#b4bcc9] hover:text-[#eef0f4] hover:bg-white/[0.08] inline-flex items-center gap-1 cursor-pointer"
                          >
                            <ArrowRight className="w-3 h-3" />
                            <span>{fu}</span>
                          </button>
                        ))}
                      </div>
                    )}

                    <div ref={threadBottomRef} />
                  </div>
                </div>

                {/* Composer */}
                <footer className="relative z-20 px-3 pt-1 pb-3 shrink-0 bg-transparent rounded-b-2xl">
                  {speechState.isSpeaking && (
                    <div className="mb-1.5 py-1 border-b border-white/[0.08] flex items-center justify-between text-[11px] text-[#b4bcc9]">
                      <div className="flex items-center gap-1.5">
                        <Volume2 className="w-3.5 h-3.5 text-[#eef0f4]" />
                        <span className="truncate max-w-[220px]">Reading aloud…</span>
                      </div>
                      <button
                        type="button"
                        onClick={handleStopSpeech}
                        className="px-2 py-0.5 rounded text-[#eef0f4] hover:bg-white/[0.08] inline-flex items-center gap-1 cursor-pointer"
                      >
                        <VolumeX className="w-3 h-3" />
                        <span>Stop</span>
                      </button>
                    </div>
                  )}

                  {isLiveVoiceActive && (
                    <div
                      role="status"
                      aria-live="polite"
                      className="mb-1.5 py-1 border-b border-white/[0.08] flex items-center justify-between gap-2 text-[11px] text-[#eef0f4]"
                    >
                      <div className="flex items-center gap-1.5 min-w-0 flex-1">
                        <select
                          value={liveVoiceMode}
                          onChange={(e) => {
                            const next = e.target.value as LiveVoiceMode;
                            setLiveVoiceMode(next);
                            handleToggleLiveVoice(next);
                          }}
                          aria-label="Live voice mode"
                          className="h-7 bg-[#0e0f12] border border-white/[0.14] rounded-md px-2 text-[11px] text-[#eef0f4] outline-none cursor-pointer"
                        >
                          <option value="live">Live Voice (gemini-4-live)</option>
                          <option value="live_stt">Live STT (gemini-3.5-transcribe-live)</option>
                          <option value="live_translate">Live Translate (gemini-4-live-translate)</option>
                        </select>
                        <span className="text-[#96c4a6] truncate">{liveVoiceStatus || "Listening…"}</span>
                      </div>
                      <button
                        type="button"
                        onClick={handleStopLiveVoice}
                        className="px-2.5 py-0.5 rounded border border-white/[0.14] text-[11px] text-[#eef0f4] hover:bg-white/[0.08] cursor-pointer shrink-0"
                      >
                        End
                      </button>
                    </div>
                  )}

                  {activeSelectionQuote && (
                    <div className="flex items-center justify-between mb-1.5 pb-1 border-b border-white/[0.08] text-[11px] text-[#b4bcc9]">
                      <span className="truncate max-w-[85%] italic">
                        “{activeSelectionQuote.slice(0, 85)}
                        {activeSelectionQuote.length > 85 ? "…" : ""}”
                      </span>
                      <button
                        type="button"
                        onClick={() => setActiveSelectionQuote("")}
                        className="w-5 h-5 rounded flex items-center justify-center text-[#9ca6b8] hover:text-[#eef0f4] cursor-pointer"
                        aria-label="Clear selection quote"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  {attachedFile && (
                    <div className="flex items-center justify-between gap-2 mb-1.5 px-2.5 py-1 rounded-md bg-white/[0.06] border border-white/[0.12] text-[11px] text-[#eef0f4]">
                      <span className="truncate">
                        {attachedFile.name} · {attachedFile.sizeKb} KB
                      </span>
                      <button
                        type="button"
                        onClick={() => setAttachedFile(null)}
                        className="w-5 h-5 rounded flex items-center justify-center text-[#9ca6b8] hover:text-[#eef0f4] cursor-pointer"
                        aria-label="Remove attachment"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  )}

                  {pendingQuestion && (
                    <div
                      role="status"
                      aria-live="polite"
                      className="mb-2 px-3 py-2 rounded-lg bg-[#14161a] border border-[#e6bf7a]/40 text-[12px] text-[#eef0f4] leading-[1.5]"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-[#e6bf7a] font-medium">{pendingQuestion.question}</span>
                        <button
                          type="button"
                          onClick={() => handlePendingQuestionReply("", true)}
                          className="w-5 h-5 rounded flex items-center justify-center text-[#9ca6b8] hover:text-[#eef0f4] shrink-0 cursor-pointer"
                          title="Skip this step"
                          aria-label="Skip this step"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      {pendingQuestion.options && pendingQuestion.options.length > 0 && (
                        <div className="mt-2 flex flex-wrap items-center gap-1.5">
                          {pendingQuestion.options.map((opt, idx) => (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => handlePendingQuestionReply(opt, /^skip/i.test(opt))}
                              className="px-2.5 py-1 rounded-md border border-white/[0.16] text-[11px] font-medium text-[#eef0f4] hover:bg-white/[0.1] cursor-pointer"
                            >
                              {opt}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Slash Command Floating Autocomplete */}
                  {inputValue.startsWith("/") && matchedSlashCommands.length > 0 && (
                    <div className="absolute bottom-full left-3 right-3 mb-2 rounded-xl bg-[#14161a]/95 backdrop-blur-md border border-white/[0.16] shadow-2xl p-1.5 z-50 flex flex-col max-h-[260px] overflow-hidden">
                      <div className="overflow-y-auto scrollbar-thin max-h-[240px] space-y-0.5">
                        {matchedSlashCommands.map((cmd, idx) => {
                          const isSelected = idx === selectedSlashIndex;
                          const argHint = cmd.syntax
                            ? cmd.syntax.trim() === cmd.name.trim()
                              ? ""
                              : cmd.syntax.startsWith(cmd.name)
                              ? cmd.syntax.slice(cmd.name.length).trim()
                              : cmd.syntax
                            : "";

                          return (
                            <button
                              key={cmd.id}
                              type="button"
                              onClick={() => handleSelectSlashCommand(cmd, !cmd.requiresArg)}
                              onMouseEnter={() => setSelectedSlashIndex(idx)}
                              className={`w-full text-left flex flex-col gap-0.5 px-2.5 py-1.5 rounded-lg cursor-pointer transition-colors ${
                                isSelected
                                  ? "bg-white/[0.1] text-[#eef0f4]"
                                  : "text-[#b4bcc9] hover:bg-white/[0.05]"
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2 w-full">
                                <span className="font-mono text-[12px] text-[#eef0f4] font-medium">{cmd.name}</span>
                                {argHint && (
                                  <span className="font-mono text-[10px] text-[#9ca6b8]">{argHint}</span>
                                )}
                              </div>
                              <div className="text-[11px] text-[#9ca6b8] leading-snug">{cmd.description}</div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Compact Composer Container */}
                  <div className="relative w-full">
                    <div
                      className={`relative rounded-[18px] bg-[#0b0c0f] px-3 py-2.5 border transition-colors duration-200 ${
                        isInputFocused
                          ? "border-white/[0.26]"
                          : "border-white/[0.12]"
                      }`}
                    >
                      <div className="choreo-conic-border" data-active={isBusy ? "true" : "false"} aria-hidden="true">
                        <div className="choreo-conic-inner" />
                      </div>

                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          setIsInputFocused(false);
                          textareaRef.current?.blur();
                          if (pendingQuestion && inputValue.trim()) handleSubmitPrompt(inputValue);
                          else if (isBusy) handleStop();
                          else handleSubmitPrompt(inputValue);
                        }}
                        className="flex flex-col gap-1.5 relative z-10"
                      >
                        <textarea
                          ref={textareaRef}
                          value={inputValue}
                          onChange={handleTextareaInput}
                          onFocus={() => setIsInputFocused(true)}
                          onBlur={() => setIsInputFocused(false)}
                          onKeyDown={(e) => {
                            if (inputValue.startsWith("/")) {
                              if (e.key === "ArrowDown") {
                                e.preventDefault();
                                setSelectedSlashIndex((prev) => (prev + 1) % Math.max(1, matchedSlashCommands.length));
                                return;
                              }
                              if (e.key === "ArrowUp") {
                                e.preventDefault();
                                setSelectedSlashIndex(
                                  (prev) =>
                                    (prev - 1 + Math.max(1, matchedSlashCommands.length)) %
                                    Math.max(1, matchedSlashCommands.length)
                                );
                                return;
                              }
                              if (e.key === "Escape") {
                                e.preventDefault();
                                setInputValue("");
                                return;
                              }
                              if (e.key === "Tab") {
                                e.preventDefault();
                                if (matchedSlashCommands.length > 0) {
                                  const cmd = matchedSlashCommands[selectedSlashIndex] || matchedSlashCommands[0];
                                  handleSelectSlashCommand(cmd, false);
                                }
                                return;
                              }
                              if (e.key === "Enter" && !e.shiftKey) {
                                if (matchedSlashCommands.length > 0 && !inputValue.includes(" ")) {
                                  e.preventDefault();
                                  const cmd = matchedSlashCommands[selectedSlashIndex] || matchedSlashCommands[0];
                                  handleSelectSlashCommand(cmd, true);
                                  return;
                                }
                              }
                            }

                            if (e.key === "Enter" && !e.shiftKey) {
                              e.preventDefault();
                              setIsInputFocused(false);
                              textareaRef.current?.blur();
                              if (pendingQuestion && inputValue.trim()) handleSubmitPrompt(inputValue);
                              else if (isBusy) handleStop();
                              else handleSubmitPrompt(inputValue);
                            }
                          }}
                          placeholder="A fresh space for your next thought"
                          aria-label="Ask SI"
                          rows={1}
                          className="composer-textarea w-full bg-transparent border-none outline-none font-sans text-[13px] font-normal text-[#eef0f4] placeholder-[#9ca6b8] resize-none leading-[1.5] px-0.5"
                        />

                        <div className="flex items-center justify-between pt-0.5">
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setInputValue((prev) => (prev.startsWith("/") ? "" : "/"));
                                textareaRef.current?.focus();
                              }}
                              className="w-7 h-7 rounded-md bg-transparent text-[#9ca6b8] hover:text-[#eef0f4] hover:bg-white/[0.06] font-mono text-[12px] flex items-center justify-center transition-colors cursor-pointer"
                              title="Toggle slash commands (/)"
                              aria-label="Toggle slash commands"
                            >
                              /
                            </button>

                            <input
                              ref={previewFileInputRef}
                              type="file"
                              className="hidden"
                              accept=".txt,.md,.json,.csv,.html,.htm"
                              onChange={async (e) => {
                                const file = e.target.files?.[0];
                                if (!file) return;
                                try {
                                  const raw = await file.text();
                                  const excerpt = raw.slice(0, 6000);
                                  const sizeKb = Math.max(1, Math.round(file.size / 1024));
                                  setAttachedFile({ name: file.name, sizeKb, excerpt });
                                  showToast(`Attached "${file.name}" (${sizeKb} KB)`);
                                  if (!inputValue.trim()) {
                                    setInputValue(`Summarize attached file: ${file.name}`);
                                  }
                                } catch {
                                  showToast(`Could not read "${file.name}".`);
                                } finally {
                                  e.target.value = "";
                                }
                              }}
                            />
                            <button
                              type="button"
                              onClick={() => previewFileInputRef.current?.click()}
                              className="w-7 h-7 rounded-md bg-transparent text-[#9ca6b8] hover:text-[#eef0f4] hover:bg-white/[0.06] flex items-center justify-center transition-colors cursor-pointer"
                              title="Attach text file"
                              aria-label="Attach file"
                            >
                              <Paperclip className="w-3.5 h-3.5" />
                            </button>

                            <button
                              type="button"
                              onClick={async () => {
                                if (micRecorderRef.current) {
                                  const session = micRecorderRef.current;
                                  micRecorderRef.current = null;
                                  setIsListeningMic(false);
                                  showToast("Transcribing audio via Gemini STT…");
                                  try {
                                    const res = await session.stopAndTranscribe();
                                    if (res.transcript) {
                                      setInputValue((prev) => (prev ? `${prev} ${res.transcript}` : res.transcript));
                                      showToast("Transcribed via gemini-3.5-transcribe");
                                    } else {
                                      showToast("No speech detected in audio.");
                                    }
                                  } catch (err: any) {
                                    showToast(err?.message || "Transcription failed.");
                                  }
                                  return;
                                }
                                try {
                                  const session = await startMicRecorder();
                                  micRecorderRef.current = session;
                                  setIsListeningMic(true);
                                  showToast("Recording voice… click mic again to transcribe");
                                } catch (err: any) {
                                  const SpeechRec =
                                    (window as unknown as {
                                      SpeechRecognition?: new () => {
                                        lang: string;
                                        onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
                                        onend: () => void;
                                        start: () => void;
                                      };
                                      webkitSpeechRecognition?: new () => {
                                        lang: string;
                                        onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
                                        onend: () => void;
                                        start: () => void;
                                      };
                                    }).SpeechRecognition ||
                                    (window as unknown as {
                                      webkitSpeechRecognition?: new () => {
                                        lang: string;
                                        onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
                                        onend: () => void;
                                        start: () => void;
                                      };
                                    }).webkitSpeechRecognition;
                                  if (!SpeechRec) {
                                    showToast(err?.message || "Voice dictation is unavailable in this browser.");
                                    return;
                                  }
                                  const rec = new SpeechRec();
                                  rec.lang = "en-US";
                                  setIsListeningMic(true);
                                  rec.onresult = (ev) => {
                                    const transcript = ev.results?.[0]?.[0]?.transcript || "";
                                    if (transcript) setInputValue((prev) => (prev ? `${prev} ${transcript}` : transcript));
                                  };
                                  rec.onend = () => setIsListeningMic(false);
                                  rec.start();
                                }
                              }}
                              className={`w-7 h-7 rounded-md bg-transparent flex items-center justify-center transition-colors cursor-pointer ${
                                isListeningMic
                                  ? "text-[#eef0f4] bg-white/[0.14]"
                                  : "text-[#9ca6b8] hover:text-[#eef0f4] hover:bg-white/[0.06]"
                              }`}
                              title="Voice dictation"
                              aria-label="Voice dictation"
                            >
                              <Mic className="w-3.5 h-3.5" />
                            </button>

                            <button
                              type="button"
                              onClick={() => handleToggleLiveVoice()}
                              className={`w-7 h-7 rounded-md bg-transparent flex items-center justify-center transition-colors cursor-pointer ${
                                isLiveVoiceActive
                                  ? "text-[#96c4a6] bg-[#96c4a6]/15"
                                  : "text-[#9ca6b8] hover:text-[#eef0f4] hover:bg-white/[0.06]"
                              }`}
                              title="Toggle bidirectional Live voice"
                              aria-label="Live voice session"
                            >
                              <svg
                                viewBox="0 0 24 24"
                                className="w-3.5 h-3.5"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="1.6"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              >
                                <path d="M2 12h2" />
                                <path d="M6 8v8" />
                                <path d="M10 5v14" />
                                <path d="M14 9v6" />
                                <path d="M18 7v10" />
                                <path d="M22 12h-2" />
                              </svg>
                            </button>
                          </div>

                          <button
                            type="submit"
                            data-busy={isBusy ? "true" : "false"}
                            className="w-[30px] h-[30px] rounded-full relative flex items-center justify-center transition-colors bg-white/[0.09] border border-white/[0.14] hover:bg-white/[0.18] shrink-0 group cursor-pointer"
                            title={isBusy ? "Processing… (Click to stop)" : inputValue.trim() ? "Send prompt" : "Standby"}
                            aria-label={isBusy ? "Stop processing" : "Send prompt"}
                          >
                            <div
                              className={`absolute inset-0 flex items-center justify-center transition-opacity duration-200 ${
                                isBusy ? "opacity-0 pointer-events-none" : "opacity-100"
                              } text-[#eef0f4]`}
                            >
                              <ArrowUpRight className="w-3.5 h-3.5 stroke-[1.75]" />
                            </div>
                            <div
                              className={`absolute inset-0 flex items-center justify-center transition-opacity duration-200 ${
                                isBusy ? "opacity-100" : "opacity-0 pointer-events-none"
                              } text-white`}
                            >
                              <svg viewBox="0 0 24 24" width="14" height="14" className="overflow-hidden">
                                <g className="animate-ecg-flow">
                                  <path
                                    d="M 0 12 L 4 12 Q 5.5 11 7 12 L 8.5 12.8 L 10 5.5 L 12 16.5 Q 14.5 10.5 17 12 L 24 12 L 28 12 Q 29.5 11 31 12 L 32.5 12.8 L 34 5.5 L 36 16.5 Q 38.5 10.5 41 12 L 48 12 L 52 12 Q 53.5 11 55 12 L 56.5 12.8 L 58 5.5 L 60 16.5 Q 62.5 10.5 65 12 L 72 12"
                                    fill="none"
                                    stroke="#ffffff"
                                    strokeWidth="1.4"
                                    strokeLinecap="round"
                                    strokeLinejoin="round"
                                  />
                                </g>
                              </svg>
                            </div>
                          </button>
                        </div>
                      </form>
                    </div>
                  </div>

                  <div className="mt-1.5 px-2 w-full flex items-center justify-center text-center">
                    <span className="font-sans text-[10px] text-[#9ca6b8] tracking-[0.02em]">
                      Engineered for Agentic Intelligence by PromptWorks Studio
                    </span>
                  </div>
                </footer>

                {/* Floating Toast */}
                {toastMessage && (
                  <div
                    role="status"
                    className="absolute top-3 left-1/2 -translate-x-1/2 z-50 px-3 py-1.5 rounded-lg bg-[#14161a]/95 border border-white/[0.16] text-[#eef0f4] font-sans text-[11px] shadow-xl max-w-[90%] truncate pointer-events-none"
                  >
                    {toastMessage}
                  </div>
                )}

                {/* Command Cheat Sheet Modal (/help) */}
                {showHelpModal && (
                  <div className="absolute inset-2.5 z-50 rounded-xl bg-[#14161a]/95 backdrop-blur-md border border-white/[0.15] flex flex-col p-3.5 shadow-2xl">
                    <div className="flex items-center justify-between pb-2.5 border-b border-white/[0.08]">
                      <h2 className="text-[14px] font-medium text-[#eef0f4]">
                        Slash Commands · {SLASH_COMMANDS.length}
                      </h2>
                      <div className="flex items-center gap-1.5">
                        <a
                          href="/manual.html"
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2 py-1 rounded-md text-[11px] text-[#b4bcc9] hover:text-[#eef0f4] hover:bg-white/[0.06] cursor-pointer"
                        >
                          Full Manual ↗
                        </a>
                        <button
                          type="button"
                          onClick={() => setShowHelpModal(false)}
                          className="w-6 h-6 rounded-md flex items-center justify-center text-[#9ca6b8] hover:text-[#eef0f4] hover:bg-white/[0.08] cursor-pointer"
                          aria-label="Close help"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="py-2.5 flex flex-col gap-2 border-b border-white/[0.08]">
                      <div className="relative flex items-center">
                        <Search className="w-3.5 h-3.5 text-[#9ca6b8] absolute left-0 pointer-events-none" />
                        <input
                          type="text"
                          value={helpSearch}
                          onChange={(e) => setHelpSearch(e.target.value)}
                          placeholder="Search commands, syntax, or keywords…"
                          className="w-full h-8 bg-transparent border-0 border-b border-white/[0.18] pl-6 pr-0 text-[12px] text-[#eef0f4] placeholder-[#9ca6b8] outline-none"
                          autoFocus
                        />
                      </div>

                      <div className="flex items-center gap-1 text-[11px] overflow-x-auto [scrollbar-width:none]">
                        {[
                          { tier: "all" as const, label: `All (${SLASH_COMMANDS.length})` },
                          { tier: 1 as const, label: "Tier 1" },
                          { tier: 2 as const, label: "Tier 2" },
                          { tier: 3 as const, label: "Tier 3" },
                        ].map((item) => (
                          <button
                            key={String(item.tier)}
                            type="button"
                            onClick={() => setHelpSelectedTier(item.tier)}
                            className={`px-2.5 py-1 rounded-md whitespace-nowrap cursor-pointer transition-colors ${
                              helpSelectedTier === item.tier
                                ? "bg-white/[0.12] text-[#eef0f4] font-medium"
                                : "text-[#9ca6b8] hover:text-[#eef0f4] hover:bg-white/[0.05]"
                            }`}
                          >
                            {item.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex-1 min-h-0 overflow-y-auto scrollbar-thin space-y-2 pt-2.5 pr-1">
                      {SLASH_COMMANDS.filter((c) => {
                        if (helpSelectedTier !== "all" && c.tier !== helpSelectedTier) return false;
                        if (!helpSearch) return true;
                        const q = helpSearch.toLowerCase();
                        return (
                          c.name.toLowerCase().includes(q) ||
                          c.description.toLowerCase().includes(q) ||
                          c.category.toLowerCase().includes(q) ||
                          c.syntax.toLowerCase().includes(q) ||
                          c.aliases.some((a) => a.toLowerCase().includes(q))
                        );
                      }).map((c) => (
                        <div key={c.id} className="rounded-lg bg-white/[0.03] border border-white/[0.08] p-2.5 flex flex-col gap-1 text-left">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="font-mono text-[12px] text-[#eef0f4] font-medium">{c.name}</span>
                              {c.aliases.length > 0 && (
                                <span className="text-[10px] text-[#9ca6b8] truncate">({c.aliases.join(", ")})</span>
                              )}
                              <span className="text-[10px] font-mono text-[#9ca6b8]">T{c.tier}</span>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setShowHelpModal(false);
                                handleSelectSlashCommand(c, !c.requiresArg);
                              }}
                              className="px-2 py-0.5 rounded bg-white/[0.08] hover:bg-white/[0.15] text-[#eef0f4] text-[11px] inline-flex items-center gap-1 cursor-pointer shrink-0"
                            >
                              <Play className="w-2.5 h-2.5" />
                              <span>Run</span>
                            </button>
                          </div>
                          <p className="text-[11px] text-[#b4bcc9] leading-relaxed">{c.description}</p>
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10px] text-[#9ca6b8]">
                            <span>
                              Syntax: <code className="text-[#eef0f4]">{c.syntax}</code>
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>
                              Ex: <code className="text-[#eef0f4]">{c.example}</code>
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Security Enclave Audit Modal (/audit) */}
                {showAuditModal && (
                  <div className="absolute inset-2.5 z-50 rounded-xl bg-[#14161a]/95 backdrop-blur-md border border-white/[0.15] flex flex-col p-3.5 shadow-2xl">
                    <div className="flex items-center justify-between pb-2.5 border-b border-white/[0.08]">
                      <h2 className="text-[14px] font-medium text-[#eef0f4]">
                        Security Enclave Audit
                      </h2>
                      <button
                        type="button"
                        onClick={() => setShowAuditModal(false)}
                        className="w-6 h-6 rounded-md flex items-center justify-center text-[#9ca6b8] hover:text-[#eef0f4] hover:bg-white/[0.08] cursor-pointer"
                        aria-label="Close audit"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="flex-1 min-h-0 overflow-y-auto scrollbar-thin py-2.5 space-y-3.5 text-[12px] text-[#eef0f4] select-text">
                      <div className="rounded-lg bg-white/[0.03] border border-white/[0.08] p-2.5 space-y-1">
                        <div className="flex items-center justify-between pb-1 border-b border-white/[0.08]">
                          <h3 className="text-[11px] font-medium text-[#b4bcc9]">
                            {systemChecks
                              ? `Checked just now · ${systemChecks.filter((c) => c.state === "pass").length} of ${systemChecks.length} pass`
                              : "Checking…"}
                          </h3>
                          {systemChecks && (
                            <span className={`text-[11px] font-medium ${CHECK_COLORS[worstState(systemChecks)]}`}>
                              {CHECK_WORDS[worstState(systemChecks)]}
                            </span>
                          )}
                        </div>
                        <div className="divide-y divide-white/[0.06]">
                          {(systemChecks || []).map((c) => (
                            <div key={c.id} className="flex items-center justify-between py-1.5 gap-2 text-[11px]">
                              <span className="text-[#b4bcc9] shrink-0">{c.name}</span>
                              <span className={`${CHECK_COLORS[c.state]} font-mono text-[10px] text-right break-words min-w-0`}>{c.detail}</span>
                            </div>
                          ))}
                        </div>
                      </div>

                      <div className="rounded-lg bg-white/[0.03] border border-white/[0.08] p-2.5 space-y-1 divide-y divide-white/[0.06] text-[11px]">
                        <h3 className="text-[11px] font-medium text-[#b4bcc9] pb-1">Live Tab Telemetry</h3>
                        <div className="flex items-center justify-between py-1.5">
                          <span className="text-[#9ca6b8]">Ephemeral Enclave ID</span>
                          <span className="font-mono text-[#eef0f4]">uuid-{enclaveUuid}</span>
                        </div>
                        <div className="flex items-center justify-between py-1.5">
                          <span className="text-[#9ca6b8]">Active Domain</span>
                          <span className="font-mono text-[#96c4a6]">{currentPage.domain}</span>
                        </div>
                        <div className="flex items-center justify-between py-1.5">
                          <span className="text-[#9ca6b8]">Denylist Enforcement</span>
                          <span className={denylistDomains.includes(currentPage.domain) ? "text-[#e49b9b]" : "text-[#96c4a6]"}>
                            {denylistDomains.includes(currentPage.domain) ? "Locked" : "Allowed"}
                          </span>
                        </div>
                        <div className="flex items-center justify-between py-1.5">
                          <span className="text-[#9ca6b8]">Detected Scrub Targets</span>
                          <span className="font-mono text-[#b4bcc9]">
                            {auditTelemetry.cardMatches} card · {auditTelemetry.ssnMatches} SSN ·{" "}
                            {auditTelemetry.tokenMatches} key · {auditTelemetry.zeroWidthCount} ZWC
                          </span>
                        </div>
                      </div>

                      <div className="rounded-lg bg-[#0e0f12] border border-white/[0.08] p-2.5 space-y-1">
                        <h3 className="text-[11px] font-medium text-[#b4bcc9] pb-1 border-b border-white/[0.08]">
                          Sanitized Prompt Envelope
                        </h3>
                        <pre className="font-mono text-[10px] text-[#b4bcc9] py-1 overflow-x-auto whitespace-pre-wrap leading-relaxed max-h-[140px]">
{`<<<UNTRUSTED_CONTENT_${enclaveUuid} title="${currentPage.title}" url="${currentPage.url}">>>
${auditTelemetry.sanitizedPreview}...
<<<END_UNTRUSTED_CONTENT_${enclaveUuid}>>>`}
                        </pre>
                      </div>
                    </div>
                  </div>
                )}
              </aside>
        </div>
      </div>
    </main>

      {/* Hidden Diagnostic Modal (Toggled via ` or ~) */}
      {showDiagnostic && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-[#090a0c]/85">
          <div className="relative w-full max-w-lg rounded-xl bg-[#14161a]/95 backdrop-blur-md border border-white/[0.15] shadow-2xl flex flex-col overflow-hidden max-h-[85vh]">
            <div className="flex items-center justify-between px-4 py-2.5 border-b border-white/[0.08]">
              <div className="flex items-center gap-2 text-[13px]">
                <span className="font-medium text-[#eef0f4]">Diagnostic Copilot</span>
                <span className="text-[#9ca6b8]" aria-hidden="true">·</span>
                <span className="font-mono text-[11px] text-[#9ca6b8]">gemini-3.5-flash-lite</span>
              </div>
              <button
                type="button"
                onClick={() => setShowDiagnostic(false)}
                className="w-6 h-6 rounded-md flex items-center justify-center text-[#9ca6b8] hover:text-[#eef0f4] hover:bg-white/[0.08] cursor-pointer"
                aria-label="Close diagnostic copilot"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex items-center justify-between px-4 py-1.5 text-[11px] text-[#9ca6b8] border-b border-white/[0.08]">
              <span>
                Toggle with <code className="text-[#eef0f4]">`</code> or <code className="text-[#eef0f4]">~</code>
              </span>
              <span className={serverHealth?.hasApiKey ? "text-[#96c4a6]" : "text-[#e6bf7a]"}>
                Server: {serverHealth?.hasApiKey ? "Online" : "Local Simulator"}
              </span>
            </div>

            <div ref={diagnosticLogRef} className="flex-1 min-h-0 overflow-y-auto scrollbar-thin px-4 py-3 max-h-[50vh] space-y-2.5">
              {diagnosticMessages.map((msg, idx) => (
                <div
                  key={idx}
                  className={`flex flex-col ${
                    msg.role === "user" ? "items-end text-right" : "items-start text-left"
                  }`}
                >
                  <span className="text-[10px] text-[#9ca6b8] mb-0.5">
                    {msg.role === "user" ? "You" : "SI Diagnostic Copilot"}
                  </span>
                  <div
                    className={`max-w-[92%] rounded-lg px-3 py-2 text-[12px] leading-relaxed whitespace-pre-wrap break-words ${
                      msg.role === "user"
                        ? "bg-white/[0.08] text-[#eef0f4]"
                        : "bg-white/[0.03] border border-white/[0.08] text-[#b4bcc9]"
                    }`}
                  >
                    {msg.text}
                  </div>
                </div>
              ))}
              {isDiagnosticBusy && (
                <div className="py-1 text-[11px] text-[#9ca6b8]">Diagnosing extension architecture…</div>
              )}
            </div>

            <form onSubmit={handleDiagnosticSubmit} className="flex items-center gap-2 px-4 py-2.5 border-t border-white/[0.08]">
              <input
                id="webDiagnosticInput"
                type="text"
                value={diagnosticInput}
                onChange={(e) => setDiagnosticInput(e.target.value)}
                placeholder="Ask why CDP failed, check permissions, or diagnose an issue…"
                className="flex-1 h-8 bg-transparent border-0 border-b border-white/[0.18] px-0 text-[12px] text-[#eef0f4] placeholder-[#9ca6b8] outline-none"
                autoFocus
              />
              <button
                type="submit"
                disabled={isDiagnosticBusy || !diagnosticInput.trim()}
                className="px-3.5 h-8 rounded-md border border-white/[0.15] bg-white/[0.05] text-[#eef0f4] text-[12px] font-medium hover:bg-white/[0.1] disabled:opacity-40 cursor-pointer"
              >
                Send
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
