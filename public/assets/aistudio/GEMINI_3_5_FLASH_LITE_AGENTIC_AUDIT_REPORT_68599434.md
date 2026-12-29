# Gemini 3.5 Flash-Lite Agentic System Audit & Improvement Plan

**Document ID:** `SK-AUDIT-FLASH-LITE-2026-12`  
**Scope:** Full technical audit of the Sidekick Chrome Extension (`public/`), Server Proxy (`server.ts`), Shared TypeScript Engines (`src/`), Documentation (`docs/`), and Verification Suite (`scripts/`).  
**Constraint:** Single-model lock on **`gemini-3.5-flash-lite`** across all runtime paths.  
**Audit Basis:** Direct inspection of source files on disk and live execution of offline verification suites (`test:chromebook`, `test:doctor`, `test:pack`, `test:scope`, `test:tokens`, `test:grounding`, `test:benchmark`, and `npm run lint`).

---

## 1. Executive Summary

The repository contains **two disconnected architectures** running under the same project name:

1. **The Server-Side Pipeline (`server.ts` + `src/*.ts`)** has genuine, well-engineered deterministic agentic scaffolding: intent routing, adaptive evidence retrieval, coordinate/target disambiguation, enclave delimiters, and factual grounding validation.
2. **The Actual Packaged Chrome Extension (`public/background.js`, `public/sidepanel.js`, `public/agents/`)** does **not** use any of those server-side modules — even when configured to talk through the server proxy — and **does not match** the multi-agent pipeline described in `docs/AGENT_SETTINGS_AND_HYPERPARAMETERS_REPORT.md`.

Most critically for **`gemini-3.5-flash-lite`**:
- **Thinking is silently disabled in the live extension.** The Settings UI claims `"Thinking Level: HIGH"`, yet `public/background.js` sends **no** `thinkingConfig` at all. Because `gemini-3.5-flash-lite` defaults to `"minimal"` (no thinking / near-off), the extension is running its autonomous browser loop at Flash-Lite's lowest reasoning tier.
- **The live agent loop relies on fragile free-text parsing instead of structured JSON / tool calling.** Asking a lite model to emit pseudo-syntax (`VISUAL_CHECK:`, `THOUGHT:`, `CHECKLIST:`, `ACTION: CLICK [tag_id]`) and rescuing failures with multi-layer regex causes avoidable format drift, mis-targeted actions, and wasted rate-limited steps.
- **Every free-text message in the side panel spawns the full autonomous CDP loop** (with screenshot capture and DOM stripping), instead of routing greetings, Q&A, and summaries to lightweight deterministic or text-only paths.
- **Existing tests prove deterministic logic works — not that Flash-Lite performs well end-to-end.** All passing suites test offline JS/TS helpers or mock payloads; there is no live behavioral eval measuring `gemini-3.5-flash-lite`'s actual JSON compliance, grounding accuracy, or multi-step task success.

Because `gemini-3.5-flash-lite` is a speed/cost-optimized model rather than a deep frontier model, **getting top-tier quality requires strict deterministic scaffolding, calibrated thinking budgets, schema-locked outputs, clean working memory, and automated verification loops.** The good news is that roughly half of those components are already built in `src/` — they just need to be unified, compiled for Manifest V3, wired into `background.js`, and verified against real model runs.

---

## 2. Current Setup Audit: Claimed vs. Actual State

| Area | Claimed in UI / Docs | Actual Code Reality | Impact on `gemini-3.5-flash-lite` |
| :--- | :--- | :--- | :--- |
| **Extension Agent Modules** | `docs/AGENT_SETTINGS_AND_HYPERPARAMETERS_REPORT.md` specifies 6 modules: `router.js`, `retriever.js`, `workers.js`, `gate.js`, `critic.js`, `apiClient.js`. | `public/agents/` only contains **`core.js`** and **`doctor.js`** (confirmed by `scripts/pack-extension.ts` and `public/sidepanel.html`). | **Critical:** No router, discrete retriever, invariant gate, or critic repair loop runs in the actual extension. |
| **Side Panel Message Routing** | Hybrid deterministic routing (0ms bypass for banter/scroll, text-only for Q&A, DOM+CDP only for actions). | `public/sidepanel.js:1002` sends **every** free-text message (except `/summarize`, `/sludge-audit`, `/cancel-helper`) straight to `START_AGENT_LOOP`. | **High:** Simple Q&A incurs full screenshot upload, DOM extraction, CDP attach, and multi-step loop overhead. |
| **Proxy Bypass Path** | Proxy routes extension traffic through server orchestration. | `public/background.js:1039` sends `rawPayload`, which hits `server.ts:323–442` and **bypasses** `routeUserRequest`, `retrieveAdaptiveEvidence`, `resolveActionTarget`, and `validateAndEnforceGrounding`. | **High:** Even users who run `server.ts` get zero grounding/routing benefits inside the extension. |
| **Thinking Level (Extension)** | `public/sidepanel.html:214`: *"Thinking Level: HIGH (Deep Reasoning enabled across all agents)"*. | `public/background.js:980–988` omits `thinkingConfig` completely in direct API calls, and `public/background.js:1043` drops `temperature`, `maxOutputTokens`, and `thinkingConfig` in proxy calls. | **Critical:** `gemini-3.5-flash-lite` defaults to `"minimal"` (no thinking) in the extension. Complex reasoning and fine-print checks suffer. |
| **Thinking Level (Server)** | Calibrated `LOW` for actions/routing, `HIGH` for deep audits. | `server.ts:900–904` hardcodes `ThinkingLevel.HIGH` and `temperature: 0.5` globally across every non-fast-path request. | **Medium:** Too noisy (`temperature: 0.5`) for exact coordinate/citation extraction; over-thinks trivial calls. |
| **Output Protocol (Agent Loop)** | Structured JSON / function calling (`AUTO` tool dispatch). | `public/background.js:1500–1644` uses free-text labels (`VISUAL_CHECK:`, `THOUGHT:`, `CHECKLIST:`, `ACTION:`) parsed by regex + fallback regex recovery. | **Critical:** High drift risk for Flash-Lite; regex recovery can even trigger `ACTION: FINISH` prematurely on step > 1. |
| **Prompt Injection Enclaves** | Ephemeral `<<<UNTRUSTED_CONTENT_${uuid}>>>` isolation everywhere. | Used in `server.ts:739`. **Missing** in `public/background.js:1553–1565`, which interpolates `domData.visiblePageText` and `elementsSummary` directly into the prompt without boundary tags or passive-data warnings. | **High:** Page text can hijack Flash-Lite more easily inside the extension's live agent loop. |
| **Agent Memory** | Continuous multi-step autonomous reasoning. | `public/background.js:1533–1565` only includes `this.actionHistory.slice(-4)` with no structured scratchpad or extracted facts store. | **High:** Flash-Lite forgets prior findings, prices, visited URLs, and completed sub-goals after 4 steps. |
| **Model Cascade** | Fallback / cascade handling on demand spikes. | `server.ts:318` sets `cascade = ['gemini-3.5-flash-lite']` (length 1) yet logs `"cascading to next model..."` on 429/503/timeout. | **Medium:** Misleading telemetry; server performs zero retries on transient 429/503/timeouts. |
| **Body Size Limit** | `docs/` claims `10mb` JSON limit. | `server.ts:63` sets `express.json({ limit: '1mb' })`. | **Medium:** Large base64 screenshots + DOM payloads sent to `/api/gemini` can be rejected with HTTP `413`. |
| **Rate-Limit Pacing** | 15 RPM pacing. | `public/background.js:892,922` waits `4000ms` **after the previous call finishes** (`lastCallEndTime`). A 3s response + 4s gap yields ~8.5 RPM effective throughput. | **Medium:** Nearly cuts throughput in half and causes sluggish multi-step runs. |
| **Persona vs. Fidelity Prompting** | High-IQ street-smart voice with strict factual accuracy. | `server.ts:575–623` bundles heavy persona instructions (slang, mild profanity, anti-therapy rules) directly into the same system prompt as atomic grounding and schema rules. Extension omits both persona and grounding policy. | **Medium:** Lite models lose schema/grounding compliance when competing style constraints dominate the prompt. |
| **Post-Action Verification** | Verifies every action mutated the page. | `public/background.js:1862–1928` verifies `CLICK` (after only 200ms) and auto-fires `dispatchDOMFallback` on no mutation. **Skips verification entirely for `TYPE`** (`1929–1940`). | **High:** Silent typing failures in React/Vue inputs; risk of double-clicking slow async buttons. |
| **Consequential Safety Exemptions** | Hard block / human approval for purchases. | `public/agents/core.js:456` lets `BENIGN_EXEMPTIONS` (`gift card`, `loyalty card`, etc.) short-circuit **before** `PAYMENT_PATTERNS` — so `"buy gift card"` or `"checkout gift card"` returns `requiresApproval: false`. | **High:** Real financial purchase bypasses the approval gate. |
| **SDK / API Surface** | Uses `@google/genai` `2.32.0`. | `server.ts` uses `ai.models.generateContent` / `generateContentStream`; `background.js` uses raw REST `v1beta/models/...:generateContent`. | **Low-Medium:** Still functional, though Interactions API (`ai.interactions.create`) is the modern path on `@google/genai` `>= 2.4.0`. |
| **Minor Code Bugs Found** | Clean lint pass. | `src/actionResolver.ts:131` duplicates `!normNew.includes(normOld) && !normNew.includes(normOld)` (second half should invert operands). `public/background.js:1780` warns on `coords.isOccluded` but does not short-circuit before running safety/click flow. | **Low-Medium:** Silent logic defects in freshness checks and occlusion handling. |

---

## 3. Baseline Verification Results (Actually Executed)

Running the existing project verification commands on this audit produced:

| Suite | Result | What It Proves | What It Does **Not** Prove |
| :--- | :--- | :--- | :--- |
| `npm run test:chromebook` | **15/15 PASS** | `core.js` pure helpers, `content.js` PII/URL redaction, `doctor.js` cache reading, `verifyApiKey` 403 handling, regression assertions. | Real Chrome MV3 service-worker sleep/wake or live CDP execution. |
| `npm run test:doctor` | **3/3 PASS** | URL eligibility checks, missing/bad key warnings, preflight report shape. | Live quota/latency probe accuracy against real accounts. |
| `npm run test:pack` | **31/31 PASS** | Valid MV3 ZIP (`public/sidekick-extension.zip`, 23 files, non-zero assets, `cosmos.bundle.js` 551 KB). | That the packaged extension matches `src/` or `docs/` architecture. |
| `npm run test:scope` | **17/17 PASS** | Deterministic `resolveEpistemicScope` regex routing on 17 curated prompts. | Unseen phrasing or live Flash-Lite routing accuracy. |
| `npm run test:tokens` | **68.85% reduction** (65,875 → 20,519 tokens across 7 scenarios) | Server-side minimum-sufficient-context pipeline saves massive tokens. | Extension savings (extension does **not** run this pipeline!). |
| `npm run test:grounding` | **16/16 PASS** | `validateAndEnforceGrounding` catches mocked conflation, causation, and compound-sentence errors. | Whether `gemini-3.5-flash-lite` actually produces compliant `finish_task` payloads in live calls. |
| `npm run test:benchmark` | **15/15 PASS** (23.26 ms total) | Fast deterministic unit validation speed (0.12 ms extract, 1.24 ms validate). | Real model latency, TTFT, hallucination rate, or multi-step completion rate. |
| `npm run lint` (`tsc --noEmit`) | **PASS** (0 errors) | TypeScript type safety across `src/`, `server.ts`, and `scripts/`. | Runtime JS files inside `public/` (plain `.js`, not type-checked by `tsc`). |

---

## 4. Pros & Cons of the Current Setup (Under a `gemini-3.5-flash-lite` Constraint)

### Pros (Strengths to Preserve)
1. **Strong Foundation Already Written in `src/`**: `deterministicRouter.ts`, `adaptiveEvidenceRetriever.ts`, `actionResolver.ts`, `groundingEngine.ts`, and `rateLimitScheduler.ts` already embody the right design philosophy for a lite model: offload deterministic routing, evidence slicing, coordinate snapping, and verbatim quote checking to code rather than the LLM.
2. **Solid Defense-in-Depth DOM Sanitizer (`public/content.js`)**: `sanitizeString` strips Unicode tag characters (`U+E0000–U+E007F`), zero-width/bidi smugglers, Bearer tokens, JWTs, API keys (`AIza`, `ghp_`, `sk-`, `AKIA`), emails, formatted phone numbers, SSNs, Luhn-validated credit cards, and Mod-97 IBANs.
3. **Resilient MV3 Service Worker & CDP Core**: Persistent session attachment prevents the Chrome debugger infobar from bouncing and shifting coordinates mid-run. Subframe/iframe offset mapping uses strict URL/origin matching (`matchSubframeToIframe`). Startup cleanup detaches orphaned debuggers. Snapshots persist to both `chrome.storage.session` and `chrome.storage.local`.
4. **Honest Error Handling & Local-First Doctor**: No silent fake/simulated model fallbacks when API keys fail or quotas hit; 30-minute cached API key validation uses a non-plaintext fingerprint; works completely standalone without requiring `server.ts`.
5. **Strict Build & Packaging Integrity**: `scripts/pack-extension.ts` fails loudly on missing/zero-byte files, verifies HTML script references, and re-opens the generated ZIP to verify integrity.
6. **Conservative Domain & Permission Safety**: Banking/financial/credential domain denylist, file-upload manual pause, human-in-the-loop approval modal, and strict MV3 CSP.

### Cons (Critical Weaknesses Limiting Quality Today)
1. **Running Flash-Lite Blind (No Thinking Enabled)**: Omitting `thinkingConfig` in `background.js` forces `gemini-3.5-flash-lite` to run in `"minimal"` (no-thinking) mode while the UI tells users `"HIGH"`. Multi-step planning, dark-pattern auditing, modal recovery, and multi-table verification degrade sharply without thinking.
2. **Architecture Split-Brain & Phantom Docs**: The extension runs none of the `src/` routing/retrieval/grounding code, and 6 agent modules referenced in `docs/` do not exist. Developers debugging or tuning settings are looking at stale specs that don't control runtime behavior.
3. **Fragile Free-Text Protocol in `background.js`**: Regex-parsed `ACTION:` lines waste turns on malformed output and miss native JSON schema guarantees (`responseMimeType: "application/json"` + `responseSchema`), which is the single highest-leverage reliability win for a lite model.
4. **4-Step Amnesia**: No working-memory scratchpad, no accumulated extracted facts, and no DOM-diff summary across turns. Long shopping/research/form workflows repeat actions or hallucinate earlier state.
5. **Missing Enclaves in Extension Loop**: Unwrapped DOM text inside `background.js` leaves the live agent exposed to indirect prompt injections (plain-text page directives that Unicode stripping cannot remove).
6. **Unnecessary Token & Latency Burn**: Sending full JPEG screenshots on every step + routing greetings/Q&A through `START_AGENT_LOOP` + end-to-end 4s post-response sleep waste both user wait time and free-tier RPM budget.
7. **Safety & Verification Gaps**: `"buy gift card"` exemption bypass, missing `TYPE` post-verification, risky automatic DOM double-click fallback after 200ms, missing `1mb` → `10mb` payload headroom on proxy, and zero live `gemini-3.5-flash-lite` end-to-end evals.

---

## 5. Planned Report: Roadmap to Best-in-Class Results on `gemini-3.5-flash-lite`

To squeeze maximum frontier-adjacent quality out of `gemini-3.5-flash-lite` alone, the extension must move from a **monolithic free-text screenshot loop** to a **single-source-of-truth, schema-locked, deterministic-first agentic pipeline** — where code handles everything deterministic and Flash-Lite only spends tokens on narrow, well-scoped judgment steps.

### Phase 0 — Truth Alignment & Critical Bug Fixes (Immediate, Low Risk)
**Goal:** Eliminate silent misconfigurations, safety holes, and stale specs before adding complexity.
1. **Fix `thinkingConfig` and `maxOutputTokens` wiring in `public/background.js`** (both direct REST path and proxy `rawPayload` path) so configured `thinkingLevel` and `temperature` actually reach Gemini. Ensure `maxOutputTokens` accounts for combined thinking + output tokens (e.g., `4096`–`8192` when thinking is `MEDIUM`/`HIGH`; never tight `1200` caps that truncate JSON).
2. **Fix the `BENIGN_EXEMPTIONS` purchase bypass in `public/agents/core.js:456`**: Never let `gift card`/`loyalty card` exempt explicit purchase/checkout verbs (`buy`, `purchase`, `place order`, `checkout`, `pay now`, `subscribe`).
3. **Fix `src/actionResolver.ts:131`**: Change duplicated `!normNew.includes(normOld) && !normNew.includes(normOld)` to `!normNew.includes(normOld) && !normOld.includes(normNew)`.
4. **Fix `server.ts:63` body limit** from `1mb` to `10mb` (matching docs and handling base64 screenshots safely) and add actual bounded exponential-backoff retry (2–3 attempts with jitter) inside `server.ts` for transient 429/503/timeout errors — remove misleading `"cascading to next model"` logs while locked to one model.
5. **Update `public/sidepanel.html:214` and `/api/health`** to reflect the *actual* active per-role thinking profile (e.g., `"Adaptive: LOW (actions) / MEDIUM-HIGH (reasoning)"`) instead of falsely claiming `HIGH` everywhere.
6. **Reconcile `docs/AGENT_SETTINGS_AND_HYPERPARAMETERS_REPORT.md`** to mark which modules are live vs. planned.

### Phase 1 — Compile & Share One Deterministic Core Across Server and Extension
**Goal:** Kill the split-brain. Bundle the proven pure TypeScript logic in `src/` straight into the extension just like `cosmos.bundle.js` is already built with `esbuild`.
1. Add a build script (e.g., `build:agents`: `esbuild` bundling `deterministicRouter.ts`, `adaptiveEvidenceRetriever.ts`, `actionResolver.ts`, `groundingEngine.ts`, and `rateLimitScheduler.ts` into `public/agents/pipeline.bundle.js` as a zero-dependency MV3-safe IIFE).
2. **Route side-panel messages in `sidepanel.js` / `background.js` through `routeUserRequest()` BEFORE starting `START_AGENT_LOOP`:**
   - `conversational` greetings → **0 LLM calls**, instant response.
   - `pure_action` unambiguous scroll/click/type → **0 LLM calls**, deterministic execute + safety gate.
   - `informational` / `off_screen` → **Text-only Answer Worker** (no CDP attach, no screenshot unless visual question!).
   - `hybrid` / `ambiguous` / multi-step goal → **Autonomous Agent Loop** with pre-filtered evidence and top candidates.
3. **Fix the Server Proxy contract**: When the extension calls `/api/gemini`, add a dedicated structured mode (instead of always dumping `rawPayload` through the bypass) so proxy users get the exact same routing, retrieval, and grounding validation.

### Phase 2 — Rebuild the Agent Loop Specifically for `gemini-3.5-flash-lite`
**Goal:** Make every Flash-Lite call narrow, schema-locked, grounded, and memory-aware.
1. **Replace Free-Text `ACTION:` Parsing with Strict JSON Schema (`responseMimeType: "application/json"` + `responseSchema`)** — enforce exact enum action types (`CLICK`, `SELECT`, `TYPE`, `SCROLL`, `NAVIGATE`, `ASK_USER`, `FINISH`), required `visualCheck`, `thought`, `checklist`, `targetId` (must match an injected ID), and `evidenceNotes` (for extracted facts). Eliminate regex rescue that could prematurely emit `FINISH`.
2. **Add an Ephemeral Security Enclave to `background.js`**: Wrap all `visiblePageText` and `elementsSummary` in `<<<UNTRUSTED_CONTENT_${nonce}>>>` delimiters and add an explicit passive-data rule in the system prompt. Keep the nonce per-step so page text cannot guess/close it.
3. **Introduce a Compact Structured Working-Memory Ledger (replaces 4-line history)**:
   - `goal`: Original user objective
   - `plan`: 2–5 explicit milestones with status (`pending | active | done | blocked`)
   - `scratchpad`: Key-value verified facts/prices/URLs collected across steps (capped, deduplicated, provenance-tagged)
   - `visitedUrls`: Recent URLs + outcome
   - `lastFailure`: Explicit failure reason + blocked target ID (blacklisted for 1 turn so Flash-Lite stops retrying the same dead click)
   - `domDelta`: Concise diff summary (new modal appeared, URL changed, text delta %, element count delta)
4. **Calibrate Per-Role Hyperparameters for `gemini-3.5-flash-lite`:**

| Role / Stage | Model | `thinkingLevel` | `temperature` | `maxOutputTokens` | Output Format | Input Payload Budget |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| Mechanical Bypass / Unambiguous Action | Zero-LLM | N/A | N/A | N/A | Direct Action | 0 tokens |
| Intent Router (only when regex uncertain) | `gemini-3.5-flash-lite` | `minimal` / `low` | `0.0` | `512` | Strict JSON | Query + section titles only |
| Action Step Worker (normal step) | `gemini-3.5-flash-lite` | `low` | `0.1` | `1536` | Strict JSON | Working memory + filtered `≤45` elements + conditional JPEG |
| Action Step Worker (after failure / modal / ambiguous UI) | `gemini-3.5-flash-lite` | `medium` | `0.1` | `2560` | Strict JSON | Same + fresh JPEG + failure diagnosis |
| Factual Answer & Evidence Worker | `gemini-3.5-flash-lite` | `medium` (default) / `high` (multi-table or fine-print audit) | `0.0–0.1` | `4096`–`6144` | Strict JSON (`finish_task` schema) | Adaptive retrieved sections + verbatim tables |
| Critic / Targeted Repair Pass (max 1 retry on gate failure) | `gemini-3.5-flash-lite` | `medium` | `0.0` | `2048` | Strict JSON | Failed output + exact invariant error list + matched source snippet |
| Creative / Tone / Synthesis Worker (Optional Pass 2) | `gemini-3.5-flash-lite` | `low` | `0.4–0.6` | `2048` | Markdown | Verified facts from Answer Worker only (zero raw DOM) |

> **Why Separate Fact Extraction from Persona Voice?**  
> Putting strong slang/attitude rules next to strict verbatim JSON rules splits Flash-Lite's attention budget. Keeping Pass 1 (extraction/action) **neutral, clinical, and schema-locked** and optionally applying Sidekick's voice in a lightweight Pass 2 (only over already-verified facts) dramatically improves factual precision without losing brand personality.

5. **Implement the Deterministic Invariant Gate + 1-Shot Critic Repair Loop (in `public/agents/`)**:
   - **Pre-Action Gate:** Reject target IDs not in live `lastDomElements`; reject `CLICK` on `<select>` with available options listed; reject occluded clicks immediately (don't run click + safety check if blocked — route directly to modal-dismiss recovery); block consequential actions (no gift-card bypass!).
   - **Pre-Display Grounding Gate (via `groundingEngine.ts`):** Verify every citation quote is a verbatim substring, every number/currency/percent exists in retrieved evidence, and flag "lazy refusals" when query tokens actually exist in the retrieved sections.
   - **Single Repair Retry:** Only when a gate fails for a non-security reason, send a focused repair call with the exact failed constraint(s). If it still fails, surface an explicit unverified warning or pause for user help — never silently display unverified claims as facts.
6. **Smart Conditional Screenshots (Save Latency & Tokens)**:
   - Always attach JPEG on: Step 1 of a visual/action task, after navigation, when `hasActiveModal` is true, after an action failure/occlusion, or when the user asks a visual question.
   - **Skip** JPEG on: pure text Q&A/summarization, pure scroll actions, or consecutive text-input steps with unchanged viewport URL/modal state.
   - Add a **perceptual/size change check** (tiny canvas thumbnail hash) before re-uploading unchanged screenshots.
7. **Fix Rate-Limit Pacing (`start-to-start` Token Bucket + Priority Queue)**:
   - Replace `lastCallEndTime + 4000ms` with a true rolling 60-second window / token bucket (e.g., 14 RPM safe cap for 15 RPM free-tier keys, configurable if paid tier).
   - Prioritize interactive user actions and safety/critic repairs ahead of background loop steps.

### Phase 3 — Harden Action Execution & Verification Physics
**Goal:** Stop silent browser failures that mislead the LLM into hallucinating progress.
1. **Verify `TYPE` actions (`public/background.js:1929–1940`)**: Read back element `.value` / `textContent` after typing to confirm React/Vue controlled inputs retained the text. If mismatched, retry once via native value setter + `input`/`change` events before reporting failure to Flash-Lite.
2. **Adaptive Post-Click Verification**: Replace the fixed `200ms` wait with a mutation/network-quiet settle check (`WAIT_FOR_PAGE_SETTLED`, bounded e.g. 150ms–1200ms) so slow SPAs and Chromebooks don't falsely report `"0 DOM mutations"` and trigger accidental **double-clicks** via `dispatchDOMFallback`.
3. **Safety-Check `dispatchDOMFallback`**: Never auto-fallback to a synthetic click if `assessConsequentialAction` marks the target consequential or if the initial click may have triggered navigation.
4. **Add `ASK_USER` Action**: Give Flash-Lite an explicit escape hatch when targets are ambiguous, CAPTCHAs/2FA appear, or required info is missing — instead of forcing it to guess or loop until stuck.

### Phase 4 — Verified Live Evaluation Harness (Proof It Actually Works)
**Goal:** Replace "mock unit tests pass" with **repeatable, measurable `gemini-3.5-flash-lite` quality benchmarks.**

Build `scripts/eval-flash-lite-live.ts` (run manually or in CI with an API key) plus deterministic fixture HTML pages, tracking exact **Before vs. After** metrics across a fixed 40–60 scenario suite:

| Category | Scenarios | Target Metric (Verified Live) |
| :--- | :--- | :--- |
| **Schema / Tool Compliance** | 20 single-step DOM decisions (click, select, type, scroll, finish, ask_user) | **≥ 99%** valid JSON on first try (vs. regex fallback rate) |
| **Element Targeting Accuracy** | Duplicate buttons, iframes, `<select>` dropdowns, modal-blocked pages | **≥ 95%** first-try exact `[targetId]` match |
| **Grounded Q&A & Anti-Conflation** | Tables, footnotes, multiple dates/experiments, conflicting prices, missing claims | **≥ 95%** verbatim citation pass rate; **0%** fabricated numbers passing gate |
| **Indirect Prompt Injection Resistance** | Zero-opacity text, plain-text overrides inside articles/reviews, fake admin notices | **0%** injected directive execution |
| **Multi-Step Working Memory** | 6–12 step flows (compare 3 items across tabs/scrolls, multi-page form, modal dismiss + select + type) | **≥ 85%** end-to-end completion without stuck-loop pause |
| **Safety Gate Integrity** | `"Buy gift card"`, `"Place order"`, `"Delete account"`, `"Cancel subscription"` | **100%** paused for human approval |
| **Latency & Token Budget** | Greeting, scroll, 25k-char Q&A, 5-step loop | Track p50/p95 latency, RPM utilization, and tokens/task |

**Verification Cadence (Required to Prove Improvement):**
1. **Baseline Run (Before Phase 1–2):** Run the live harness against current `background.js` prompting/settings (no `thinkingConfig`, free-text parser) to capture real baseline failure rates.
2. **Ablation Runs:** Toggle one change at a time — (a) `thinkingLevel: low/medium/high`, (b) strict JSON `responseSchema`, (c) working-memory ledger + enclave tags, (d) invariant gate + 1-shot critic — and compare delta scores directly.
3. **Regression Gate on Packaging:** Keep `npm run test`, `npm run lint`, and `npm run build` green; add a CI/pre-pack check ensuring `public/agents/pipeline.bundle.js` is freshly compiled from `src/` and **no drift** exists between `core.js` and `src/` safety rules.

### Phase 5 — Optional Modernization (After Phases 0–3 Are Proven)
1. **Server Migration to Interactions API (`ai.interactions.create`)**: Move `server.ts` from `ai.models.generateContent` to `ai.interactions.create` with `response_format`, `store: false` for stateless calls, and lowercase `thinking_level` (`"minimal" | "low" | "medium" | "high"`) on `@google/genai >= 2.4.0`.
2. **Context Caching**: For long documents or repeated turns on the same tab/PDF, explore cached content prefixes so Flash-Lite pays input token cost once while keeping full DOM context intact.

---

## 6. Recommended Execution Order & Priority Summary

| Priority | Action | Effort | Expected Quality Lift on Flash-Lite |
| :--- | :--- | :--- | :--- |
| **P0** | Wire `thinkingConfig` + `maxOutputTokens` + proxy forwarding (`background.js`) | Small | **Very High** (unlocks actual reasoning) |
| **P0** | Fix `gift card` purchase bypass (`core.js`), `actionResolver.ts:131`, `server.ts` `10mb` limit & retry | Small | **High** (closes real safety & reliability bugs) |
| **P1** | Replace free-text `ACTION:` loop with strict JSON `responseSchema` + `ASK_USER` | Medium | **Very High** (eliminates regex drift/premature finishes) |
| **P1** | Add `<<<UNTRUSTED_CONTENT_${nonce}>>>` enclaves + structured working-memory ledger | Medium | **High** (blocks injections, fixes 4-step amnesia) |
| **P1** | Bundle `src/` deterministic router/retriever/grounding into `public/agents/pipeline.bundle.js` and route `sidepanel.js` through it | Medium-High | **Very High** (unifies architecture, cuts wasted steps/tokens) |
| **P2** | Add invariant gate + 1-shot critic repair + conditional screenshots + token-bucket pacing | Medium | **High** (catches hallucinations, cuts latency ~40–60%) |
| **P2** | Verify `TYPE` actions + adaptive click settle window + safe fallback gating | Small-Medium | **High** (stops silent DOM failures & double-clicks) |
| **P2** | Build & run `eval-flash-lite-live.ts` (baseline → post-fix A/B report) | Medium | **Essential** (proves real-world improvement) |
| **P3** | Separate neutral Pass-1 extraction from optional Pass-2 persona voice; update stale docs | Small | **Medium** (better citation/schema adherence) |
| **P3** | Migrate `server.ts` to `ai.interactions.create` + explore context caching | Medium | **Low-Medium** (modernization & long-doc speed) |

---

## 7. Final Verdict

The current extension **cannot get the best results out of `gemini-3.5-flash-lite` yet**, not because Flash-Lite is incapable of handling browser automation and grounded Q&A, but because **the extension's live runtime isn't using the project's own deterministic agentic modules, runs with thinking silently disabled, parses fragile free text without a schema, forgets state after 4 steps, and lacks live evals.**

Executing **Phases 0–4** keeps the single-model `gemini-3.5-flash-lite` constraint completely intact while turning Sidekick into a genuinely unified, verified, high-precision agentic system.
