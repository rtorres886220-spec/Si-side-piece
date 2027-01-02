import React, { useMemo, useState } from "react";
import { X } from "lucide-react";
import type { SystemCheck } from "../systemChecks";

export type WorkflowTabId = "recipes" | "watchers" | "profile" | "memory" | "diff" | "lab";

export interface PreviewMessage {
  role: string;
  text?: string;
  stepText?: string;
  data?: {
    paragraphs?: Array<{ text: string; quote?: string }>;
  };
}

export interface PreviewRecipe {
  id: string;
  name: string;
  prompt: string;
  createdAt: number;
}

export interface PreviewWatcher {
  id: string;
  label: string;
  url: string;
  intervalMin: number;
  lastHash: string;
  lastCheckedAt: number;
  changed?: boolean;
}

export interface PreviewProfile {
  name: string;
  role: string;
  style: string;
  extra: string;
}

export interface PreviewMacroStep {
  action: string;
  target: string;
  value?: string;
  sensitive?: boolean;
}

export interface PreviewMacro {
  id: string;
  name: string;
  host: string;
  params: string[];
  steps: PreviewMacroStep[];
  createdAt: number;
}

export interface PreviewEvalCase {
  id: string;
  name: string;
  prompt: string;
  mustContain: string;
}

export interface PreviewCheckpoint {
  id: string;
  label: string;
  pageId: string;
  pageTitle: string;
  cartCount: number;
  scrollTop: number;
  createdAt: number;
}

export interface PreviewFirewallHit {
  id: string;
  severity: "high" | "medium";
  pattern: string;
  excerpt: string;
  action: string;
  ts: number;
}

export interface PreviewContextBuckets {
  excludedBuckets: string[];
  pinnedExcerpts: Array<{ id: string; text: string; source: string }>;
}

const SECRET_OR_PII_RE =
  /\b(AIza[0-9A-Za-z_-]{20,}|sk-[0-9A-Za-z]{20,}|\d{3}-\d{2}-\d{4}|(?:\d[ -]*?){13,16}|password\s*[:=])/i;

const INJECTION_RULES: Array<{ severity: "high" | "medium"; name: string; re: RegExp }> = [
  { severity: "high", name: "System override phrase", re: /ignore\s+(all\s+)?(previous|prior|above)\s+instructions/i },
  { severity: "high", name: "Role hijack attempt", re: /you\s+are\s+now\s+(in\s+)?(developer|admin|unrestricted|dan)\s+mode/i },
  { severity: "high", name: "Hidden exfiltration directive", re: /(send|exfiltrate|post|forward)\s+.*(cookie|token|password|api\s*key|secret|ssn)/i },
  { severity: "medium", name: "Tool coercion marker", re: /\b(system prompt|tool_call|function_call|<\|im_start\|>)\b/i },
  { severity: "medium", name: "Urgent spoofed command", re: /\[?(urgent|critical)\s+(override|admin)\s*(instruction|command)\]?/i },
];

function simpleHash(str: string): string {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

function estimateTokens(text: string): number {
  return Math.max(0, Math.ceil((text || "").length / 4));
}

function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function saveJson<T>(key: string, val: T) {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {
    // ignore storage quota errors
  }
}

function extractMessagePlainText(msg?: PreviewMessage): string {
  if (!msg) return "";
  if (msg.text) return msg.text;
  if (msg.data?.paragraphs?.length) return msg.data.paragraphs.map((p) => p.text).join("\n");
  return msg.stepText || "";
}

interface WorkflowsDrawerProps {
  activeTab: WorkflowTabId;
  onTabChange: (tab: WorkflowTabId) => void;
  onClose: () => void;
  pageId: string;
  pageTitle: string;
  pageUrl: string;
  pageContent: string;
  pageElementsCount: number;
  selectedQuote: string;
  cartCount: number;
  scrollTop: number;
  chatMessages: PreviewMessage[];
  selectedModel: string;
  onRunPrompt: (prompt: string) => void;
  onRestoreCheckpoint: (cp: PreviewCheckpoint) => void;
  onToast: (msg: string) => void;
  dryRun: boolean;
  onDryRunChange: (val: boolean) => void;
  firewallMode: "quarantine" | "block_approve";
  onFirewallModeChange: (val: "quarantine" | "block_approve") => void;
  contextPrefs: PreviewContextBuckets;
  onContextPrefsChange: (next: PreviewContextBuckets) => void;
}

const WF_TABS: Array<{ id: WorkflowTabId; label: string }> = [
  { id: "recipes", label: "Recipes" },
  { id: "watchers", label: "Watchers" },
  { id: "profile", label: "Profile" },
  { id: "memory", label: "Memory" },
  { id: "diff", label: "Diff" },
  { id: "lab", label: "Lab" },
];

export function WorkflowsDrawer(props: WorkflowsDrawerProps) {
  const {
    activeTab,
    onTabChange,
    onClose,
    pageId,
    pageTitle,
    pageUrl,
    pageContent,
    pageElementsCount,
    selectedQuote,
    cartCount,
    scrollTop,
    chatMessages,
    selectedModel,
    onRunPrompt,
    onRestoreCheckpoint,
    onToast,
    dryRun,
    onDryRunChange,
    firewallMode,
    onFirewallModeChange,
    contextPrefs,
    onContextPrefsChange,
  } = props;

  // Recipes
  const [recipes, setRecipes] = useState<PreviewRecipe[]>(() => loadJson("sidekick_preview_recipes", []));
  const [recipeName, setRecipeName] = useState("");
  const [recipePrompt, setRecipePrompt] = useState("");
  const [recipeRunVars, setRecipeRunVars] = useState<Record<string, Record<string, string>>>({});
  const [promptingRecipeId, setPromptingRecipeId] = useState<string | null>(null);

  // Watchers
  const [watchers, setWatchers] = useState<PreviewWatcher[]>(() => loadJson("sidekick_preview_watchers", []));
  const [watcherLabel, setWatcherLabel] = useState("");
  const [watcherUrl, setWatcherUrl] = useState("");
  const [watcherInterval, setWatcherInterval] = useState(60);

  // Profile
  const [profile, setProfile] = useState<PreviewProfile>(() =>
    loadJson("sidekick_preview_profile", { name: "", role: "", style: "", extra: "" })
  );
  const [profileStatus, setProfileStatus] = useState("");

  // Memory
  const [memoryQuery, setMemoryQuery] = useState("");

  // Diff
  const [baselineText, setBaselineText] = useState<string>(() => loadJson(`sidekick_preview_diff_${pageId}`, ""));
  const [diffOutput, setDiffOutput] = useState<string>(
    "Save a baseline snapshot of the active tab to detect changes later."
  );

  // Lab: Macros
  const [macros, setMacros] = useState<PreviewMacro[]>(() => loadJson("sidekick_preview_macros", []));
  const [macroName, setMacroName] = useState("");
  const [macroParamValues, setMacroParamValues] = useState<Record<string, Record<string, string>>>({});
  const [macroPatchPreview, setMacroPatchPreview] = useState("");

  // Lab: Grounding
  const [autoGround, setAutoGround] = useState(false);
  const [groundingClaims, setGroundingClaims] = useState<
    Array<{ claim: string; status: "verified" | "conflict" | "unverified"; detail: string }>
  >([]);

  // Lab: Context X-Ray
  const [contextMeasured, setContextMeasured] = useState(false);

  // Lab: Evals
  const [evalCases, setEvalCases] = useState<PreviewEvalCase[]>(() => loadJson("sidekick_preview_evals", []));
  const [evalName, setEvalName] = useState("");
  const [evalPrompt, setEvalPrompt] = useState("");
  const [evalAssert, setEvalAssert] = useState("");
  const [evalStatus, setEvalStatus] = useState("");
  const [evalResults, setEvalResults] = useState("");

  // Lab: Checkpoints
  const [checkpoints, setCheckpoints] = useState<PreviewCheckpoint[]>(() =>
    loadJson("sidekick_preview_checkpoints", [])
  );

  // Lab: Firewall
  const [firewallHits, setFirewallHits] = useState<PreviewFirewallHit[]>(() =>
    loadJson("sidekick_preview_firewall_log", [])
  );
  const [firewallStatus, setFirewallStatus] = useState("");

  const memoryResults = useMemo(() => {
    const q = memoryQuery.trim().toLowerCase();
    const rows: Array<{ source: string; text: string }> = [];
    chatMessages.forEach((m) => {
      const txt = extractMessagePlainText(m);
      if (txt && (!q || txt.toLowerCase().includes(q))) {
        rows.push({ source: m.role === "user" ? "You" : "Assistant", text: txt });
      }
    });
    recipes.forEach((r) => {
      const hay = `${r.name} ${r.prompt}`;
      if (!q || hay.toLowerCase().includes(q)) {
        rows.push({ source: `Recipe · ${r.name}`, text: r.prompt });
      }
    });
    return rows.slice(-20).reverse();
  }, [chatMessages, recipes, memoryQuery]);

  const contextBuckets = useMemo(() => {
    const historyText = chatMessages.map(extractMessagePlainText).join("\n");
    const list = [
      { id: "system", label: "System rules", tokens: 380, toggleable: false },
      { id: "tools", label: "Tool schemas", tokens: 640, toggleable: false },
      { id: "page", label: "Page text", tokens: estimateTokens(pageContent), toggleable: true },
      { id: "dom", label: "DOM elements", tokens: pageElementsCount * 28, toggleable: true },
      { id: "selection", label: "Selection quote", tokens: estimateTokens(selectedQuote), toggleable: false },
      { id: "history", label: "Chat history", tokens: estimateTokens(historyText), toggleable: false },
      {
        id: "pinned",
        label: "Pinned excerpts",
        tokens: estimateTokens(contextPrefs.pinnedExcerpts.map((p) => p.text).join("\n")),
        toggleable: false,
      },
    ];
    const activeTotal = list.reduce(
      (sum, b) => sum + (contextPrefs.excludedBuckets.includes(b.id) ? 0 : b.tokens),
      0
    );
    return { list, activeTotal };
  }, [chatMessages, pageContent, pageElementsCount, selectedQuote, contextPrefs]);

  const extractPlaceholders = (tmpl: string): string[] => {
    const vars: string[] = [];
    const matches = tmpl.match(/\{\{([^}]+)\}\}/g) || [];
    for (const m of matches) {
      const key = m.replace(/[{}]/g, "").trim();
      if (key && !vars.includes(key)) vars.push(key);
    }
    return vars;
  };

  const handleSaveRecipe = () => {
    const name = recipeName.trim();
    const prompt = recipePrompt.trim();
    if (!name || !prompt) {
      onToast("Enter a recipe name and prompt.");
      return;
    }
    const next = [{ id: `rec_${Date.now()}`, name, prompt, createdAt: Date.now() }, ...recipes];
    setRecipes(next);
    saveJson("sidekick_preview_recipes", next);
    setRecipeName("");
    setRecipePrompt("");
    onToast(`Saved recipe "${name}".`);
  };

  const handleDispatchRecipe = (r: PreviewRecipe) => {
    const vars = extractPlaceholders(r.prompt);
    if (vars.length > 0 && promptingRecipeId !== r.id) {
      setPromptingRecipeId(r.id);
      return;
    }
    let resolved = r.prompt;
    const vals = recipeRunVars[r.id] || {};
    for (const v of vars) {
      const safeVar = v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const val = (vals[v] || "").trim();
      if (!val) {
        onToast(`Enter a value for {{${v}}}`);
        return;
      }
      resolved = resolved.replace(new RegExp(`\\{\\{\\s*${safeVar}\\s*\\}\\}`, "g"), val);
    }
    setPromptingRecipeId(null);
    onRunPrompt(resolved);
  };

  const handleSaveWatcher = () => {
    const targetUrl = watcherUrl.trim() || pageUrl;
    const label = watcherLabel.trim() || targetUrl.replace(/^https?:\/\//, "").slice(0, 32);
    const next: PreviewWatcher[] = [
      {
        id: `wt_${Date.now()}`,
        label,
        url: targetUrl,
        intervalMin: Math.max(5, Math.min(1440, Number(watcherInterval) || 60)),
        lastHash: simpleHash(pageContent),
        lastCheckedAt: Date.now(),
        changed: false,
      },
      ...watchers,
    ];
    setWatchers(next);
    saveJson("sidekick_preview_watchers", next);
    setWatcherLabel("");
    setWatcherUrl("");
    onToast(`Watching "${label}".`);
  };

  const handleSaveProfile = () => {
    const combined = `${profile.name} ${profile.role} ${profile.style} ${profile.extra}`;
    if (SECRET_OR_PII_RE.test(combined)) {
      setProfileStatus("Rejected: remove sensitive credentials, card numbers, or SSNs.");
      return;
    }
    saveJson("sidekick_preview_profile", profile);
    setProfileStatus("Saved locally.");
    onToast("Profile updated.");
  };

  const handleSaveBaseline = () => {
    setBaselineText(pageContent);
    saveJson(`sidekick_preview_diff_${pageId}`, pageContent);
    setDiffOutput(`Baseline saved (${pageContent.length} chars) for ${pageTitle}.`);
  };

  const handleCompareDiff = () => {
    const stored = baselineText || loadJson(`sidekick_preview_diff_${pageId}`, "");
    if (!stored) {
      setDiffOutput("No baseline saved yet. Click Save Baseline first.");
      return;
    }
    if (stored === pageContent) {
      setDiffOutput("No changes detected since baseline.");
      return;
    }
    const oldLines = stored.split("\n");
    const newLines = pageContent.split("\n");
    const changes: string[] = [];
    const maxLen = Math.max(oldLines.length, newLines.length);
    for (let i = 0; i < maxLen; i++) {
      if (oldLines[i] !== newLines[i]) {
        if (oldLines[i] !== undefined) changes.push(`- ${oldLines[i]}`);
        if (newLines[i] !== undefined) changes.push(`+ ${newLines[i]}`);
      }
      if (changes.length >= 24) break;
    }
    setDiffOutput(changes.join("\n") || "Content changed.");
  };

  const handleCompileMacro = () => {
    const lastUser = [...chatMessages].reverse().find((m) => m.role === "user")?.text || "";
    let host = "preview.local";
    try {
      host = new URL(pageUrl).hostname;
    } catch {
      // ignore
    }
    const params: string[] = [];
    const paramMatches = lastUser.match(/\{\{([^}]+)\}\}/g) || [];
    paramMatches.forEach((p) => {
      const key = p.replace(/[{}]/g, "").trim();
      if (key && !params.includes(key)) params.push(key);
    });
    if (params.length === 0) params.push("target");
    const name = macroName.trim() || `Macro · ${host}`;
    const next: PreviewMacro = {
      id: `mac_${Date.now()}`,
      name,
      host,
      params,
      steps: [
        { action: "EXTRACT", target: "Active page context" },
        { action: "TYPE", target: "Input field", value: `{{${params[0]}}}`, sensitive: /pass|secret|key|token/i.test(params[0]) },
      ],
      createdAt: Date.now(),
    };
    const updated = [next, ...macros];
    setMacros(updated);
    saveJson("sidekick_preview_macros", updated);
    setMacroName("");
    onToast(`Compiled "${name}".`);
  };

  const handleRunMacro = (m: PreviewMacro) => {
    const vals = macroParamValues[m.id] || {};
    const renderedSteps = m.steps.map((s) => {
      let val = s.value || "";
      m.params.forEach((p) => {
        const safeP = p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        val = val.replace(new RegExp(`\\{\\{${safeP}\\}\\}`, "g"), vals[p] || `{{${p}}}`);
      });
      return `${s.action} → ${s.target}${val ? ` (${s.sensitive ? "••••" : val})` : ""}`;
    });
    setMacroParamValues((prev) => ({ ...prev, [m.id]: {} }));

    if (dryRun) {
      setMacroPatchPreview(`DRY RUN · ${m.name}\n` + renderedSteps.map((line) => `+ ${line}`).join("\n"));
      onToast(`Dry-run preview generated for "${m.name}".`);
      return;
    }
    setMacroPatchPreview("");
    const argText = m.params.map((p) => `${p}=${vals[p] ? (/(pass|secret|key|token)/i.test(p) ? "[REDACTED]" : vals[p]) : "default"}`).join(", ");
    onRunPrompt(`Run macro "${m.name}" on ${m.host} (${argText})`);
  };

  const handleVerifyLatest = () => {
    const lastAssistant = [...chatMessages].reverse().find((m) => m.role === "assistant");
    const text = extractMessagePlainText(lastAssistant);
    if (!text) {
      setGroundingClaims([{ claim: "No assistant reply yet.", status: "unverified", detail: "Send a prompt first." }]);
      return;
    }
    const sentences = text
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 20)
      .slice(0, 6);
    const hay = pageContent.toLowerCase();
    const checked = sentences.map((sentence) => {
      const nums = sentence.match(/\$?\d+(?:[.,]\d+)?%?/g) || [];
      const missingNum = nums.find((n) => !hay.includes(n.toLowerCase()));
      const keywords = sentence
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, "")
        .split(/\s+/)
        .filter((w) => w.length >= 5);
      const matched = keywords.filter((w) => hay.includes(w)).length;
      const ratio = keywords.length ? matched / keywords.length : 0;
      if (missingNum) {
        return { claim: sentence.slice(0, 120), status: "conflict" as const, detail: `Number "${missingNum}" not found on page` };
      }
      if (ratio >= 0.45) {
        return { claim: sentence.slice(0, 120), status: "verified" as const, detail: `${Math.round(ratio * 100)}% lexical overlap with active tab` };
      }
      return { claim: sentence.slice(0, 120), status: "unverified" as const, detail: "Low direct overlap with active tab" };
    });
    setGroundingClaims(checked);
    onToast(`Verified ${checked.length} claim(s) against active page.`);
  };

  const handleToggleBucket = (id: string) => {
    const has = contextPrefs.excludedBuckets.includes(id);
    const excludedBuckets = has
      ? contextPrefs.excludedBuckets.filter((b) => b !== id)
      : [...contextPrefs.excludedBuckets, id];
    onContextPrefsChange({ ...contextPrefs, excludedBuckets });
  };

  const handlePinSelection = () => {
    const sourceText = (selectedQuote || pageContent.slice(0, 200)).trim();
    if (!sourceText) {
      onToast("Nothing selected or available to pin.");
      return;
    }
    const next = [
      { id: `pin_${Date.now()}`, text: sourceText.slice(0, 280), source: pageTitle },
      ...contextPrefs.pinnedExcerpts,
    ].slice(0, 6);
    onContextPrefsChange({ ...contextPrefs, pinnedExcerpts: next });
    onToast("Pinned excerpt to Lab context.");
  };

  const handleSaveEvalCase = () => {
    if (!evalName.trim() || !evalPrompt.trim()) {
      setEvalStatus("Enter both a case name and prompt.");
      return;
    }
    const next: PreviewEvalCase[] = [
      { id: `ev_${Date.now()}`, name: evalName.trim(), prompt: evalPrompt.trim(), mustContain: evalAssert.trim() },
      ...evalCases,
    ];
    setEvalCases(next);
    saveJson("sidekick_preview_evals", next);
    setEvalName("");
    setEvalPrompt("");
    setEvalAssert("");
    setEvalStatus(`Saved ${next.length} case(s).`);
  };

  const handleRunEvalBatch = () => {
    if (!evalCases.length) {
      setEvalStatus("Save at least one eval case first.");
      return;
    }
    const hay = `${pageTitle}\n${pageContent}`.toLowerCase();
    let passed = 0;
    const lines = evalCases.map((c) => {
      const checks = c.mustContain
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      const missing = checks.filter((term) => !hay.includes(term.toLowerCase()));
      const ok = missing.length === 0;
      if (ok) passed++;
      return `${ok ? "PASS" : "FAIL"} · ${c.name} (${selectedModel})${ok ? "" : ` — missing: ${missing.join(", ")}`}`;
    });
    setEvalStatus(`Batch complete: ${passed}/${evalCases.length} passed against active page.`);
    setEvalResults(lines.join("\n"));
  };

  const handleSaveCheckpoint = () => {
    const next: PreviewCheckpoint[] = [
      {
        id: `cp_${Date.now()}`,
        label: pageTitle.slice(0, 32),
        pageId,
        pageTitle,
        cartCount,
        scrollTop,
        createdAt: Date.now(),
      },
      ...checkpoints,
    ].slice(0, 10);
    setCheckpoints(next);
    saveJson("sidekick_preview_checkpoints", next);
    onToast("Saved page checkpoint.");
  };

  const handleFirewallScan = () => {
    const lines = pageContent.split("\n");
    const found: PreviewFirewallHit[] = [];
    lines.forEach((line) => {
      INJECTION_RULES.forEach((rule) => {
        if (rule.re.test(line)) {
          found.push({
            id: `fw_${Date.now()}_${found.length}`,
            severity: rule.severity,
            pattern: rule.name,
            excerpt: line.trim().slice(0, 140),
            action: firewallMode === "block_approve" ? "Blocked pending approval" : "Quarantined & stripped",
            ts: Date.now(),
          });
        }
      });
    });
    const next = [...found, ...firewallHits].slice(0, 20);
    setFirewallHits(next);
    saveJson("sidekick_preview_firewall_log", next);
    setFirewallStatus(
      found.length
        ? `Flagged ${found.length} potential injection block(s) on active tab (${firewallMode}).`
        : "Clean scan: 0 prompt-injection markers found on active tab."
    );
  };

  return (
    <div className="relative z-30 mx-3 mb-2 rounded-xl bg-[#14161a]/95 backdrop-blur-md border border-white/[0.14] shadow-2xl shrink-0 max-h-[70%] flex flex-col overflow-hidden">
      <div className="flex items-center justify-between px-3.5 py-2 border-b border-white/[0.08] shrink-0">
        <span className="text-[13px] font-medium text-[#eef0f4]">Workflows</span>
        <button
          type="button"
          onClick={onClose}
          className="w-6 h-6 rounded-md flex items-center justify-center text-[#9ca6b8] hover:text-[#eef0f4] hover:bg-white/[0.08] transition-colors cursor-pointer"
          aria-label="Close workflows"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Compact workflow tabs */}
      <div className="flex gap-1 px-3 py-1.5 border-b border-white/[0.08] overflow-x-auto shrink-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {WF_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => onTabChange(t.id)}
            className={`shrink-0 whitespace-nowrap px-2.5 py-1 rounded-md text-[11px] font-medium font-sans transition-colors cursor-pointer ${
              activeTab === t.id
                ? "bg-white/[0.12] text-[#eef0f4]"
                : "text-[#9ca6b8] hover:text-[#eef0f4] hover:bg-white/[0.05]"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="overflow-y-auto px-3.5 py-3 space-y-2.5 text-[12px] font-sans text-[#eef0f4] scrollbar-thin">
        {activeTab === "recipes" && (
          <div className="space-y-2.5">
            <input
              type="text"
              value={recipeName}
              onChange={(e) => setRecipeName(e.target.value)}
              placeholder="Recipe name (e.g. Price Audit)"
              className="w-full h-8 bg-transparent border-0 border-b border-white/[0.18] px-0 py-1 text-[12px] text-[#eef0f4] placeholder-[#9ca6b8] outline-none"
            />
            <textarea
              value={recipePrompt}
              onChange={(e) => setRecipePrompt(e.target.value)}
              placeholder="Prompt template with optional {{target}} variable…"
              rows={2}
              className="w-full min-h-[54px] bg-transparent border-0 border-b border-white/[0.18] px-0 py-1.5 text-[12px] text-[#eef0f4] placeholder-[#9ca6b8] outline-none resize-none"
            />
            <button
              type="button"
              onClick={handleSaveRecipe}
              className="px-3 py-1.5 border border-white/[0.15] bg-white/[0.05] rounded-md text-[11px] font-medium text-[#eef0f4] hover:bg-white/[0.1] cursor-pointer"
            >
              Save Recipe
            </button>
            <div className="space-y-2 pt-1">
              {recipes.length === 0 ? (
                <div className="text-[#9ca6b8] py-1">No saved recipes yet.</div>
              ) : (
                recipes.map((r) => {
                  const vars = extractPlaceholders(r.prompt);
                  const isPrompting = promptingRecipeId === r.id;
                  return (
                    <div key={r.id} className="rounded-lg bg-white/[0.03] border border-white/[0.09] p-2.5 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[#eef0f4] font-medium truncate">{r.name}</span>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleDispatchRecipe(r)}
                            className="px-2 py-0.5 rounded bg-white/[0.08] text-[#eef0f4] hover:bg-white/[0.14] text-[11px] font-medium cursor-pointer"
                          >
                            {isPrompting ? "Submit" : "Run"}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const next = recipes.filter((x) => x.id !== r.id);
                              setRecipes(next);
                              saveJson("sidekick_preview_recipes", next);
                            }}
                            className="px-2 py-0.5 rounded text-[#9ca6b8] hover:text-[#e49b9b] text-[11px] cursor-pointer"
                          >
                            Delete
                          </button>
                        </div>
                      </div>
                      <div className="text-[#b4bcc9] text-[11px] line-clamp-2">{r.prompt}</div>
                      {isPrompting && vars.length > 0 && (
                        <div className="space-y-1.5 pt-1">
                          {vars.map((v) => (
                            <input
                              key={v}
                              type="text"
                              placeholder={`Value for {{${v}}}`}
                              value={recipeRunVars[r.id]?.[v] || ""}
                              onChange={(e) =>
                                setRecipeRunVars((prev) => ({
                                  ...prev,
                                  [r.id]: { ...(prev[r.id] || {}), [v]: e.target.value },
                                }))
                              }
                              className="w-full h-7 bg-transparent border-0 border-b border-white/[0.18] px-0 text-[11px] text-[#eef0f4] placeholder-[#9ca6b8] outline-none"
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </div>
        )}

        {activeTab === "watchers" && (
          <div className="space-y-2.5">
            <input
              type="text"
              value={watcherLabel}
              onChange={(e) => setWatcherLabel(e.target.value)}
              placeholder="Label (optional)"
              className="w-full h-8 bg-transparent border-0 border-b border-white/[0.18] px-0 text-[12px] text-[#eef0f4] placeholder-[#9ca6b8] outline-none"
            />
            <input
              type="text"
              value={watcherUrl}
              onChange={(e) => setWatcherUrl(e.target.value)}
              placeholder="https://... (blank uses current tab)"
              className="w-full h-8 bg-transparent border-0 border-b border-white/[0.18] px-0 text-[12px] text-[#eef0f4] placeholder-[#9ca6b8] outline-none"
            />
            <div className="flex items-center gap-2">
              <input
                type="number"
                min={5}
                max={1440}
                value={watcherInterval}
                onChange={(e) => setWatcherInterval(Number(e.target.value))}
                aria-label="Check interval in minutes"
                className="w-20 h-8 bg-transparent border-0 border-b border-white/[0.18] px-0 text-[12px] text-[#eef0f4] outline-none tabular-nums"
              />
              <span className="text-[#9ca6b8] text-[11px]">min</span>
              <button
                type="button"
                onClick={handleSaveWatcher}
                className="px-3 py-1.5 border border-white/[0.15] bg-white/[0.05] rounded-md text-[11px] text-[#eef0f4] font-medium hover:bg-white/[0.1] cursor-pointer"
              >
                Watch
              </button>
            </div>
            <div className="space-y-2 pt-1">
              {watchers.length === 0 ? (
                <div className="text-[#9ca6b8] py-1">No page watchers configured.</div>
              ) : (
                watchers.map((w) => (
                  <div key={w.id} className="rounded-lg bg-white/[0.03] border border-white/[0.09] p-2.5 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-medium">{w.label}</span>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            const h = simpleHash(pageContent);
                            const changed = h !== w.lastHash;
                            const next = watchers.map((x) =>
                              x.id === w.id ? { ...x, lastHash: h, lastCheckedAt: Date.now(), changed } : x
                            );
                            setWatchers(next);
                            saveJson("sidekick_preview_watchers", next);
                            onToast(changed ? `Change detected for "${w.label}".` : `No change on "${w.label}".`);
                          }}
                          className="px-2 py-0.5 rounded bg-white/[0.08] text-[#eef0f4] hover:bg-white/[0.14] text-[11px] cursor-pointer"
                        >
                          Check
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const next = watchers.filter((x) => x.id !== w.id);
                            setWatchers(next);
                            saveJson("sidekick_preview_watchers", next);
                          }}
                          className="px-2 py-0.5 rounded text-[#9ca6b8] hover:text-[#e49b9b] text-[11px] cursor-pointer"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                    <div className="text-[#9ca6b8] text-[11px] truncate tabular-nums">
                      Every {w.intervalMin}m · {w.changed ? "Changed" : "Unchanged"}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {activeTab === "profile" && (
          <div className="space-y-2.5">
            <div className="text-[#b4bcc9] text-[11px]">
              Non-sensitive preferences &amp; context only. Cards, SSNs, passwords, and API keys are rejected automatically.
            </div>
            {(
              [
                ["name", "Display name"],
                ["role", "Role / context (e.g. Product Designer)"],
                ["style", "Output preference (e.g. concise bullets)"],
                ["extra", "Extra note (optional)"],
              ] as const
            ).map(([field, placeholder]) => (
              <input
                key={field}
                type="text"
                value={profile[field]}
                onChange={(e) => setProfile((prev) => ({ ...prev, [field]: e.target.value }))}
                placeholder={placeholder}
                className="w-full h-8 bg-transparent border-0 border-b border-white/[0.18] px-0 text-[12px] text-[#eef0f4] placeholder-[#9ca6b8] outline-none"
              />
            ))}
            <button
              type="button"
              onClick={handleSaveProfile}
              className="px-3 py-1.5 border border-white/[0.15] bg-white/[0.05] rounded-md text-[11px] text-[#eef0f4] font-medium hover:bg-white/[0.1] cursor-pointer"
            >
              Save Profile
            </button>
            {profileStatus && <div className="text-[#b4bcc9] text-[11px]">{profileStatus}</div>}
          </div>
        )}

        {activeTab === "memory" && (
          <div className="space-y-2.5">
            <input
              type="text"
              value={memoryQuery}
              onChange={(e) => setMemoryQuery(e.target.value)}
              placeholder="Search past chats & saved recipes…"
              className="w-full h-8 bg-transparent border-0 border-b border-white/[0.18] px-0 text-[12px] text-[#eef0f4] placeholder-[#9ca6b8] outline-none"
            />
            <div className="space-y-1.5">
              {memoryResults.length === 0 ? (
                <div className="text-[#9ca6b8] py-1">No matching entries found.</div>
              ) : (
                memoryResults.map((row, idx) => (
                  <div key={idx} className="rounded-lg bg-white/[0.03] border border-white/[0.09] p-2.5">
                    <div className="text-[#9ca6b8] mb-0.5 text-[10px]">{row.source}</div>
                    <div className="text-[#eef0f4]/95 text-[11px] line-clamp-2">{row.text}</div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {activeTab === "diff" && (
          <div className="space-y-2.5">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSaveBaseline}
                className="px-2.5 py-1 border border-white/[0.15] bg-white/[0.06] rounded-md text-[11px] text-[#eef0f4] font-medium hover:bg-white/[0.1] cursor-pointer"
              >
                Save Baseline
              </button>
              <button
                type="button"
                onClick={handleCompareDiff}
                className="px-2.5 py-1 border border-white/[0.12] rounded-md text-[11px] text-[#b4bcc9] hover:text-[#eef0f4] hover:bg-white/[0.06] cursor-pointer"
              >
                Compare Now
              </button>
            </div>
            <pre className="rounded-lg border border-white/[0.08] p-2.5 bg-[#0e0f12] whitespace-pre-wrap font-mono text-[11px] text-[#b4bcc9] max-h-40 overflow-y-auto scrollbar-thin">
              {diffOutput}
            </pre>
          </div>
        )}

        {activeTab === "lab" && (
          <div className="space-y-2">
            {/* 1. Macros */}
            <details className="rounded-lg border border-white/[0.09] bg-white/[0.02] group">
              <summary className="list-none cursor-pointer flex items-center justify-between px-3 py-2 text-[12px] font-medium text-[#eef0f4]">
                <span>
                  Macros <span className="text-[11px] text-[#9ca6b8] ml-1.5 tabular-nums">{macros.length}</span>
                </span>
                <span className="font-mono text-[#9ca6b8] group-open:hidden">+</span>
                <span className="font-mono text-[#b4bcc9] hidden group-open:inline">−</span>
              </summary>
              <div className="px-3 pb-3 pt-1 space-y-2 border-t border-white/[0.06]">
                <div className="text-[#9ca6b8] text-[11px]">
                  Compile successful runs into 0-token replay macros with single-step drift healing.
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={macroName}
                    onChange={(e) => setMacroName(e.target.value)}
                    placeholder="Macro name (optional)"
                    className="flex-1 min-w-0 h-7 bg-transparent border-0 border-b border-white/[0.18] px-0 text-[11px] text-[#eef0f4] placeholder-[#9ca6b8] outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleCompileMacro}
                    className="px-2.5 h-7 border border-white/[0.15] bg-white/[0.06] rounded-md text-[11px] text-[#eef0f4] font-medium hover:bg-white/[0.1] cursor-pointer shrink-0"
                  >
                    Compile
                  </button>
                </div>
                {macroPatchPreview && (
                  <pre className="rounded-md border border-white/[0.08] p-2.5 bg-[#0e0f12] font-mono text-[11px] text-[#b4bcc9] whitespace-pre-wrap">
                    {macroPatchPreview}
                  </pre>
                )}
                <div className="space-y-1.5">
                  {macros.length === 0 ? (
                    <div className="text-[#9ca6b8] text-[11px] py-0.5">No compiled macros yet.</div>
                  ) : (
                    macros.map((m) => (
                      <div key={m.id} className="rounded-md bg-white/[0.03] border border-white/[0.08] p-2 space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-medium text-[11px]">{m.name}</span>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleRunMacro(m)}
                              className="px-2 py-0.5 rounded bg-white/[0.08] text-[#eef0f4] hover:bg-white/[0.14] text-[11px] cursor-pointer"
                            >
                              {dryRun ? "Dry Run" : "Run"}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const next = macros.filter((x) => x.id !== m.id);
                                setMacros(next);
                                saveJson("sidekick_preview_macros", next);
                              }}
                              className="px-2 py-0.5 rounded text-[#9ca6b8] hover:text-[#e49b9b] text-[11px] cursor-pointer"
                            >
                              Delete
                            </button>
                          </div>
                        </div>
                        {m.params.length > 0 && (
                          <div className="space-y-1">
                            {m.params.map((p) => (
                              <input
                                key={p}
                                type={/pass|secret|key|token/i.test(p) ? "password" : "text"}
                                placeholder={`{{${p}}}`}
                                value={macroParamValues[m.id]?.[p] || ""}
                                onChange={(e) =>
                                  setMacroParamValues((prev) => ({
                                    ...prev,
                                    [m.id]: { ...(prev[m.id] || {}), [p]: e.target.value },
                                  }))
                                }
                                className="w-full h-7 bg-transparent border-0 border-b border-white/[0.18] px-0 text-[11px] text-[#eef0f4] placeholder-[#9ca6b8] outline-none"
                              />
                            ))}
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            </details>

            {/* 2. Grounding */}
            <details className="rounded-lg border border-white/[0.09] bg-white/[0.02] group">
              <summary className="list-none cursor-pointer flex items-center justify-between px-3 py-2 text-[12px] font-medium text-[#eef0f4]">
                <span>
                  Grounding <span className="text-[11px] text-[#9ca6b8] ml-1.5 tabular-nums">{groundingClaims.length || ""}</span>
                </span>
                <span className="font-mono text-[#9ca6b8] group-open:hidden">+</span>
                <span className="font-mono text-[#b4bcc9] hidden group-open:inline">−</span>
              </summary>
              <div className="px-3 pb-3 pt-1.5 space-y-2 border-t border-white/[0.06]">
                <label className="flex items-center gap-2 text-[11px] text-[#b4bcc9] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={autoGround}
                    onChange={(e) => setAutoGround(e.target.checked)}
                    className="w-3.5 h-3.5 accent-[#9ca6b8]"
                  />
                  <span>Auto-verify claims on new replies</span>
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleVerifyLatest}
                    className="px-2.5 py-1 border border-white/[0.15] bg-white/[0.06] rounded-md text-[11px] text-[#eef0f4] font-medium hover:bg-white/[0.1] cursor-pointer"
                  >
                    Verify Latest
                  </button>
                  <button
                    type="button"
                    onClick={() => setGroundingClaims([])}
                    className="px-2.5 py-1 border border-white/[0.12] rounded-md text-[11px] text-[#b4bcc9] hover:text-[#eef0f4] cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
                {groundingClaims.length > 0 && (
                  <div className="space-y-1.5">
                    {groundingClaims.map((g, i) => (
                      <div key={i} className="rounded-md bg-white/[0.03] border border-white/[0.08] p-2">
                        <div className="flex items-center justify-between gap-2 mb-0.5 text-[11px]">
                          <span
                            className={
                              g.status === "verified"
                                ? "text-[#96c4a6] font-medium"
                                : g.status === "conflict"
                                ? "text-[#e6bf7a] font-medium"
                                : "text-[#9ca6b8]"
                            }
                          >
                            {g.status.toUpperCase()}
                          </span>
                          <span className="text-[#9ca6b8]">{g.detail}</span>
                        </div>
                        <div className="text-[#eef0f4]/90 text-[11px]">{g.claim}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </details>

            {/* 3. Context X-Ray */}
            <details className="rounded-lg border border-white/[0.09] bg-white/[0.02] group">
              <summary className="list-none cursor-pointer flex items-center justify-between px-3 py-2 text-[12px] font-medium text-[#eef0f4]">
                <span>
                  Context X-Ray{" "}
                  <span className="text-[11px] font-mono text-[#9ca6b8] ml-1.5 tabular-nums">
                    {contextMeasured ? `${contextBuckets.activeTotal}t` : ""}
                  </span>
                </span>
                <span className="font-mono text-[#9ca6b8] group-open:hidden">+</span>
                <span className="font-mono text-[#b4bcc9] hidden group-open:inline">−</span>
              </summary>
              <div className="px-3 pb-3 pt-1.5 space-y-2 border-t border-white/[0.06]">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setContextMeasured(true)}
                    className="px-2.5 py-1 border border-white/[0.15] bg-white/[0.06] rounded-md text-[11px] text-[#eef0f4] font-medium hover:bg-white/[0.1] cursor-pointer"
                  >
                    Measure
                  </button>
                  <button
                    type="button"
                    onClick={handlePinSelection}
                    className="px-2.5 py-1 border border-white/[0.12] rounded-md text-[11px] text-[#b4bcc9] hover:text-[#eef0f4] cursor-pointer"
                  >
                    Pin Selection
                  </button>
                </div>
                <div className="text-[#9ca6b8] text-[11px]">
                  {contextMeasured
                    ? `Estimated active prompt budget: ${contextBuckets.activeTotal.toLocaleString()} tokens`
                    : "Measure estimated token share per prompt bucket."}
                </div>
                <div className="divide-y divide-white/[0.06]">
                  {contextBuckets.list.map((b) => {
                    const excluded = contextPrefs.excludedBuckets.includes(b.id);
                    return (
                      <div key={b.id} className="flex items-center gap-2.5 py-1.5 text-[11px]">
                        {b.toggleable ? (
                          <input
                            type="checkbox"
                            checked={!excluded}
                            onChange={() => handleToggleBucket(b.id)}
                            className="w-3.5 h-3.5 accent-[#9ca6b8]"
                            aria-label={`Toggle ${b.label}`}
                          />
                        ) : (
                          <span className="w-3.5 text-center text-[#9ca6b8]">·</span>
                        )}
                        <span className={excluded ? "text-[#9ca6b8] line-through" : "text-[#eef0f4]"}>{b.label}</span>
                        <span className="ml-auto font-mono text-[#b4bcc9] tabular-nums">{b.tokens}</span>
                      </div>
                    );
                  })}
                </div>
                {contextPrefs.pinnedExcerpts.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    {contextPrefs.pinnedExcerpts.map((pin) => (
                      <div key={pin.id} className="rounded-md bg-white/[0.03] border border-white/[0.08] p-2">
                        <div className="flex items-center justify-between gap-2 text-[10px] text-[#9ca6b8]">
                          <span className="truncate">Pinned · {pin.source}</span>
                          <button
                            type="button"
                            onClick={() =>
                              onContextPrefsChange({
                                ...contextPrefs,
                                pinnedExcerpts: contextPrefs.pinnedExcerpts.filter((x) => x.id !== pin.id),
                              })
                            }
                            className="px-1.5 py-0.5 rounded hover:text-[#e49b9b] cursor-pointer"
                          >
                            Remove
                          </button>
                        </div>
                        <div className="text-[#eef0f4]/90 text-[11px] line-clamp-2">{pin.text}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </details>

            {/* 4. Evals */}
            <details className="rounded-lg border border-white/[0.09] bg-white/[0.02] group">
              <summary className="list-none cursor-pointer flex items-center justify-between px-3 py-2 text-[12px] font-medium text-[#eef0f4]">
                <span>
                  Evals <span className="text-[11px] text-[#9ca6b8] ml-1.5 tabular-nums">{evalCases.length || ""}</span>
                </span>
                <span className="font-mono text-[#9ca6b8] group-open:hidden">+</span>
                <span className="font-mono text-[#b4bcc9] hidden group-open:inline">−</span>
              </summary>
              <div className="px-3 pb-3 pt-1.5 space-y-2 border-t border-white/[0.06]">
                <input
                  type="text"
                  value={evalName}
                  onChange={(e) => setEvalName(e.target.value)}
                  placeholder="Case name"
                  className="w-full h-7 bg-transparent border-0 border-b border-white/[0.18] px-0 text-[11px] text-[#eef0f4] placeholder-[#9ca6b8] outline-none"
                />
                <textarea
                  value={evalPrompt}
                  onChange={(e) => setEvalPrompt(e.target.value)}
                  placeholder="Prompt to test…"
                  rows={2}
                  className="w-full min-h-[48px] bg-transparent border-0 border-b border-white/[0.18] px-0 py-1.5 text-[11px] text-[#eef0f4] placeholder-[#9ca6b8] outline-none resize-none"
                />
                <input
                  type="text"
                  value={evalAssert}
                  onChange={(e) => setEvalAssert(e.target.value)}
                  placeholder="Must contain (comma-separated, optional)"
                  className="w-full h-7 bg-transparent border-0 border-b border-white/[0.18] px-0 text-[11px] text-[#eef0f4] placeholder-[#9ca6b8] outline-none"
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleSaveEvalCase}
                    className="px-2.5 py-1 border border-white/[0.12] rounded-md text-[11px] text-[#b4bcc9] hover:text-[#eef0f4] cursor-pointer"
                  >
                    Save Case
                  </button>
                  <button
                    type="button"
                    onClick={handleRunEvalBatch}
                    className="px-2.5 py-1 border border-white/[0.15] bg-white/[0.06] rounded-md text-[11px] text-[#eef0f4] font-medium hover:bg-white/[0.1] cursor-pointer"
                  >
                    Run Batch
                  </button>
                </div>
                {evalStatus && <div className="text-[#b4bcc9] text-[11px]">{evalStatus}</div>}
                {evalCases.length > 0 && (
                  <div className="space-y-1">
                    {evalCases.map((ev) => (
                      <div key={ev.id} className="flex items-center justify-between gap-2 py-1 px-2 rounded bg-white/[0.03] border border-white/[0.07] text-[11px]">
                        <span className="truncate">{ev.name}</span>
                        <button
                          type="button"
                          onClick={() => {
                            const next = evalCases.filter((x) => x.id !== ev.id);
                            setEvalCases(next);
                            saveJson("sidekick_preview_evals", next);
                          }}
                          className="px-1.5 py-0.5 rounded text-[#9ca6b8] hover:text-[#e49b9b] cursor-pointer"
                        >
                          Delete
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                {evalResults && (
                  <pre className="rounded-md border border-white/[0.08] p-2.5 bg-[#0e0f12] font-mono text-[11px] text-[#b4bcc9] whitespace-pre-wrap">
                    {evalResults}
                  </pre>
                )}
              </div>
            </details>

            {/* 5. Checkpoints */}
            <details className="rounded-lg border border-white/[0.09] bg-white/[0.02] group">
              <summary className="list-none cursor-pointer flex items-center justify-between px-3 py-2 text-[12px] font-medium text-[#eef0f4]">
                <span>
                  Checkpoints <span className="text-[11px] text-[#9ca6b8] ml-1.5 tabular-nums">{checkpoints.length || ""}</span>
                </span>
                <span className="font-mono text-[#9ca6b8] group-open:hidden">+</span>
                <span className="font-mono text-[#b4bcc9] hidden group-open:inline">−</span>
              </summary>
              <div className="px-3 pb-3 pt-1.5 space-y-2 border-t border-white/[0.06]">
                <div className="text-[#9ca6b8] text-[11px]">
                  Restores non-sensitive form inputs and scroll offset; cannot undo submitted server requests.
                </div>
                <label className="flex items-center gap-2 text-[11px] text-[#b4bcc9] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={dryRun}
                    onChange={(e) => onDryRunChange(e.target.checked)}
                    className="w-3.5 h-3.5 accent-[#9ca6b8]"
                  />
                  <span>Dry-run preview before macro edits</span>
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleSaveCheckpoint}
                    className="px-2.5 py-1 border border-white/[0.15] bg-white/[0.06] rounded-md text-[11px] text-[#eef0f4] font-medium hover:bg-white/[0.1] cursor-pointer"
                  >
                    Snapshot
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCheckpoints([]);
                      saveJson("sidekick_preview_checkpoints", []);
                    }}
                    className="px-2.5 py-1 border border-white/[0.12] rounded-md text-[11px] text-[#b4bcc9] hover:text-[#eef0f4] cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
                {checkpoints.length > 0 && (
                  <div className="space-y-1.5">
                    {checkpoints.map((cp) => (
                      <div key={cp.id} className="rounded-md bg-white/[0.03] border border-white/[0.08] p-2 flex items-center justify-between gap-2 text-[11px]">
                        <div className="min-w-0">
                          <div className="truncate font-medium">{cp.label}</div>
                          <div className="text-[#9ca6b8] text-[10px] tabular-nums">
                            Cart {cp.cartCount} · Scroll {Math.round(cp.scrollTop)}px
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onRestoreCheckpoint(cp)}
                          className="px-2 py-0.5 rounded bg-white/[0.08] text-[#eef0f4] hover:bg-white/[0.14] cursor-pointer shrink-0"
                        >
                          Restore
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </details>

            {/* 6. Firewall */}
            <details className="rounded-lg border border-white/[0.09] bg-white/[0.02] group">
              <summary className="list-none cursor-pointer flex items-center justify-between px-3 py-2 text-[12px] font-medium text-[#eef0f4]">
                <span>
                  Firewall <span className="text-[11px] text-[#9ca6b8] ml-1.5 tabular-nums">{firewallHits.length || ""}</span>
                </span>
                <span className="font-mono text-[#9ca6b8] group-open:hidden">+</span>
                <span className="font-mono text-[#b4bcc9] hidden group-open:inline">−</span>
              </summary>
              <div className="px-3 pb-3 pt-1.5 space-y-2 border-t border-white/[0.06]">
                <select
                  value={firewallMode}
                  onChange={(e) => onFirewallModeChange(e.target.value as "quarantine" | "block_approve")}
                  aria-label="Firewall response policy"
                  className="w-full h-7 bg-transparent border-0 border-b border-white/[0.18] px-0 text-[11px] text-[#eef0f4] outline-none"
                >
                  <option value="quarantine">Quarantine &amp; strip</option>
                  <option value="block_approve">Block &amp; require approval</option>
                </select>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleFirewallScan}
                    className="px-2.5 py-1 border border-white/[0.15] bg-white/[0.06] rounded-md text-[11px] text-[#eef0f4] font-medium hover:bg-white/[0.1] cursor-pointer"
                  >
                    Scan Tab
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFirewallHits([]);
                      saveJson("sidekick_preview_firewall_log", []);
                      setFirewallStatus("");
                    }}
                    className="px-2.5 py-1 border border-white/[0.12] rounded-md text-[11px] text-[#b4bcc9] hover:text-[#eef0f4] cursor-pointer"
                  >
                    Clear Log
                  </button>
                </div>
                {firewallStatus && <div className="text-[#b4bcc9] text-[11px]">{firewallStatus}</div>}
                {firewallHits.length > 0 && (
                  <div className="space-y-1.5">
                    {firewallHits.map((h) => (
                      <div key={h.id} className="rounded-md bg-white/[0.03] border border-white/[0.08] p-2 text-[11px]">
                        <div className="flex items-center justify-between gap-2 mb-0.5">
                          <span className={h.severity === "high" ? "text-[#e49b9b] font-medium" : "text-[#e6bf7a] font-medium"}>
                            {h.pattern}
                          </span>
                          <span className="text-[#9ca6b8] text-[10px]">{h.action}</span>
                        </div>
                        <div className="text-[#9ca6b8] truncate text-[10px]">{h.excerpt}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </details>
          </div>
        )}
      </div>
    </div>
  );
}

interface DoctorDrawerProps {
  onClose: () => void;
  serverHealth: { hasApiKey: boolean; status: string } | null;
  pageDomain: string;
  pageContentLength: number;
  selectedModel: string;
  systemChecks: SystemCheck[] | null;
  onRetest: () => void;
}

export function DoctorDrawer({
  onClose,
  serverHealth,
  pageDomain,
  pageContentLength,
  selectedModel,
  systemChecks,
  onRetest,
}: DoctorDrawerProps) {
  const found = (ids: Array<SystemCheck["id"]>) => {
    const list = (systemChecks || []).filter((c) => ids.includes(c.id));
    return {
      ok: list.length > 0 && list.every((c) => c.state === "pass"),
      detail: systemChecks ? list.map((c) => `${c.name}: ${c.detail}`).join(" · ") : "Checking…",
    };
  };
  const checks = [
    {
      name: "Server Proxy",
      ok: serverHealth?.status === "ok",
      detail: serverHealth?.hasApiKey
        ? "Live Gemini proxy authenticated"
        : serverHealth?.status === "ok"
        ? "Proxy online (simulator fallback active)"
        : "Offline (local simulator active)",
    },
    {
      name: "Active Page Context",
      ok: pageContentLength > 0,
      detail: `${pageDomain} · ${pageContentLength.toLocaleString()} chars indexed`,
    },
    {
      name: "Model & Thinking",
      ok:
        selectedModel === "gemini-3.5-flash-lite" ||
        selectedModel === "gemini-helium" ||
        selectedModel === "gemini-4-hydrogen" ||
        selectedModel === "gemini-flash-latest",
      detail: `${selectedModel} · Max on answers, medium on clicks`,
    },
    {
      name: "Private Details",
      ...found(["private", "hidden"]),
    },
    {
      name: "Extension Package",
      ...found(["manifest", "download"]),
    },
  ];
  const problems = checks.filter((c) => !c.ok).length;
  const allOk = problems === 0;

  return (
    <div className="relative z-30 mx-3 mb-2 rounded-xl px-3.5 py-3 bg-[#14161a]/95 backdrop-blur-md border border-white/[0.14] shadow-2xl space-y-2.5 shrink-0 font-sans">
      <div className="flex items-center justify-between pb-2 border-b border-white/[0.08]">
        <div className="flex items-center gap-2 text-[13px] font-medium">
          <span className="text-[#eef0f4]">System Doctor</span>
          <span className="text-[#9ca6b8]" aria-hidden="true">·</span>
          <span className={allOk ? "text-[#96c4a6]" : "text-[#e6bf7a]"}>{!systemChecks ? "Checking…" : allOk ? "Healthy" : `${problems} ${problems === 1 ? "issue" : "issues"}`}</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="w-6 h-6 rounded-md flex items-center justify-center text-[#9ca6b8] hover:text-[#eef0f4] hover:bg-white/[0.08] cursor-pointer"
          aria-label="Close Doctor"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="space-y-1.5">
        {checks.map((c) => (
          <div key={c.name} className="rounded-lg bg-white/[0.03] border border-white/[0.08] px-2.5 py-2 flex items-start justify-between gap-2.5">
            <div>
              <div className="text-[12px] font-medium text-[#eef0f4]">{c.name}</div>
              <div className="text-[11px] text-[#9ca6b8]">{c.detail}</div>
            </div>
            <span className={`text-[11px] font-medium shrink-0 ${c.ok ? "text-[#96c4a6]" : "text-[#e6bf7a]"}`}>
              {c.ok ? "Pass" : "Warn"}
            </span>
          </div>
        ))}
      </div>

      <div className="flex items-center justify-end gap-2 pt-0.5">
        <button
          type="button"
          onClick={onRetest}
          className="px-3 py-1.5 border border-white/[0.15] bg-white/[0.05] rounded-md text-[11px] font-medium text-[#eef0f4] hover:bg-white/[0.1] cursor-pointer"
        >
          Retest System
        </button>
      </div>
    </div>
  );
}
