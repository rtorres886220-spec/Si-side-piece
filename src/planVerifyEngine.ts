/**
 * Sidekick Shared Deterministic Plan-Execute-Verify Engine
 *
 * Single source of truth consumed identically by:
 *   - Live Chrome Extension (bundled into public/agents/pipeline.bundle.js)
 *   - Express Server Proxy (server.ts)
 *   - Web Preview Simulator & Live Preview Loop (src/App.tsx)
 *
 * Enforces every check in deterministic code rather than trusting model prompts:
 *   1. Upfront plan ledger creation & lock (original user steps cannot be silently deleted)
 *   2. Per-step grounded precondition checks (dependencies, URL/page, required user info, target ambiguity)
 *   3. Automatic stop-and-ask pause trigger (missing info, ambiguous target, missing precondition, 2x failure)
 *   4. Unified post-action outcome evaluation across every action type (including fallbacks, Enter, nav, approvals)
 *   5. Completion audit gate (blocks premature FINISH; emits explicit "Could not confirm" report when exhausted)
 *   6. Grounding issue extraction helper compatible with both issuesDetected and issues contracts
 */

export type PlanStepStatus =
  | "pending"
  | "checking"
  | "in_progress"
  | "verified"
  | "failed"
  | "unconfirmed"
  | "needs_user";

export type PauseReasonCode =
  | "missing_user_info"
  | "ambiguous_target"
  | "precondition_missing"
  | "verify_failed_twice"
  | "approval_required"
  | "model_ask";

export type PostconditionType =
  | "url_changed"
  | "navigation"
  | "text_value"
  | "checkbox_state"
  | "radio_checked"
  | "dropdown_selected"
  | "expand_collapse"
  | "scroll_changed"
  | "dom_mutated"
  | "element_present"
  | "modal_opened"
  | "evidence_captured"
  | "state_changed"
  | "any_mutation";

export interface StepPrecondition {
  urlIncludes?: string;
  requiredElementHint?: string;
  requiredUserInfo?: string;
  expectedPageText?: string;
  requireUnambiguousTarget?: boolean;
}

export interface StepPostcondition {
  type: PostconditionType;
  expectedUrlIncludes?: string;
  expectedValue?: string;
  expectedLabel?: string;
  expectedChecked?: boolean;
  expectedExpanded?: boolean;
  expectedText?: string;
  expectedDirection?: "up" | "down" | "top" | "bottom";
  minScrollDelta?: number;
  description?: string;
}

export interface PlanStep {
  id: string;
  index: number;
  description: string;
  dependsOn: string[];
  precondition: StepPrecondition;
  expectedPostcondition: StepPostcondition;
  requiresUserInfo: boolean;
  isSubStep: boolean;
  locked: boolean;
  status: PlanStepStatus;
  attempts: number;
  maxAttempts: number;
  evidence: string;
  verificationReason: string;
  failureType: string | null;
  verifiedAt: number | null;
}

export interface PendingQuestion {
  question: string;
  reasonCode: PauseReasonCode;
  options: string[];
  stepId: string | null;
  askedAt: number;
}

export interface UserClarification {
  stepId: string | null;
  question: string;
  answer: string;
  skipped: boolean;
  timestamp: number;
}

export interface PlanLedger {
  objective: string;
  createdAt: number;
  steps: PlanStep[];
  activeStepId: string | null;
  pendingQuestion: PendingQuestion | null;
  userClarifications: UserClarification[];
  finishRejections: number;
}

export interface PreconditionResult {
  ok: boolean;
  shouldPause: boolean;
  reasonCode?: PauseReasonCode;
  reason?: string;
  question?: string;
  options?: string[];
  ambiguousCandidates?: Array<{ id: string; label: string }>;
}

export interface VerificationInput {
  actionType: string;
  expectedPostcondition?: StepPostcondition | null;
  expectedText?: string;
  expectedOption?: string;
  expectedDirection?: string;
  preState?: {
    url?: string;
    scrollX?: number;
    scrollY?: number;
    mutationVersion?: number;
    elementsCount?: number;
    openModalCount?: number;
    inputValue?: string;
    selectedValue?: string;
    selectedLabel?: string;
    cartCount?: number;
    elementState?: { disabled?: boolean; checked?: boolean; expanded?: boolean; text?: string } | null;
    navEpoch?: number;
    title?: string;
  } | null;
  postState?: {
    url?: string;
    scrollX?: number;
    scrollY?: number;
    mutationVersion?: number;
    elementsCount?: number;
    openModalCount?: number;
    inputValue?: string;
    selectedValue?: string;
    selectedLabel?: string;
    cartCount?: number;
    elementState?: { disabled?: boolean; checked?: boolean; expanded?: boolean; text?: string } | null;
    navEpoch?: number;
    title?: string;
    pageText?: string;
    atScrollBoundary?: boolean;
  } | null;
  contentVerifyResult?: {
    success?: boolean;
    outcome?: string;
    reason?: string;
    isIntercepted?: boolean;
    interceptedBy?: string;
    blocked?: boolean;
    value?: string;
    selectedValue?: string;
    selectedLabel?: string;
    /** What kind of text box was read: "box", "rich", "tag" or "picker". */
    kind?: string;
    /** Why nothing could be typed. */
    typeError?: string;
  } | null;
  usedFallback?: boolean;
  pressEnter?: boolean;
  evidenceNote?: string;
}

export interface VerificationResult {
  verified: boolean;
  outcome: string;
  reason: string;
  evidence: string;
  failureType: string | null;
  isBoundary?: boolean;
  isHelperAction?: boolean;
  satisfiesExpectedPostcondition?: boolean;
}

export interface CompletionAudit {
  canFinish: boolean;
  allRequestedVerified: boolean;
  verifiedSteps: Array<{ id: string; index: number; description: string; evidence: string }>;
  unconfirmedSteps: Array<{ id: string; index: number; description: string; status: PlanStepStatus; reason: string }>;
  pendingActionableSteps: Array<{ id: string; index: number; description: string; attempts: number }>;
  rejectionReason: string | null;
  unconfirmedSummaryText: string;
}

export interface DomElementLite {
  id?: string;
  tag?: string;
  type?: string;
  role?: string;
  text?: string;
  label?: string;
  ariaLabel?: string;
  placeholder?: string;
  name?: string;
  idAttr?: string;
  disabled?: boolean;
  visible?: boolean;
  value?: string;
  checked?: boolean;
  options?: Array<{ value?: string; text?: string; label?: string }>;
}

const MAX_ATTEMPTS_PER_STEP = 2;
const MAX_FINISH_REJECTIONS = 1;

/**
 * Is the typed text what the box now holds? The whole value counts, so text added to leftover text is a mismatch.
 * Sites may re-format it: "4155550132" becoming "(415) 555-0132" is fine.
 */
export function typedTextMatches(actual: string, expected: string, kind = ""): boolean {
  const tidy = (s: string) => s.replace(/[\u00a0\u200b\ufeff]/g, " ").replace(/\s+/g, " ").trim();
  const a = tidy(actual);
  const e = tidy(expected);
  if (kind === "tag" || kind === "picker") return true; // the page script checked these itself
  if (!e) return a === "";
  if (a === e) return true;
  if (kind === "rich") return a.includes(e);
  const bare = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
  if (bare(e) && bare(a) === bare(e)) return true;
  const digits = (s: string) => s.replace(/\D/g, "");
  if (digits(e).length >= 7 && !/\p{L}/u.test(a + e) && (digits(a).endsWith(digits(e)) || (digits(a).length >= 7 && digits(e).endsWith(digits(a))))) return true;
  return /^[-+]?[\d.,\s]+$/.test(e) && a !== "" && Number(a.replace(/,/g, "")) === Number(e.replace(/[,\s]/g, ""));
}

const MULTI_STEP_CUE_RE =
  /\b(then|and then|after that|afterwards|next|finally|both|first|second|third|steps?|each|every|all of|fill out|complete|check out|checkout|sign up|register|submit|compare|find .+ and|search .+ and|open .+ and|go to .+ and|scroll .+ and|click .+ and|type .+ and|select .+ and)\b/i;

const GREETING_ONLY_RE = /^(hi|hello|hey|yo|sup|thanks|thank you|ok|okay|cool|great|good morning|good afternoon|good evening)[!.?\s]*$/i;

function norm(s: unknown): string {
  return String(s || "").trim().toLowerCase().replace(/\s+/g, " ");
}

function inferPostconditionFromText(text: string): StepPostcondition {
  const lower = norm(text);
  if (/\b(navigate|go to|open url|visit|back|forward|reload|refresh)\b/.test(lower)) {
    return { type: "navigation", description: "URL or page navigation confirmed" };
  }
  if (/\b(scroll)\b/.test(lower)) {
    const dir = /\bup|top\b/.test(lower) ? (/\btop\b/.test(lower) ? "top" : "up") : (/\bbottom\b/.test(lower) ? "bottom" : "down");
    return { type: "scroll_changed", expectedDirection: dir, minScrollDelta: 10, description: `Viewport scrolled ${dir}` };
  }
  if (/\b(select|choose|pick|dropdown)\b/.test(lower)) {
    return { type: "dropdown_selected", description: "Selected dropdown option confirmed" };
  }
  if (/\b(check|uncheck|tick|agree|toggle)\b/.test(lower)) {
    return { type: "checkbox_state", expectedChecked: !/\buncheck\b/.test(lower), description: "Checkbox state confirmed" };
  }
  if (/\b(type|enter|fill|write|input|search for)\b/.test(lower)) {
    return { type: "text_value", description: "Input value readback confirmed" };
  }
  if (/\b(read|verify|check|confirm|find|extract|compare|summarize|list|note|quote|price|fee|detail)\b/.test(lower) && !/\b(click|press|tap|open|submit|add to cart|buy)\b/.test(lower)) {
    return { type: "evidence_captured", description: "Observed page evidence recorded" };
  }
  if (/\b(expand|collapse|accordion|menu|modal|dialog)\b/.test(lower)) {
    return { type: "expand_collapse", description: "Expanded/modal state confirmed" };
  }
  return { type: "dom_mutated", description: "Page state change confirmed" };
}

function inferRequiresUserInfo(text: string): boolean {
  const lower = norm(text);
  // If user literally supplied an explicit quoted value or email/number inline, don't falsely mark missing
  const hasQuotedVal = /["'][^"']{2,}["']/.test(text);
  const hasEmail = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i.test(text);
  const hasPhone = /\b\d{3}[-.\s]?\d{3}[-.\s]?\d{4}\b/.test(text);
  if (/\b(password|otp|mfa|2fa|cvv|card number|credit card|ssn)\b/.test(lower)) return true;
  if (/\b(my email|my phone|my address|my name|my zip|shipping address|billing address)\b/.test(lower)) {
    return !(hasEmail || hasPhone || hasQuotedVal);
  }
  return false;
}

/**
 * Splits a multi-step user request deterministically when model planning is
 * unavailable or used inside the preview simulator.
 */
export function decomposeObjectiveDeterministic(objective: string): PlanStep[] {
  const raw = String(objective || "").trim();
  if (!raw || GREETING_ONLY_RE.test(raw)) return [];

  // Prefer numbered/bulleted lines if present
  const lines = raw
    .split(/\n+/)
    .map((l) => l.replace(/^\s*(?:\d+[.)]|[-*•])\s+/, "").trim())
    .filter((l) => l.length > 2);

  let parts: string[] = [];
  if (lines.length >= 2) {
    parts = lines;
  } else if (MULTI_STEP_CUE_RE.test(raw)) {
    parts = raw
      .split(/\s*(?:,\s*then\s+|\band\s+then\b|;\s*|\bthen\b|\bafter\s+that\b|\bfinally\b|\s+\band\b\s+(?=(?:click|tap|press|type|enter|fill|select|choose|scroll|open|go\s+to|navigate|check|confirm|verify|find|read|summarize|compare|add|submit|buy|order|delete|save|close|hover|drag)\b))/i)
      .map((s) => s.replace(/^[,\s]+|[.,;\s]+$/g, "").trim())
      .filter((s) => s.length > 2);
  }

  if (parts.length === 0) {
    parts = [raw];
  }

  // Cap deterministic decomposition to 8 crisp steps
  parts = parts.slice(0, 8);

  return parts.map((desc, idx) => {
    const id = `step_${idx + 1}`;
    const requiresInfo = inferRequiresUserInfo(desc);
    const post = inferPostconditionFromText(desc);
    return {
      id,
      index: idx + 1,
      description: desc,
      dependsOn: idx > 0 ? [`step_${idx}`] : [],
      precondition: {
        requiredUserInfo: requiresInfo ? `Missing required detail for: "${desc}"` : undefined,
        requireUnambiguousTarget: true,
      },
      expectedPostcondition: post,
      requiresUserInfo: requiresInfo,
      isSubStep: false,
      locked: true,
      status: "pending",
      attempts: 0,
      maxAttempts: MAX_ATTEMPTS_PER_STEP,
      evidence: "",
      verificationReason: "",
      failureType: null,
      verifiedAt: null,
    };
  });
}

export function isMultiStepRequest(objective: string): boolean {
  const raw = String(objective || "").trim();
  if (!raw || GREETING_ONLY_RE.test(raw)) return false;
  if (raw.split(/\n+/).filter((l) => l.trim().length > 2).length >= 2) return true;
  return MULTI_STEP_CUE_RE.test(raw) && decomposeObjectiveDeterministic(raw).length >= 2;
}

/**
 * Normalizes model-proposed plan JSON into a strictly validated locked PlanLedger.
 */
export function createPlanLedger(objective: string, rawSteps?: Array<Partial<PlanStep> & { description?: string }>): PlanLedger {
  const cleanedObjective = String(objective || "").trim();
  let steps: PlanStep[] = [];

  if (Array.isArray(rawSteps) && rawSteps.length > 0) {
    steps = rawSteps
      .filter((s) => s && typeof s.description === "string" && s.description.trim().length > 1)
      .slice(0, 10)
      .map((s, idx) => {
        const id = s.id && typeof s.id === "string" ? s.id : `step_${idx + 1}`;
        const desc = String(s.description).trim();
        const inferredPost = inferPostconditionFromText(desc);
        const post: StepPostcondition =
          s.expectedPostcondition && typeof s.expectedPostcondition === "object" && s.expectedPostcondition.type
            ? { ...inferredPost, ...s.expectedPostcondition }
            : inferredPost;
        const pre: StepPrecondition =
          s.precondition && typeof s.precondition === "object"
            ? { ...s.precondition }
            : { requireUnambiguousTarget: true };
        const reqInfo = Boolean(s.requiresUserInfo || pre.requiredUserInfo || inferRequiresUserInfo(desc));
        if (reqInfo && !pre.requiredUserInfo) {
          pre.requiredUserInfo = `Missing required user detail for: "${desc}"`;
        }
        return {
          id,
          index: idx + 1,
          description: desc,
          dependsOn: Array.isArray(s.dependsOn) && s.dependsOn.length > 0
            ? s.dependsOn.map(String)
            : (idx > 0 ? [`step_${idx}`] : []),
          precondition: pre,
          expectedPostcondition: post,
          requiresUserInfo: reqInfo,
          isSubStep: false,
          locked: true,
          status: "pending",
          attempts: 0,
          maxAttempts: MAX_ATTEMPTS_PER_STEP,
          evidence: "",
          verificationReason: "",
          failureType: null,
          verifiedAt: null,
        };
      });
  }

  if (steps.length === 0) {
    steps = decomposeObjectiveDeterministic(cleanedObjective);
  }

  return {
    objective: cleanedObjective,
    createdAt: Date.now(),
    steps,
    activeStepId: steps[0]?.id || null,
    pendingQuestion: null,
    userClarifications: [],
    finishRejections: 0,
  };
}

/**
 * Allows adding a discovered prerequisite sub-step (e.g. dismiss modal)
 * WITHOUT ever deleting or altering locked original user steps.
 */
export function insertPrerequisiteSubStep(ledger: PlanLedger, beforeStepId: string, description: string, expectedPostcondition?: StepPostcondition): PlanLedger {
  const idx = ledger.steps.findIndex((s) => s.id === beforeStepId);
  if (idx === -1) return ledger;
  const exists = ledger.steps.some((s) => s.isSubStep && norm(s.description) === norm(description));
  if (exists) return ledger;

  const subId = `sub_${Date.now().toString(36)}_${ledger.steps.length + 1}`;
  const subStep: PlanStep = {
    id: subId,
    index: idx + 1,
    description: String(description || "Clear prerequisite blocker").trim(),
    dependsOn: [],
    precondition: { requireUnambiguousTarget: true },
    expectedPostcondition: expectedPostcondition || inferPostconditionFromText(description),
    requiresUserInfo: false,
    isSubStep: true,
    locked: false,
    status: "pending",
    attempts: 0,
    maxAttempts: MAX_ATTEMPTS_PER_STEP,
    evidence: "",
    verificationReason: "",
    failureType: null,
    verifiedAt: null,
  };

  const nextSteps = [...ledger.steps];
  nextSteps.splice(idx, 0, subStep);
  const targetStep = nextSteps[idx + 1];
  if (targetStep && !targetStep.dependsOn.includes(subId)) {
    nextSteps[idx + 1] = { ...targetStep, dependsOn: [...targetStep.dependsOn, subId] };
  }
  const reindexed = nextSteps.map((s, i) => ({ ...s, index: i + 1 }));
  return {
    ...ledger,
    steps: reindexed,
    activeStepId: subId,
  };
}

export function getActiveStep(ledger: PlanLedger | null | undefined): PlanStep | null {
  if (!ledger || !Array.isArray(ledger.steps) || ledger.steps.length === 0) return null;
  if (ledger.activeStepId) {
    const exact = ledger.steps.find((s) => s.id === ledger.activeStepId);
    if (exact && !["verified", "failed", "unconfirmed"].includes(exact.status)) {
      return exact;
    }
  }
  const next = ledger.steps.find((s) => ["pending", "checking", "in_progress", "needs_user"].includes(s.status));
  return next || null;
}

export function advanceActiveStepPointer(ledger: PlanLedger): PlanLedger {
  const next = ledger.steps.find((s) => ["pending", "checking", "in_progress", "needs_user"].includes(s.status));
  return { ...ledger, activeStepId: next ? next.id : null };
}

export function updateStep(ledger: PlanLedger, stepId: string, patch: Partial<PlanStep>): PlanLedger {
  const steps = ledger.steps.map((s) => {
    if (s.id !== stepId) return s;
    // Locked original steps cannot have their description/lock erased
    return {
      ...s,
      ...patch,
      id: s.id,
      index: s.index,
      description: s.locked ? s.description : (patch.description ?? s.description),
      locked: s.locked,
    };
  });
  return advanceActiveStepPointer({ ...ledger, steps });
}

/**
 * Checks candidate elements for target ambiguity. Returns ambiguous matches
 * when 2+ live, enabled controls share near-identical labels/roles and none
 * uniquely matches the step instruction.
 */
export function detectAmbiguousTargets(
  queryHint: string,
  elements: DomElementLite[] = []
): { ambiguous: boolean; candidates: Array<{ id: string; label: string }> } {
  const hint = norm(queryHint);
  if (!hint || !Array.isArray(elements) || elements.length < 2) {
    return { ambiguous: false, candidates: [] };
  }

  // Stopwords to ignore when matching hints
  const STOP = new Set(["the", "a", "an", "on", "to", "in", "for", "of", "and", "or", "click", "press", "tap", "select", "open", "type", "enter", "fill", "button", "link", "field", "input"]);
  const tokens = hint
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 2 && !STOP.has(t));

  if (tokens.length === 0) {
    return { ambiguous: false, candidates: [] };
  }

  const scored: Array<{ id: string; label: string; score: number }> = [];
  for (const el of elements) {
    if (!el || el.disabled || el.visible === false) continue;
    const lbl = norm(el.label || el.text || el.ariaLabel || el.placeholder || el.name || "");
    if (!lbl) continue;
    let hits = 0;
    for (const tok of tokens) {
      if (lbl.includes(tok)) hits++;
    }
    if (hits > 0) {
      const exactBonus = lbl === hint ? 5 : 0;
      scored.push({
        id: String(el.id || lbl),
        label: String(el.label || el.text || el.ariaLabel || el.placeholder || el.id || ""),
        score: hits + exactBonus,
      });
    }
  }

  if (scored.length < 2) return { ambiguous: false, candidates: [] };
  scored.sort((a, b) => b.score - a.score);
  const topScore = scored[0].score;
  const tied = scored.filter((c) => c.score === topScore);
  // Deduplicate by id
  const seen = new Set<string>();
  const uniqueTied = tied.filter((c) => {
    if (seen.has(c.id)) return false;
    seen.add(c.id);
    return true;
  });

  if (uniqueTied.length >= 2) {
    return {
      ambiguous: true,
      candidates: uniqueTied.slice(0, 4).map(({ id, label }) => ({ id, label })),
    };
  }
  return { ambiguous: false, candidates: [] };
}

/**
 * Code-enforced Precondition Gate run BEFORE executing any step action.
 */
export function evaluateStepPreconditions(
  ledger: PlanLedger,
  step: PlanStep,
  pageContext: {
    url?: string;
    title?: string;
    pageText?: string;
    elements?: DomElementLite[];
  }
): PreconditionResult {
  // 1. Dependencies must be verified (unless explicitly skipped/unconfirmed by user reply)
  for (const depId of step.dependsOn || []) {
    const dep = ledger.steps.find((s) => s.id === depId);
    if (!dep) continue;
    const depClarified = ledger.userClarifications.some((c) => c.stepId === depId && c.skipped);
    if (dep.status !== "verified" && !depClarified) {
      if (dep.status === "failed" || dep.status === "unconfirmed") {
        return {
          ok: false,
          shouldPause: true,
          reasonCode: "precondition_missing",
          reason: `Step ${dep.index} ("${dep.description}") was not verified yet.`,
          question: `Step ${dep.index} ("${dep.description}") could not be confirmed. How should I proceed with Step ${step.index} ("${step.description}")?`,
          options: ["Try step anyway", "Skip this step"],
        };
      }
      return {
        ok: false,
        shouldPause: false,
        reason: `Waiting for prerequisite step ${dep.index} ("${dep.description}") to be verified first.`,
      };
    }
  }

  // 2. Check missing required user info unless already answered FOR THIS EXACT STEP
  const answeredForStep = ledger.userClarifications.some(
    (c) => !c.skipped && c.stepId === step.id && norm(c.answer).length > 0
  );
  if ((step.requiresUserInfo || step.precondition?.requiredUserInfo) && !answeredForStep) {
    const detail = step.precondition?.requiredUserInfo || `Please provide the missing detail needed for "${step.description}".`;
    const isSensitive = /\b(password|otp|mfa|2fa|cvv|card number|credit card|ssn)\b/i.test(step.description);
    return {
      ok: false,
      shouldPause: true,
      reasonCode: "missing_user_info",
      reason: detail,
      question: isSensitive
        ? `For safety, I cannot guess or handle sensitive credentials. Please complete "${step.description}" directly on the page, or reply once done.`
        : `Before I run Step ${step.index} ("${step.description}"), what value or detail should I use?`,
      options: isSensitive ? ["I completed this", "Skip this step"] : ["Skip this step"],
    };
  }

  // 3. Check URL precondition if declared
  if (step.precondition?.urlIncludes) {
    const curUrl = norm(pageContext.url);
    const reqUrl = norm(step.precondition.urlIncludes);
    if (!curUrl.includes(reqUrl)) {
      return {
        ok: false,
        shouldPause: false,
        reasonCode: "precondition_missing",
        reason: `Expected URL containing "${step.precondition.urlIncludes}" before Step ${step.index}, but current URL is "${pageContext.url || "unknown"}".`,
      };
    }
  }

  // 4. Check expected page text precondition if declared
  if (step.precondition?.expectedPageText) {
    const curText = norm(`${pageContext.title || ""} ${pageContext.pageText || ""}`);
    const reqText = norm(step.precondition.expectedPageText);
    if (!curText.includes(reqText)) {
      return {
        ok: false,
        shouldPause: false,
        reasonCode: "precondition_missing",
        reason: `Page does not yet show expected context "${step.precondition.expectedPageText}".`,
      };
    }
  }

  // 5. Check ambiguity against live interactive elements (only if user hasn't already disambiguated)
  const hint = step.precondition?.requiredElementHint || "";
  if (step.precondition?.requireUnambiguousTarget !== false && hint && !answeredForStep) {
    const amb = detectAmbiguousTargets(hint, pageContext.elements || []);
    if (amb.ambiguous) {
      const optionLabels = amb.candidates.map((c) => c.label);
      return {
        ok: false,
        shouldPause: true,
        reasonCode: "ambiguous_target",
        reason: `Multiple matching controls found for "${hint}": ${optionLabels.join(", ")}`,
        question: `I found multiple matches for "${hint}". Which one should I use?`,
        options: optionLabels,
        ambiguousCandidates: amb.candidates,
      };
    }
  }

  return { ok: true, shouldPause: false };
}

/**
 * Checks whether a prompt asks for a generic ambiguous action against the current page elements.
 */
export function checkTargetAmbiguity(
  actionHint: string,
  elements: DomElementLite[] = [],
  userClarifications: UserClarification[] = []
): PreconditionResult {
  const hint = norm(actionHint);
  if (!hint) return { ok: true, shouldPause: false };
  const alreadyPicked = userClarifications.some(
    (c) => !c.skipped && c.answer && (elements || []).some((e) => norm(e.label || e.text || "") === norm(c.answer) || norm(c.answer).includes(norm(e.label || e.text || "____")))
  );
  if (alreadyPicked) return { ok: true, shouldPause: false };
  const amb = detectAmbiguousTargets(hint, elements);
  if (amb.ambiguous) {
    return {
      ok: false,
      shouldPause: true,
      reasonCode: "ambiguous_target",
      reason: `Ambiguous target "${actionHint}" matched ${amb.candidates.length} controls.`,
      question: `Multiple controls match "${actionHint}". Which one do you mean?`,
      options: amb.candidates.map((c) => c.label),
      ambiguousCandidates: amb.candidates,
    };
  }
  return { ok: true, shouldPause: false };
}

/**
 * Checks whether an executed action type is capable of satisfying the active
 * step's expected postcondition. Helper actions (e.g. SCROLL to bring a button
 * into view, or HOVER) return false so they never prematurely close an
 * unrelated step like "Click Submit" or "Select Express shipping".
 */
export function isActionCompatibleWithPostcondition(
  actionType: string,
  expectedPostcondition?: StepPostcondition | null
): boolean {
  if (!expectedPostcondition || !expectedPostcondition.type) return true;
  const action = String(actionType || "").toUpperCase();
  const type = expectedPostcondition.type;

  if (type === "scroll_changed") {
    return ["SCROLL", "SCROLL_CONTAINER", "KEY_PRESS", "SHORTCUT"].includes(action);
  }
  if (type === "navigation" || type === "url_changed") {
    return ["NAVIGATE", "BACK", "FORWARD", "RELOAD", "CLICK", "DOUBLE_CLICK", "TYPE", "KEY_PRESS", "SHORTCUT"].includes(action);
  }
  if (type === "text_value") {
    return ["TYPE", "PASTE", "SHORTCUT"].includes(action);
  }
  if (type === "dropdown_selected") {
    return ["SELECT", "SELECT_OPTION", "CLICK", "KEY_PRESS"].includes(action);
  }
  if (type === "checkbox_state" || type === "radio_checked") {
    return ["CLICK", "DOUBLE_CLICK", "KEY_PRESS"].includes(action);
  }
  if (type === "expand_collapse" || type === "modal_opened") {
    return ["CLICK", "DOUBLE_CLICK", "RIGHT_CLICK", "HOVER", "KEY_PRESS"].includes(action);
  }
  if (type === "evidence_captured") {
    return ["READ_TAB", "LIST_TABS", "FINISH", "EXTRACT"].includes(action);
  }
  // dom_mutated, state_changed, any_mutation, element_present
  return !["SCROLL", "SCROLL_CONTAINER", "HOVER", "FOCUS"].includes(action);
}

/**
 * Unified Post-Action Verifier executed in code after EVERY action type
 * (including DOM fallbacks, TYPE with Enter, native-setter retries, SELECT,
 * NAVIGATE/BACK/FORWARD/RELOAD, SCROLL, DOUBLE_CLICK, RIGHT_CLICK, HOVER,
 * DRAG_AND_DROP, KEY_PRESS, SHORTCUT, and user-approved consequential actions).
 */
export function evaluatePostActionVerification(input: VerificationInput): VerificationResult {
  const action = String(input.actionType || "").toUpperCase();
  const pre = input.preState || null;
  const post = input.postState || null;
  const cv = input.contentVerifyResult || null;
  const expected = input.expectedPostcondition || null;
  const fallbackNote = input.usedFallback ? " (after fallback)" : "";
  const compatible = isActionCompatibleWithPostcondition(action, expected);

  const finalize = (res: VerificationResult): VerificationResult => {
    if (!expected || compatible) {
      return {
        ...res,
        isHelperAction: false,
        satisfiesExpectedPostcondition: res.verified,
      };
    }
    return {
      ...res,
      isHelperAction: true,
      satisfiesExpectedPostcondition: false,
      reason: res.verified
        ? `${res.reason} (helper action; active step remains open until "${expected.type}" is satisfied)`
        : res.reason,
    };
  };

  const runEval = (): VerificationResult => {
  // Hard failure: intercepted/occluded by overlay
  if (cv?.isIntercepted || cv?.outcome === "intercepted") {
    return {
      verified: false,
      outcome: "intercepted",
      reason: cv.reason || `Action intercepted by overlay (${cv.interceptedBy || "overlay"}).`,
      evidence: "",
      failureType: "INTERCEPTED",
    };
  }

  // Navigation actions: NAVIGATE, BACK, FORWARD, RELOAD
  if (action === "NAVIGATE" || action === "BACK" || action === "FORWARD" || action === "RELOAD") {
    if (!post?.url) {
      return {
        verified: false,
        outcome: "navigation_unverified",
        reason: "Could not read final tab URL after navigation.",
        evidence: "",
        failureType: "NAVIGATION_UNREADABLE",
      };
    }
    if (expected?.expectedUrlIncludes && !norm(post.url).includes(norm(expected.expectedUrlIncludes))) {
      return {
        verified: false,
        outcome: "navigation_mismatch",
        reason: `Expected URL containing "${expected.expectedUrlIncludes}", got "${post.url}".`,
        evidence: post.url,
        failureType: "URL_MISMATCH",
      };
    }
    if (action === "RELOAD") {
      const reloaded = pre?.navEpoch !== undefined && post?.navEpoch !== undefined
        ? post.navEpoch > pre.navEpoch
        : Boolean(post.url);
      return {
        verified: reloaded,
        outcome: reloaded ? "reload_verified" : "reload_unverified",
        reason: reloaded ? `Reloaded ${post.url}` : "Page reload could not be confirmed.",
        evidence: post.url,
        failureType: reloaded ? null : "RELOAD_UNCONFIRMED",
      };
    }
    const urlChanged = !pre?.url || post.url !== pre.url || (pre?.navEpoch !== undefined && post?.navEpoch !== undefined && post.navEpoch > pre.navEpoch);
    if (!urlChanged && action !== "BACK" && action !== "FORWARD") {
      return {
        verified: false,
        outcome: "navigation_no_change",
        reason: `Page URL remained "${post.url}" after ${action}.`,
        evidence: post.url,
        failureType: "URL_UNCHANGED",
      };
    }
    return {
      verified: true,
      outcome: urlChanged ? "navigation_verified" : "navigation_history_boundary",
      reason: urlChanged ? `Navigated to ${post.url}` : `Already at navigation history boundary (${post.url})`,
      evidence: post.url,
      failureType: null,
      isBoundary: !urlChanged,
    };
  }

  // Scroll actions: SCROLL, SCROLL_CONTAINER
  if (action === "SCROLL" || action === "SCROLL_CONTAINER") {
    const preY = pre?.scrollY ?? 0;
    const postY = post?.scrollY ?? preY;
    const preX = pre?.scrollX ?? 0;
    const postX = post?.scrollX ?? preX;
    const delta = Math.abs(postY - preY) + Math.abs(postX - preX);
    const minDelta = expected?.minScrollDelta ?? 10;
    const dir = norm(input.expectedDirection || expected?.expectedDirection || "down");

    if (delta >= minDelta) {
      const movedRightWay =
        (dir.includes("down") || dir.includes("bottom")) ? postY >= preY :
        (dir.includes("up") || dir.includes("top")) ? postY <= preY : true;
      if (!movedRightWay) {
        return {
          verified: false,
          outcome: "scroll_wrong_direction",
          reason: `Expected scroll ${dir}, but offset moved from ${Math.round(preY)}px to ${Math.round(postY)}px.`,
          evidence: `scrollY=${Math.round(postY)}`,
          failureType: "SCROLL_DIRECTION_MISMATCH",
        };
      }
      return {
        verified: true,
        outcome: "scrolled",
        reason: `Viewport scrolled ${Math.round(delta)}px (${Math.round(preY)}px → ${Math.round(postY)}px).`,
        evidence: `scrollY=${Math.round(postY)}`,
        failureType: null,
      };
    }

    if (post?.atScrollBoundary) {
      return {
        verified: true,
        outcome: "scroll_boundary",
        reason: `Already at ${dir.includes("up") || dir.includes("top") ? "top" : "bottom"} scroll boundary (${Math.round(postY)}px).`,
        evidence: `scrollY=${Math.round(postY)}`,
        failureType: null,
        isBoundary: true,
      };
    }

    if (cv?.success && cv?.outcome === "scrolled") {
      return {
        verified: true,
        outcome: "scrolled",
        reason: cv.reason || "Scroll confirmed.",
        evidence: `scrollY=${Math.round(postY)}`,
        failureType: null,
      };
    }

    return {
      verified: false,
      outcome: "scroll_no_op",
      reason: `Viewport did not move after scroll ${dir} (stayed at ${Math.round(postY)}px).`,
      evidence: `scrollY=${Math.round(postY)}`,
      failureType: "SCROLL_NO_CHANGE",
    };
  }

  // SELECT dropdown action
  if (action === "SELECT" || action === "SELECT_OPTION") {
    const targetLabel = norm(input.expectedOption || expected?.expectedLabel || expected?.expectedValue || "");
    const observedVal = String(cv?.selectedValue ?? post?.selectedValue ?? post?.inputValue ?? "");
    const observedLbl = String(cv?.selectedLabel ?? post?.selectedLabel ?? "");
    if (cv?.success === true && cv?.outcome === "select_verified") {
      return {
        verified: true,
        outcome: "select_verified",
        reason: cv.reason || `Selected "${observedLbl || observedVal}"${fallbackNote}.`,
        evidence: observedLbl || observedVal || input.expectedOption || "selected",
        failureType: null,
      };
    }
    if (targetLabel && (norm(observedVal) === targetLabel || norm(observedLbl).includes(targetLabel) || norm(observedVal).includes(targetLabel))) {
      return {
        verified: true,
        outcome: "select_verified",
        reason: `Confirmed dropdown selection "${observedLbl || observedVal}"${fallbackNote}.`,
        evidence: observedLbl || observedVal,
        failureType: null,
      };
    }
    return {
      verified: false,
      outcome: "select_mismatch",
      reason: cv?.reason || `Dropdown did not reflect expected option "${input.expectedOption || expected?.expectedLabel || ""}" (observed "${observedLbl || observedVal || "none"}").`,
      evidence: observedLbl || observedVal,
      failureType: "SELECT_MISMATCH",
    };
  }

  // TYPE action (including pressEnter and native-setter retry!)
  if (action === "TYPE") {
    const expectedText = String(input.expectedText ?? expected?.expectedValue ?? "");
    const needle = expectedText.slice(0, 40);
    const boxKind = cv?.kind || "";

    if (cv?.typeError) {
      return {
        verified: false,
        outcome: "type_failed",
        reason: cv.typeError,
        evidence: "",
        failureType: /Send the value as|It needs/.test(cv.typeError) ? "WRONG_FORMAT" : "TYPE_VERIFY_FAILED",
      };
    }

    // Sensitive fields (password/card) intentionally block plaintext readback
    if (cv?.blocked) {
      return {
        verified: false,
        outcome: "readback_blocked",
        reason: "Value readback is blocked for sensitive input fields; cannot confirm exact text entered.",
        evidence: "[protected field]",
        failureType: "SENSITIVE_READBACK_BLOCKED",
      };
    }

    const actualVal = cv?.value !== undefined ? String(cv.value) : (post?.inputValue !== undefined ? String(post.inputValue) : null);
    const valueMatches = actualVal !== null && typedTextMatches(actualVal, expectedText, boxKind);
    const urlChanged = Boolean(pre?.url && post?.url && post.url !== pre.url);
    const domChanged = Boolean(
      (pre?.mutationVersion !== undefined && post?.mutationVersion !== undefined && post.mutationVersion > pre.mutationVersion) ||
      (pre?.elementsCount !== undefined && post?.elementsCount !== undefined && post.elementsCount !== pre.elementsCount) ||
      (pre?.openModalCount !== undefined && post?.openModalCount !== undefined && post.openModalCount > pre.openModalCount) ||
      (pre?.cartCount !== undefined && post?.cartCount !== undefined && post.cartCount !== pre.cartCount)
    );

    if (input.pressEnter) {
      // NEVER blindly pass TYPE+Enter without confirming either submission effect OR retained text!
      if (urlChanged) {
        return {
          verified: true,
          outcome: "type_enter_navigated",
          reason: `Typed "${needle}" and Enter navigated to ${post?.url}${fallbackNote}.`,
          evidence: post?.url || needle,
          failureType: null,
        };
      }
      if (domChanged) {
        return {
          verified: true,
          outcome: "type_enter_submitted",
          reason: `Typed "${needle}" and Enter triggered page state change${fallbackNote}.`,
          evidence: needle,
          failureType: null,
        };
      }
      if (valueMatches) {
        return {
          verified: false,
          outcome: "type_retained_no_submit",
          reason: `Text "${needle}" was entered, but pressing Enter produced no visible submit or page change.`,
          evidence: actualVal || "",
          failureType: "ENTER_NO_EFFECT",
        };
      }
      return {
        verified: false,
        outcome: "type_enter_unverified",
        reason: `Could not confirm text "${needle}" was typed or submitted after pressing Enter.`,
        evidence: actualVal || "",
        failureType: "TYPE_VERIFY_FAILED",
      };
    }

    if (valueMatches) {
      return {
        verified: true,
        outcome: "text_verified",
        reason: `Input value confirmed to contain "${needle}"${fallbackNote}.`,
        evidence: (actualVal || "").slice(0, 60),
        failureType: null,
      };
    }

    return {
      verified: false,
      outcome: "text_mismatch",
      reason: actualVal === null
        ? `Typed "${needle}", but the box could not be read afterwards${fallbackNote}.`
        : `The box should hold "${needle}" but holds "${actualVal.slice(0, 60)}"${fallbackNote}.`,
      evidence: (actualVal ?? "").slice(0, 40),
      failureType: "TEXT_MISMATCH",
    };
  }

  // Evidence-capture / READ_TAB / LIST_TABS steps
  if ((expected?.type === "evidence_captured" && (input.evidenceNote || !cv)) || action === "READ_TAB" || action === "LIST_TABS") {
    const hasEvidence = Boolean(String(input.evidenceNote || post?.pageText || "").trim());
    return {
      verified: hasEvidence,
      outcome: hasEvidence ? "evidence_verified" : "evidence_missing",
      reason: hasEvidence ? "Recorded page evidence for step." : "No supporting page evidence was captured.",
      evidence: String(input.evidenceNote || "").slice(0, 120),
      failureType: hasEvidence ? null : "MISSING_EVIDENCE",
    };
  }

  // Check explicit postcondition from content script verifier when provided
  if (cv && typeof cv.success === "boolean") {
    if (cv.success && cv.outcome !== "unverified") {
      return {
        verified: true,
        outcome: cv.outcome || "verified",
        reason: `${cv.reason || "State change verified"}${fallbackNote}.`,
        evidence: cv.reason || cv.outcome || "verified",
        failureType: null,
      };
    }
    if (!cv.success && cv.outcome && cv.outcome !== "unverified") {
      return {
        verified: false,
        outcome: cv.outcome,
        reason: `${cv.reason || "Expected postcondition was not met"}${fallbackNote}.`,
        evidence: "",
        failureType: String(cv.outcome).toUpperCase(),
      };
    }
  }

  // Compare pre/post state directly (handles CLICK, DOUBLE_CLICK, RIGHT_CLICK, HOVER, DRAG_AND_DROP, KEY_PRESS, SHORTCUT, approved actions)
  if (pre && post) {
    if (post.url && pre.url && post.url !== pre.url) {
      return {
        verified: true,
        outcome: "navigation",
        reason: `Page navigated to ${post.url}${fallbackNote}.`,
        evidence: post.url,
        failureType: null,
      };
    }
    if (expected?.type === "element_present" && expected.expectedText) {
      const found = norm(post.pageText || "").includes(norm(expected.expectedText));
      return {
        verified: found,
        outcome: found ? "element_present_verified" : "element_missing",
        reason: found ? `Found expected content "${expected.expectedText}"${fallbackNote}.` : `Expected content "${expected.expectedText}" did not appear.`,
        evidence: found ? expected.expectedText : "",
        failureType: found ? null : "ELEMENT_NOT_PRESENT",
      };
    }
    if (expected?.type === "checkbox_state" && post.elementState) {
      const want = expected.expectedChecked ?? true;
      const got = Boolean(post.elementState.checked);
      return {
        verified: got === want,
        outcome: got === want ? "checkbox_verified" : "checkbox_mismatch",
        reason: got === want ? `Checkbox state verified (${got})${fallbackNote}.` : `Checkbox expected ${want}, observed ${got}.`,
        evidence: `checked=${got}`,
        failureType: got === want ? null : "CHECKBOX_MISMATCH",
      };
    }
    if ((post.openModalCount ?? 0) > (pre.openModalCount ?? 0)) {
      return {
        verified: true,
        outcome: "modal_opened",
        reason: `Modal or dialog opened${fallbackNote}.`,
        evidence: "modal_opened",
        failureType: null,
      };
    }
    if ((post.cartCount ?? 0) !== (pre.cartCount ?? 0)) {
      return {
        verified: true,
        outcome: "cart_updated",
        reason: `Cart updated (${pre.cartCount ?? 0} → ${post.cartCount ?? 0})${fallbackNote}.`,
        evidence: `cart=${post.cartCount}`,
        failureType: null,
      };
    }
    if (pre.elementState && post.elementState) {
      if (
        Boolean(pre.elementState.checked) !== Boolean(post.elementState.checked) ||
        Boolean(pre.elementState.disabled) !== Boolean(post.elementState.disabled) ||
        Boolean(pre.elementState.expanded) !== Boolean(post.elementState.expanded) ||
        (pre.elementState.text || "") !== (post.elementState.text || "")
      ) {
        return {
          verified: true,
          outcome: "element_state_changed",
          reason: `Target element state changed${fallbackNote}.`,
          evidence: post.elementState.text || `checked=${post.elementState.checked}`,
          failureType: null,
        };
      }
    }
    if ((post.elementsCount ?? 0) !== (pre.elementsCount ?? 0)) {
      return {
        verified: true,
        outcome: "dom_elements_changed",
        reason: `Interactive controls changed (${pre.elementsCount ?? 0} → ${post.elementsCount ?? 0})${fallbackNote}.`,
        evidence: `elements=${post.elementsCount}`,
        failureType: null,
      };
    }
    if ((post.mutationVersion ?? 0) > (pre.mutationVersion ?? 0)) {
      return {
        verified: true,
        outcome: "dom_mutated",
        reason: `DOM updated${fallbackNote}.`,
        evidence: `mutation=${post.mutationVersion}`,
        failureType: null,
      };
    }
    if (Math.abs((post.scrollY ?? 0) - (pre.scrollY ?? 0)) > 10) {
      return {
        verified: true,
        outcome: "scrolled",
        reason: `Page scrolled (${Math.round(pre.scrollY ?? 0)}px → ${Math.round(post.scrollY ?? 0)}px)${fallbackNote}.`,
        evidence: `scrollY=${Math.round(post.scrollY ?? 0)}`,
        failureType: null,
      };
    }
  }

  return {
    verified: false,
    outcome: "no_op",
    reason: `Action ${action} ran${fallbackNote}, but no verifiable page change was observed.`,
    evidence: "",
    failureType: "NO_STATE_CHANGE",
  };
  };

  return finalize(runEval());
}

/**
 * Records a verification outcome onto the active step in the PlanLedger and
 * enforces bounded retries (max 2 attempts) + automatic stop-and-ask pause.
 */
export function recordStepVerification(
  ledger: PlanLedger,
  stepId: string,
  verification: VerificationResult,
  options: { pauseOnDoubleFail?: boolean; actionType?: string } = { pauseOnDoubleFail: true }
): { ledger: PlanLedger; shouldPause: boolean; question: PendingQuestion | null } {
  const step = ledger.steps.find((s) => s.id === stepId);
  if (!step) return { ledger, shouldPause: false, question: null };

  // Never let an incompatible helper action (e.g. SCROLL during a CLICK/TYPE/SELECT step)
  // close the active step or consume retry attempts against it.
  const actionCompatible = options.actionType
    ? isActionCompatibleWithPostcondition(options.actionType, step.expectedPostcondition)
    : true;
  if ((verification.isHelperAction && verification.satisfiesExpectedPostcondition === false) || !actionCompatible) {
    const nextLedger = updateStep(ledger, stepId, {
      status: step.status === "pending" ? "in_progress" : step.status,
      verificationReason: verification.reason,
    });
    return { ledger: nextLedger, shouldPause: false, question: null };
  }

  const attempts = step.attempts + 1;
  if (verification.verified) {
    const nextLedger = updateStep(ledger, stepId, {
      status: "verified",
      attempts,
      evidence: verification.evidence || verification.reason,
      verificationReason: verification.reason,
      failureType: null,
      verifiedAt: Date.now(),
    });
    return { ledger: nextLedger, shouldPause: false, question: null };
  }

  // Failed verification
  if (attempts >= (step.maxAttempts || MAX_ATTEMPTS_PER_STEP)) {
    const reason = verification.reason || "Could not verify step outcome after retry.";
    if (options.pauseOnDoubleFail !== false) {
      const pendingQuestion: PendingQuestion = {
        question: `Step ${step.index} ("${step.description}") could not be verified after ${attempts} attempts: ${reason} How should I proceed?`,
        reasonCode: "verify_failed_twice",
        options: ["Try again", "Skip this step"],
        stepId: step.id,
        askedAt: Date.now(),
      };
      const nextLedger: PlanLedger = {
        ...updateStep(ledger, stepId, {
          status: "needs_user",
          attempts,
          verificationReason: reason,
          failureType: verification.failureType,
        }),
        activeStepId: step.id,
        pendingQuestion,
      };
      return { ledger: nextLedger, shouldPause: true, question: pendingQuestion };
    }
    const nextLedger = updateStep(ledger, stepId, {
      status: "unconfirmed",
      attempts,
      verificationReason: reason,
      failureType: verification.failureType,
    });
    return { ledger: nextLedger, shouldPause: false, question: null };
  }

  const nextLedger = updateStep(ledger, stepId, {
    status: "pending",
    attempts,
    verificationReason: verification.reason,
    failureType: verification.failureType,
  });
  return { ledger: nextLedger, shouldPause: false, question: null };
}

/**
 * Records a user's reply (or skip) against the paused PendingQuestion and resumes execution.
 */
export function applyUserClarification(
  ledger: PlanLedger,
  answerText: string,
  skipped = false
): PlanLedger {
  const pq = ledger.pendingQuestion;
  const cleanAnswer = String(answerText || "").trim();
  const isSkip = skipped || /^skip(\s+this\s+step)?$/i.test(cleanAnswer);

  const clarification: UserClarification = {
    stepId: pq?.stepId || ledger.activeStepId,
    question: pq?.question || "",
    answer: isSkip ? "Skipped by user" : cleanAnswer,
    skipped: isSkip,
    timestamp: Date.now(),
  };

  let nextSteps = ledger.steps;
  if (pq?.stepId) {
    nextSteps = ledger.steps.map((s) => {
      if (s.id !== pq.stepId) return s;
      if (isSkip) {
        return {
          ...s,
          status: "unconfirmed" as PlanStepStatus,
          verificationReason: "Skipped by user before verification.",
        };
      }
      // Reset attempts and unblock step with user's confirmed input
      return {
        ...s,
        status: "pending" as PlanStepStatus,
        attempts: 0,
        requiresUserInfo: false,
        precondition: { ...s.precondition, requiredUserInfo: undefined },
        verificationReason: "",
        failureType: null,
      };
    });
  }

  return advanceActiveStepPointer({
    ...ledger,
    steps: nextSteps,
    pendingQuestion: null,
    userClarifications: [...ledger.userClarifications, clarification],
  });
}

/**
 * Formats an honest plain-text "Could not confirm" summary ONLY when
 * one or more steps failed, were skipped, or remained unverified.
 */
export function formatUnconfirmedSummary(
  unconfirmedSteps: Array<{ index: number; description: string; status: PlanStepStatus; reason: string }>
): string {
  if (!Array.isArray(unconfirmedSteps) || unconfirmedSteps.length === 0) return "";
  const lines = unconfirmedSteps.map(
    (s) => `- Step ${s.index} (${s.description}): ${s.reason || "Could not be verified on the page."}`
  );
  return `Could not confirm:\n${lines.join("\n")}`;
}

/**
 * Completion Audit Gate run in code whenever the agent attempts to FINISH
 * (or when step budget runs out).
 */
export function auditPlanCompletion(
  ledger: PlanLedger | null | undefined,
  options: { budgetExhausted?: boolean; forceFinish?: boolean } = {}
): CompletionAudit {
  if (!ledger || !Array.isArray(ledger.steps) || ledger.steps.length === 0) {
    return {
      canFinish: true,
      allRequestedVerified: true,
      verifiedSteps: [],
      unconfirmedSteps: [],
      pendingActionableSteps: [],
      rejectionReason: null,
      unconfirmedSummaryText: "",
    };
  }

  const verifiedSteps = ledger.steps
    .filter((s) => s.status === "verified")
    .map((s) => ({ id: s.id, index: s.index, description: s.description, evidence: s.evidence || s.verificationReason }));

  const pendingActionableSteps = ledger.steps
    .filter((s) => ["pending", "checking", "in_progress"].includes(s.status) && s.attempts < (s.maxAttempts || MAX_ATTEMPTS_PER_STEP))
    .map((s) => ({ id: s.id, index: s.index, description: s.description, attempts: s.attempts }));

  const canReject =
    !options.budgetExhausted &&
    !options.forceFinish &&
    pendingActionableSteps.length > 0 &&
    (ledger.finishRejections || 0) < MAX_FINISH_REJECTIONS;

  if (canReject) {
    const listStr = pendingActionableSteps.map((s) => `Step ${s.index}: "${s.description}"`).join("; ");
    return {
      canFinish: false,
      allRequestedVerified: false,
      verifiedSteps,
      unconfirmedSteps: [],
      pendingActionableSteps,
      rejectionReason: `Cannot finish yet. Unverified step(s) remain: ${listStr}. Complete and verify each step (or ASK_USER if blocked/missing info).`,
      unconfirmedSummaryText: "",
    };
  }

  const unconfirmedSteps = ledger.steps
    .filter((s) => s.status !== "verified")
    .map((s) => ({
      id: s.id,
      index: s.index,
      description: s.description,
      status: s.status === "pending" || s.status === "checking" || s.status === "in_progress" ? ("unconfirmed" as PlanStepStatus) : s.status,
      reason: s.verificationReason || (s.status === "needs_user" ? "Awaiting your clarification." : "Step was not completed or verified."),
    }));

  return {
    canFinish: true,
    allRequestedVerified: unconfirmedSteps.length === 0,
    verifiedSteps,
    unconfirmedSteps,
    pendingActionableSteps,
    rejectionReason: null,
    unconfirmedSummaryText: formatUnconfirmedSummary(unconfirmedSteps),
  };
}

/**
 * Normalizes grounding audit issues regardless of whether a report uses
 * `issuesDetected` (current groundingEngine) or `issues` (legacy callers).
 */
export function extractCriticalGroundingIssues(auditReport: any): Array<{ type: string; severity: string; description: string; message: string; offendingText?: string }> {
  if (!auditReport || typeof auditReport !== "object") return [];
  const rawList: any[] = Array.isArray(auditReport.issuesDetected)
    ? auditReport.issuesDetected
    : Array.isArray(auditReport.issues)
    ? auditReport.issues
    : [];

  return rawList
    .filter((item) => item && typeof item === "object")
    .map((item) => {
      const sev = item.severity || "critical";
      const desc = String(item.description || item.message || item.type || "Grounding issue detected");
      return {
        type: String(item.type || "unsupported-claim"),
        severity: String(sev),
        description: desc,
        message: desc,
        offendingText: item.offendingText ? String(item.offendingText) : undefined,
      };
    })
    .filter((item) => item.severity === "critical");
}
