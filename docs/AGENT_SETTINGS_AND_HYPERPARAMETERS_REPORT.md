# Sidekick Autonomous Multi-Agent Pipeline: Settings & Hyperparameters Specification Report

**Document ID:** `SK-REPORT-AGENT-CONFIG-2026`  
**Classification:** Engineering Specification & Runtime Audit  
**Target Environment:** Chrome DevTools Protocol (CDP) / Manifest V3 Extension & AI Studio Backend  

---

## Executive Summary

This report provides an exhaustive, component-by-component audit of all agents, workers, gates, and schedulers comprising the Sidekick architecture. It covers exact model bindings, temperature settings, top-p, thinking levels, tool calling modes, retry cascades, safety enclaves, and execution thresholds across both the Manifest V3 client runtime (`/public/agents/`) and the full-stack server proxy (`/server.ts`, `/src/`).

---

## 1. Master Agent Configuration Matrix (Live Runtime — Single-Model `gemini-3.5-flash-lite`)

| Agent / Sub-System | Live Module(s) | Temp | Thinking Level | `maxOutputTokens` | Response Format | Execution Mode |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Mechanical Bypass** | `pipeline.bundle.js` (`routeUserRequest`) | N/A | N/A | N/A | Direct DOM Action | Zero-LLM (0ms) |
| **Deterministic Router** | `pipeline.bundle.js` (`src/deterministicRouter.ts`) | `0.0` | `LOW` | `2048` | Structured Intent | Regex fast-path → optional LLM |
| **Adaptive Retriever** | `pipeline.bundle.js` (`src/adaptiveEvidenceRetriever.ts`) | N/A | N/A | N/A | Token-budgeted chunks | Zero-LLM heuristic indexer |
| **Action Worker (Normal)** | `background.js` + `core.js` | `0.1` | `LOW` | `2048` | `application/json` (`AGENT_DECISION_RESPONSE_SCHEMA`) | Live `[tag_id]` + CDP tools |
| **Action Worker (Recovery / Modal)** | `background.js` + `core.js` | `0.1` | `MEDIUM` | `4096` | `application/json` (`AGENT_DECISION_RESPONSE_SCHEMA`) | Recovery + conditional vision |
| **Answer Worker (Factual Q&A)** | `background.js` + `pipeline.bundle.js` + `server.ts` | `0.1` | `MEDIUM` (`HIGH` deep audit) | `4096` (`6144` deep) | `application/json` (`finish_task`) | Grounded receipts + verbatim quotes |
| **Transform / Conversational** | `background.js` + `server.ts` | `0.5` | `LOW` | `2048–4096` | Text / JSON | Voice persona separated from grounding |
| **Deterministic Invariant Gate** | `core.js` (`validateActionInvariants`) + `pipeline.bundle.js` | N/A | N/A | N/A | Boolean / Audit Report | Zero-LLM hard checks |
| **Critic Verifier (1-shot repair)** | `background.js` + `pipeline.bundle.js` | `0.0` | `MEDIUM` | `4096` | `application/json` | Max 1 targeted repair call |
| **Server Proxy & Orchestrator** | `server.ts` (`@google/genai` Interactions API) | Per-role | Adaptive (`low`–`high`) | Per-role | JSON / Tool / Text | Single-model retry w/ backoff |

> **Runtime Note:** Client-side agent modules live in `public/agents/core.js`, `public/agents/doctor.js`, and the esbuild-compiled shared bundle `public/agents/pipeline.bundle.js` (built from `src/pipelineEntry.ts`). Legacy docs referencing separate `router.js`, `retriever.js`, `workers.js`, `gate.js`, `critic.js`, or `apiClient.js` files are superseded by this unified bundle architecture.

---

## 2. Per-Agent Deep Dive & Setting Rationale

### 2.1 Stage 0: Mechanical Bypass & Deterministic Intent Router
* **Files:** `/public/agents/router.js`, `/src/deterministicRouter.ts`
* **Execution Mode:** Hybrid (Deterministic Regex Fast-Path $\to$ Flash-Lite Classification).
* **Settings:**
  * **Temperature:** `0.1` (Recommended) / `0.5` (Current default in client router).
  * **Top P:** `0.95`.
  * **Thinking Level:** `LOW` (Minimizes routing latency to <250ms).
  * **Output Schema:**
    ```json
    {
      "intent": "action" | "answer" | "transform",
      "target_sections": [0, 1],
      "element_hint": "string or null",
      "reasoning": "brief 1-sentence explanation"
    }
    ```
* **Rationale:** A low temperature (`0.1`) prevents stochastic classification drift between "answer" (factual Q&A) and "transform" (open synthesis). Mechanical queries (e.g. `scroll down`, `page up`) bypass model inference entirely at 0ms.

---

### 2.2 Stage 1: Discrete Evidence Retriever
* **Files:** `/public/agents/retriever.js`, `/src/adaptiveEvidenceRetriever.ts`
* **Execution Mode:** Deterministic Section Parser & Catalog Generator.
* **Settings & Budgets:**
  * **Max Section Catalog Items:** `25` sections (to keep router prompt concise).
  * **Evidence Text Ceiling:** `60,000` characters (`maxChars: 60000`).
  * **Fallback Behavior:** If `target_sections` is empty or no section matches, falls back to full cleaned page text rather than failing or returning partial context.
  * **Active Selection Priority:** Selected text is prepended at index 0 with `[Active User Selection]`.
  * **Deduplication:** Automatic suppression if user selection is already present within the extracted DOM section.

---

### 2.3 Stage 2A: Action Worker
* **Files:** `/public/agents/workers.js`, `/src/actionResolver.ts`
* **Role:** Directs physical browser automation via Chrome DevTools Protocol (CDP).
* **Settings:**
  * **Primary Model:** `gemini-3.5-flash-lite` (single-model policy).
  * **Temperature:** `0.1` (Required for deterministic coordinate targeting).
  * **Top P:** `0.95`.
  * **Thinking Level:** `LOW`.
  * **Function Calling Mode:** `AUTO` or JSON Schema.
  * **Max Visible Candidates:** Top `45` interactive elements (`[#ID]` list).
  * **Post-Action Settle Delay:** `350ms` (for DOM mutation & network reflow).
  * **Cycle Detection Threshold:** Halts if `3` identical consecutive action signatures occur without DOM progression.
* **Security Enclave Policy:**
  * All candidates wrapped in `<<<UNTRUSTED_CONTENT_${enclaveId}>>>`.
  * Sensitive field lockout against credit cards, CVVs, passwords, SSNs (`SENSITIVE_INPUT_PATTERNS`).

---

### 2.4 Stage 2B: Answer Worker (Factual Q&A)
* **Files:** `/public/agents/workers.js`, `/src/groundingEngine.ts`
* **Role:** Answers factual queries with verifiable proof and verbatim quote receipts.
* **Settings:**
  * **Primary Model:** `gemini-3.5-flash-lite` (single-model policy).
  * **Temperature:** `0.1` (Crucial to eliminate hallucinated numbers/dates).
  * **Top P:** `0.95`.
  * **Thinking Level:** `LOW`.
  * **Output Schema:**
    ```json
    {
      "paragraphs": [
        {
          "text": "Factual statement...",
          "citations": [{ "quote": "verbatim substring", "label": "Source label" }]
        }
      ],
      "unverifiedClaims": []
    }
    ```
* **Invariants Enforced:**
  1. **Anti-Lazy Rule:** Disallows "the page does not say" if relevant terms exist in retrieved evidence.
  2. **1-to-1 Quote Fidelity:** Citations must be exact verbatim substrings.
  3. **Number Integrity:** Every monetary figure, percentage, date, and metric must exist in the source text.

---

### 2.5 Stage 2C: Transform Worker (Synthesis & Creative)
* **Files:** `/public/agents/workers.js`
* **Role:** Summarization, translation, code refactoring, opinion breakdowns, deal evaluations ("is this worth it?").
* **Settings:**
  * **Primary Model:** `gemini-3.5-flash-lite` (single-model policy).
  * **Temperature:** `0.5 – 0.7` (Permits stylistic versatility and cognitive reasoning).
  * **Top P:** `0.95`.
  * **Thinking Level:** `LOW` or `HIGH` depending on analytical complexity.
  * **Citation Requirement:** Explicitly zero false citations required (no hallucinated quotes for subjective opinions).

---

### 2.6 Stage 3: Deterministic Invariant Gate
* **Files:** `/public/agents/gate.js`
* **Role:** Zero-LLM safety and quality barrier that intercepts output before display/execution.
* **Settings & Rules:**
  * **Quote Normalization:** Strips smart quotes, normalizes dashes, compresses whitespace, enables 85% sliding phrase threshold.
  * **Number Extraction:** `NUMBER_REGEX` parses currency, percentages, counts, metrics.
  * **Lockout Patterns:** `credit_card`, `cvv`, `stripe`, `paypal`, `password`, `ssn`.
  * **Anti-Lazy Refusal Check:** If refusal keywords trigger while $\ge 2$ query terms are present in evidence $\to$ Gate flags `lazy_refusal`.

---

### 2.7 Stage 4: Critic Verifier Loop
* **Files:** `/public/agents/critic.js`
* **Role:** Targeted repair agent that fires **only** upon gate violation.
* **Settings:**
  * **Temperature:** `0.1` (Deterministic repair).
  * **Max Invocations:** Exactly `1` single retry attempt per turn (prevents infinite loops).
  * **Security Violation Handling:** Security lockouts (e.g., payment fields) are non-repairable and trigger immediate hard blocking (`isBlockedBySecurity: true`).
  * **Graceful Degradation:** If repair fails second gate check, actions are blocked completely (`isBlocked: true`), and answer workers degrade to explicit unverified warnings.

---

## 3. Rate Limiter, Schedulers & Timeout Policies

### 3.1 Network & HTTP Timeouts (`server.ts` & `undici`)
* **Dispatcher Timeouts:**
  * `headersTimeout`: `300,000ms` (5 minutes)
  * `bodyTimeout`: `300,000ms` (5 minutes)
  * `connectTimeout`: `60,000ms` (1 minute)
  * `keepAliveTimeout`: `30,000ms`
* **Max Payload Body Size:** `10mb` (`express.json({ limit: '10mb' })`).

### 3.2 Client Resilient Retry & Jitter (`public/agents/apiClient.js`)
* **Base API:** `https://generativelanguage.googleapis.com/v1beta/models`
* **Max Retries:** `3` attempts.
* **Initial Delay:** `750ms`.
* **Backoff Multiplier:** `2x` exponential backoff.
* **Jitter Formula:** $\pm 25\%$ randomized spread (`(Math.random() - 0.5) * 0.5 * delayMs`).
* **Transient Status Codes:** `429` (Rate Limit) and `503` (Service Unavailable).
* **Single-Model Policy:** Strictly uses `gemini-3.5-flash-lite`. If retries exhaust or the model is unavailable, surfaces the error directly without switching models.

---

## 4. Operational Recommendations & Next Steps

1. **Temperature Synchronization:** Ensure all action-oriented workers remain locked at `0.1 – 0.2` to eliminate hallucinated target coordinates and invalid integer IDs.
2. **Thinking Level Alignment:** Keep `thinkingLevel: "LOW"` for real-time interactive DOM actions (<500ms TTFT), and reserve `thinkingLevel: "HIGH"` for complex deep multi-table evidence auditing.
3. **Status:** Pipeline configurations and invariants are locked to `gemini-3.5-flash-lite`.

*Awaiting next instructions.*
