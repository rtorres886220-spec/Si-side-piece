# Sidekick Chromebook Reliability & Core Feature Fix Plan

This plan provides exact, non-vague specifications to resolve every functional, ChromeOS lifecycle, privacy, and wiring issue reported for the Sidekick extension while strictly preserving the existing UI, 3D globe, and typography untouched.

### User Review & Critical Decisions

> [!IMPORTANT]
> **Confirmed Choices Applied Across This Plan**
> - **AI Model Lock**: Keep `gemini-3.5-flash-lite` locked only everywhere (no model selector, no automatic fallback to other models). Reliability is improved through accurate error classification, abortable timeouts, and smart retry rules.
> - **Tab Grouping & Isolation Default**: Tab grouping is strictly optional and **Strict Group Isolation is OFF by default**. No silent auto-grouping into `"Si"` on the first prompt; Unbind Group cleanly disables isolation and syncs state.
> - **Dead Code & Unwired Features**: Remove all unused multi-agent and survey modules, update packaging/tests accordingly, and wire the core user-facing features (Onboarding, Sludge Auditor + Disinfect, Click-to-Cancel, grounded `/summarize` with click-to-locate citations, and Selection Quote Banner).
> - **UI, 3D Globe & Typography Freeze**: **Zero changes** will be made to the 3D globe engine, bundled WebGL renderer, visual styling, colors, blur layers, panel height/layout CSS, button visibility CSS, animation throttling CSS, or `font-weight: 200` typography.

> [!WARNING]
> **Items Intentionally Left Unchanged Per Your UI/Globe/Typography Preference**
> The following Chromebook issues from your original list directly require changing the 3D globe, typography, CSS blur, or layout rules, so they are **explicitly excluded** from implementation:
> - Idle 3D particle globe sample count (32,000+ points), atmosphere/star counts, antialiasing, shader complexity, GPU power preference, and 60 FPS loop
> - Adding `webglcontextlost` modifications to the 3D globe bundle
> - Changing fixed-height panel clipping / banner stacking layout CSS on `1280×720` and `1366×768` screens
> - Changing ultra-thin `font-weight: 200` typography, override rules on `<strong>`/`<b>`, slate contrast, or brightness values
> - Changing the CSS CPU-throttling rule that pauses visual animations during active runs
> - Unhiding the `/` slash trigger button in CSS (users can still open the slash menu by typing `/` in the prompt input)
>
> Non-visual Chromebook improvements (coordinate scaling for zoom/DPI, stopping idle background keep-alive pings, lazy DOM observers, ChromeOS non-HTML target detection, and sleep/wake recovery) **are** fully included below.

---

### 1. Overview & Core Concept

- **What It Does**: Sidekick is a Manifest V3 browser companion for Chrome and ChromeOS that runs in the side panel, answers grounded questions about the current tab, audits deceptive UI patterns, and executes user-supervised browser actions via Chrome DevTools Protocol (CDP) and Gemini (`gemini-3.5-flash-lite`).
- **Target Audience / Persona**: Everyday Chromebook and desktop Chrome users—including users on budget, school, or enterprise-managed devices—who need predictable setup, trustworthy privacy guarantees, responsive Stop/Resume controls, and no surprise tab lockouts or quota drain.
- **Key Value**: Eliminates background API quota burn, flashes of the yellow debugger bar on normal browsing, bypassed approval gates, unredacted autonomous data leaks, lost replies, and sleep/wake deadlocks—without altering a single pixel of Sidekick's existing visual aesthetic.

---

### 2. User Experience & Visual Design

#### Key User Flows (End-to-End)

1. **First Launch & Onboarding**:
   - When no API key and no Server Proxy URL exist in local storage, the existing onboarding card becomes visible inside the empty state.
   - User pastes their Gemini API key and clicks Save (or configures a custom HTTPS proxy in Settings).
   - Sidekick validates the key once, caches the result locally with a 30-minute TTL, hides the onboarding card, and runs a quiet local preflight without attaching the debugger or sending extra API calls.
2. **Everyday Browsing (Idle State)**:
   - Switching tabs, scrolling, or loading pages sends **zero** Gemini API requests, attaches **zero** debuggers (no yellow banner flash), keeps **zero** persistent `MutationObserver` listeners running, and sends **zero** keep-alive pings from the side panel.
3. **Optional Tab Grouping**:
   - Sending a first prompt never moves tabs into a `"Si"` group and never enables Strict Group Isolation.
   - If the user chooses to open the Tab Group drawer and bind/create a group, isolation remains OFF until explicitly toggled ON.
   - Clicking **Unbind Group** clears the group binding, turns isolation OFF, and updates all listeners immediately.
4. **Active Autonomous Task**:
   - Before attaching CDP, Sidekick checks the domain denylist and detects unsupported ChromeOS surfaces (PDF viewer, `chrome://`, Android/Linux apps, OS pickers).
   - After attaching the debugger, it waits for the ~36–40px debugger banner layout shift to settle before reading coordinates and screenshots.
   - Every outgoing autonomous DOM snapshot redacts PII and masks password/payment fields.
   - Risky clicks and form actions pause for approval using the element's **actual visible label and attributes**, storing the full execution payload (text, Enter flag, iframe ID).
   - Clicking **Stop** cancels in-flight HTTP requests immediately, exits any 429 countdown wait, blocks queued actions via a run token, cleans up page overlays, and detaches the debugger without interfering with a newly started run.
5. **Core Wired Slash Features & Selection Context**:
   - **`/summarize`**: Extracts full PII-sanitized page text, asks `gemini-3.5-flash-lite` for structured paragraphs paired with verbatim quotes, and renders clickable citation links that scroll to and highlight the source quote without breaking React/Vue DOM trees.
   - **`/sludge-audit`**: Scans the page for deceptive fees, hidden opt-ins, and dark patterns; displays findings with a user-confirmed **Disinfect (Uncheck Fees)** action (or a clear message when none are detected).
   - **`/cancel-helper`**: Detects cancellation controls, pauses behind a mandatory confirmation gate showing the exact target label and domain, and clicks only after explicit approval.
   - **Selection Quote Banner**: Automatically checks the active tab for highlighted text when the panel opens, the tab changes, or the prompt input gains focus; shows the snippet with a dismiss button and attaches it as context to the next message.
6. **History, New Chat & Sleep/Wake Recovery**:
   - **New Chat** opens a fresh conversation session while keeping earlier conversations saved and selectable in the History drawer.
   - If ChromeOS sleeps or the MV3 service worker restarts mid-task, reopening the panel cleanly transitions the interrupted run to `PAUSED_FOR_USER` (never stuck pretending to run) and offers a working **Resume** button.
7. **Keyboard & Diagnostic Controls**:
   - Pressing `Escape` closes the topmost open drawer/modal/menu first; it only stops an active run when no overlay is open.
   - The hidden Diagnostic Copilot no longer opens on bare `` ` `` or `~`; it opens via `Ctrl+Shift+D` (`Cmd+Shift+D` on macOS) or an explicit trigger inside Doctor/Settings.

#### Visual Identity & Theme

- **Unchanged by explicit user instruction**: Existing dark atmospheric aesthetic, color palette, `font-weight: 200` typography, CSS blur layers, fixed side-panel geometry, animation throttling class, and 3D particle globe remain 100% unmodified.
- **Interactive Feedback & Motion**: Functional state updates (new messages, onboarding status, pause/resume labels, approval summaries, citation highlights, error messages) operate strictly through existing DOM elements, message slots, and text/state bindings with zero stylesheet rewrites.

---

### 3. Key Product Decisions & Trade-Offs

- **Lock `gemini-3.5-flash-lite` With Smarter Errors**
  - *Chosen Approach*: Keep `gemini-3.5-flash-lite` as the sole model across extension and proxy; classify failures cleanly (`MODEL_UNAVAILABLE`, `INVALID_KEY`, `RATE_LIMITED`, `SERVER_OVERLOADED`, `PROXY_UNREACHABLE`, `PROXY_TIMEOUT`, `ABORTED`, `MISSING_KEY`).
  - *Why*: Matches user instruction strictly and avoids unpredictable behavior shifts across different models while preventing wasted retries on permanent failures.
  - *Alternatives Considered*: Multi-model fallback chain or model picker (rejected per user choice).

- **Optional Tab Grouping With Isolation OFF by Default**
  - *Chosen Approach*: Stop auto-grouping on first prompt; default `sidekickGroupIsolationEnabled` to `false`; reset it to `false` on unbind or group deletion.
  - *Why*: Prevents surprise tab movement and accidental self-lockout when switching tabs during normal Chromebook browsing.
  - *Alternatives Considered*: Forced auto-grouping with a warning toast (still disruptive; rejected per user choice).

- **Wire Core Features & Delete Dead Multi-Agent Code**
  - *Chosen Approach*: Remove all unused multi-agent and survey modules (~218 KB) and their dead handlers; wire Onboarding, Sludge Audit + Disinfect, Click-to-Cancel, grounded `/summarize` + citations, Selection Quote Banner, and optional minimal JS for wordmark rename and speech cancellation.
  - *Why*: Cuts extension size, eliminates the triple-toggle survey bug permanently, removes stale test references, and turns existing dead UI into working capabilities.
  - *Alternatives Considered*: Leaving dead modules bundled or stripping all slash commands (rejected per user choice).

- **Remove `upload_file` From Advertised Tools**
  - *Chosen Approach*: Remove `upload_file` from server tool definitions and prompt instructions; if an autonomous task hits `<input type="file">`, pause with `PAUSED_FOR_USER` and instruct the user to select the file manually.
  - *Why*: Browser extensions on ChromeOS cannot silently read arbitrary local OS file paths or automate native ChromeOS file pickers.

- **Non-Destructive Citation Highlighting**
  - *Chosen Approach*: Use the CSS Custom Highlight API (`CSS.highlights`), with a floating geometry-based outline overlay fallback.
  - *Why*: Eliminates DOM mutations (`surroundContents`) that break React, Vue, and Svelte hydration on modern web apps.

- **Accurate Privacy & Security Claims (Plain-Language Safeguards)**
  - Redact emails, SSNs, card-like numbers, tokens, and sensitive URL query parameters inside the autonomous DOM extractor, and mask/skip password, hidden, email, telephone, and payment fields so typed secrets are never transmitted.
  - Correct Doctor and Privacy Policy copy to accurately state that API keys live unencrypted in Chrome's local extension storage on this device profile, that screenshots capture visible pixels (so users should avoid keeping sensitive details visible), and remove claims about nonexistent toggles.
  - Enforce strict extension Content Security Policy (`script-src 'self'`, `base-uri 'none'`, no inline `onclick` in the privacy page) while allowing `https:` custom proxy URLs plus loopback HTTP.

---

### 4. Technical Architecture & Data Strategy

#### System Architecture

```text
┌──────────────────────────────────────────────────────────────────────┐
│                      Sidekick Side Panel UI                          │
│  Onboarding · Chat (Multi-Session) · Slash Commands · Quote Banner   │
│  Tab Group Drawer · Doctor · Settings · Approval · History · Resume  │
│  [Existing 3D Globe, CSS, Typography & Visuals: 100% UNCHANGED]      │
└───────────────────────────────┬──────────────────────────────────────┘
                                │ chrome.runtime messages
                                │ (keep-alive PING only while RUNNING / PAUSED_429)
                                ▼
┌──────────────────────────────────────────────────────────────────────┐
│               Background Service Worker (MV3)                        │
│  ┌─────────────────────┐  ┌───────────────────────────────────────┐  │
│  │ Autonomous Engine   │  │ Safety, Domain & Tab Guard            │  │
│  │ • monotonic runId   │  │ • denylist check (incl. child tabs)   │  │
│  │ • AbortController   │  │ • real element metadata safety gate   │  │
│  │ • 30s fetch timeout │  │ • optional tab group (isolation OFF)  │  │
│  │ • loop signature    │  │ • tab.active enforced screenshots     │  │
│  │ • delimiter parser  │  │ • orphaned CDP detach on wake         │  │
│  └──────────┬──────────┘  └───────────────────────────────────────┘  │
│             │                                                        │
│  ┌──────────▼──────────┐  ┌───────────────────────────────────────┐  │
│  │ Model Transport     │  │ Persistent State (chrome.storage)     │  │
│  │ gemini-3.5-flash-   │  │ • settings + normalized proxy URL     │  │
│  │ lite ONLY (direct   │  │ • cached API validation (30m TTL)     │  │
│  │ or normalized HTTPS │  │ • multi-session chat history          │  │
│  │ / loopback proxy)   │  │ • resumable run snapshot (local)      │  │
│  └─────────────────────┘  └───────────────────────────────────────┘  │
└───────────────────────────────┬──────────────────────────────────────┘
                                │ CDP + scripting (allFrames: true)
                                ▼
┌──────────────────────────────────────────────────────────────────────┐
│                 Content Script (Top Frame + Iframes)                 │
│  • Lazy MutationObserver/scroll/resize (auto-disconnect after 10s)   │
│  • Re-injection teardown handle (window.__SIDEKICK_CLEANUP__)        │
│  • PII-redacted adaptive DOM extractor + sensitive-field masking     │
│  • Exact iframe matching + separate local/top-level coordinates      │
│  • CSS.highlights citation locator + CLEANUP_OVERLAYS handler        │
│  • Sludge Auditor / Disinfect · Click-to-Cancel · Selection Quote    │
└──────────────────────────────────────────────────────────────────────┘
```

#### Storage & Data Model (`chrome.storage.local`)

| Storage Key | Shape / Purpose |
| :--- | :--- |
| `geminiApiKey` | Raw string stored locally on the Chrome profile (documented accurately as unencrypted local extension storage). |
| `serverProxyUrl` | Normalized string (`trim()`, trailing slashes stripped, `https:` or loopback `http://localhost` / `127.0.0.1` / `[::1]` only). |
| `sidekickApiKeyValidation` | `{ keyFingerprint, ok, errorCode, message, checkedAt }` — 30-minute TTL cache preventing tab-switch API spam. |
| `sidekickManagedGroupId` | `number | null` — optional user-bound Chrome tab group ID. |
| `sidekickGroupIsolationEnabled` | `boolean` — defaults to `false`; reset to `false` on Unbind Group or group close. |
| `sidekickConversations` | Array of up to 30 sessions: `{ id, title, createdAt, updatedAt, messages: [...] }` (capped at 80 messages per session). |
| `sidekickActiveConversationId` | `string | null` — currently displayed thread across panel closes and browser restarts. |
| `sidekickAgentSnapshot` | Resumable snapshot persisted to `chrome.storage.local`: `{ runId, tabId, objective, currentStep, maxSteps, startTime, actionHistory, lastActionFailure, status, pauseReason, updatedAt }`. Ephemeral `pendingApproval` coordinates are cleared on browser restart if the tab no longer exists. |
| `sidekickCustomTitle` | Optional custom wordmark label entered via inline rename. |

---

#### Exact Issue-by-Issue Fix Specification

##### A. Setup & First-Launch
1. **Locked single AI model (`gemini-3.5-flash-lite`)**: Keep the model locked across the extension and proxy server. Add centralized error classification so `404` reports `MODEL_UNAVAILABLE`, `400`/`401`/`403` reports `INVALID_KEY`, `429` reports `RATE_LIMITED`, `500`/`502`/`503`/`504` reports `SERVER_OVERLOADED`, `AbortError` reports `ABORTED`, and unreachable proxy requests report `PROXY_UNREACHABLE`.
2. **First-run onboarding card**: Reveal the onboarding card inside the empty state whenever both `geminiApiKey` and `serverProxyUrl` are empty. Wire key input + Save button to validate via the Doctor API key checker, display inline errors on failure, persist key + validation cache on success, hide the card, and run local preflight only.
3. **Custom proxy URLs blocked by CSP**: Update `content_security_policy.extension_pages` `connect-src` to:
   `https://generativelanguage.googleapis.com https: http://localhost:* http://127.0.0.1:*`
   Keep `script-src 'self'`, `img-src 'self' data:`, `font-src 'self'`, and `base-uri 'none'` strictly unchanged. Remote insecure `http://` proxies remain blocked.
4. **Trailing slash breaking Diagnostic Server checks**: Introduce one shared `normalizeProxyUrl(raw)` helper (`raw.trim().replace(/\/+$/, "")` plus protocol validation) used by background calls, health checks, and diagnostic chat requests so `//api/health` and `//api/diagnostic-chat` can never be formed. Add an 8-second `AbortController` timeout to health and diagnostic chat fetches.
5. **Misleading error when proxy fails**: When `serverProxyUrl` is configured and `fetch()` fails due to network/CORS/DNS/HTTP error/timeout, emit `PROXY_UNREACHABLE` / `PROXY_TIMEOUT` / `PROXY_HTTP_ERROR` showing the normalized proxy URL and concrete troubleshooting guidance. Never emit `MISSING_KEY` when a proxy URL is set.
6. **Unpacked ZIP warnings & folder loss**: Preserve explicit permanent-folder extraction instructions inside the extension download UI and packager output (do not load directly from a mounted ZIP archive; deleting Downloads breaks ChromeOS installs). Add `chrome.runtime.onInstalled` default seeding and a concise compatibility note explaining developer-mode banners.
7. **Managed / school / work Chromebooks**: Document enterprise/school admin restrictions clearly (Developer Mode disabled, `debugger` permission blocked, AI endpoints firewalled) and surface explicit permission/policy error codes when `chrome.debugger.attach()` fails with a managed-policy error.

##### B. Active Use Bugs
8. **Tab switches & page loads burning API quota**: Remove automatic live API test requests (`"hi"`) from `tabs.onActivated` and `tabs.onUpdated` preflight listeners. Use the 30-minute cached `sidekickApiKeyValidation` result during passive browsing. Trigger a live validation ping **only** on: (a) saving a new key, (b) clicking **Retest System**, (c) opening the Doctor drawer with a missing/expired cache, or (d) user-initiated diagnostics after an API failure.
9. **Yellow debugger bar flashing on every tab switch**: Remove automatic `chrome.debugger.attach()` + `detach()` from background tab-switch and page-load preflight. Only run the live debugger probe on explicit **Retest System** clicks—and skip attaching if an agent run already holds an active debugger target (`activeDebuggerTabId != null`), reporting that the debugger is currently in use.
10. **Silent forced `"Si"` tab grouping & lockout**: Remove automatic `addTabToManagedGroup(tab.id)` from autonomous loop `start()`. Default `sidekickGroupIsolationEnabled` to `false` inside `createOrBindGroup()` and initialize the isolation toggle with `s.isolationEnabled === true`.
11. **"Unbind Group" leaving isolation ON**: Clicking **Unbind Group** must remove `sidekickManagedGroupId`, set `sidekickGroupIsolationEnabled: false`, broadcast `TAB_GROUP_STATE_UPDATED`, and sync toggle UI immediately. Mirror the same reset inside `chrome.tabGroups.onRemoved` when the bound group is closed. Guard "New Tab in Group" against missing `tab?.id` and `chrome.runtime.lastError`.
12. **Agent hijacking unrelated new tabs**: Gate `chrome.tabs.onCreated` migration strictly: require (a) active `RUNNING` status, (b) a recent agent `CLICK` or `NAVIGATE` action within the last 4 seconds (`lastNavigationActionAt`), (c) wait up to 3 seconds for a committed non-blank URL, and (d) run `checkDomainAllowed(newUrl)` **before** migrating or attaching the debugger. Do not auto-group child tabs unless the user opted into a managed group with isolation enabled.
13. **Persistent debugger bar shifting click targets**: After `chrome.debugger.attach()`, wait one animation frame plus 120ms layout settle before reading element rectangles or capturing the first screenshot. Always detach cleanly on stop, finish, error, tab close, window close, and worker recovery.
14. **Tab switching blinding agent / wrong-tab screenshots**:
    - Main loop screenshot helper: when `!tab.active`, keep running with sanitized DOM text while setting `screenshotStatus: "PAUSED_TAB_UNFOCUSED"` and showing a clear inline notice in the side panel.
    - Standalone `captureTabScreenshot(tabId)`: stop ignoring `tabId`. Look up `chrome.tabs.get(tabId)`, confirm `tab.active === true`, pass `tab.windowId` to `chrome.tabs.captureVisibleTab(tab.windowId, ...)`, and return `{ success: false, error: "TARGET_TAB_NOT_ACTIVE" }` if another tab is focused.
15. **Safety approval gate bypassed**: Before dispatching `CLICK` (or Enter-key submit), resolve the real element metadata from the extracted interactive element list (visible text, `aria-label`, `title`, `name`, `href`, `type`, `role`, `id`, nearby label) and verify live via the content script—never inspect `[button_12]` alone. Match both payment/financial actions (`place order`, `complete purchase`, `pay now`, `buy now`, `confirm order`, `authorize`, `send money`, `transfer`, `checkout`, `subscribe`) and destructive/irreversible actions (`delete account`, `permanently delete`, `cancel subscription`, `confirm cancellation`, `remove permanently`, `revoke access`, `submit application`, `send email`, `post publicly`). Display the human-readable label, target domain, and exact payload on the approval prompt.
16. **Approved pending action losing text / iframe / crashing**:
    - Store complete payload in `pendingApproval`: `{ approvalId, runId, tabId, frameId, actionType, targetId, targetLabel, coordinates, textToType, pressEnter, optionValue, reason, createdAt }`.
    - Add an in-flight guard (`isExecutingApproval`) to prevent double-execution.
    - For `TYPE`, pass `approval.textToType` and `approval.pressEnter`. For `CLICK`, pass `approval.frameId` and verify tab existence.
    - Wrap execution and loop resumption in `try / catch`; if the tab closed, frame vanished, or action fails, transition cleanly out of `RUNNING` to `ERROR` or `PAUSED_FOR_USER`.
17. **Unpredictable clicks, dropdowns & iframe coordinates**:
    - Clicking `<select>`: remove the blank `select_option` auto-divert. Return structured feedback containing the dropdown's sanitized visible options and instruct the agent to emit `ACTION: SELECT [id] "option label"`.
    - `SELECT_OPTION`: delete the fallback that grabs the first `<select>`/`[role='combobox']` on the page. Return `{ success: false, error: "TARGET_SELECT_NOT_FOUND" }` if `targetId` isn't found.
    - Survey double-click / triple-toggle checkbox bug: permanently eliminated by removing the dead survey engine module and its content script handlers.
    - Iframe matching & coordinate math: remove the fallback to `visibleTopIframes[0]`. Match strictly by (a) exact normalized URL, (b) unique origin, or (c) single visible iframe on the page; otherwise fail with `IFRAME_NOT_MATCHED`. Keep iframe-local `(localX, localY)` separate from top-level `(absX, absY)`, send `(localX, localY)` into iframe-local coordinate re-verification, and translate to top-level coordinates using the iframe's bounding rect plus `clientLeft`/`clientTop` border and left/top padding.
18. **Long pages & checkout footnotes cut off**: Remove the 150-line cap in content extraction and replace the 3,500-char autonomous loop slice with an adaptive **12,000-char budget**: open dialog/modal text first (up to 1,500 chars), top/main content (up to 7,500 chars), and bottom-of-page footer/pricing/terms/footnote content (up to 3,000 chars prioritized by fee/terms/total keywords). Use the full PII-sanitized structured context (up to 28,000 chars) for `/summarize`.
19. **Quotes/apostrophes breaking typed text parser**: Replace brittle regex matching with a delimiter-aware parser:
    - Strip only true markdown list prefixes (`/^(?:[-*+]\s+|\d+\.\s+)/`), preserving leading digits/dots in content.
    - Parse outer matching `"` or `'` quotes while handling backslash escapes (`\"`, `\'`, `\\`) and literal apostrophes inside double-quoted strings (e.g., `"don't cancel"`).
20. **Stop button, timeouts & retry backoff**:
    - Bind a combined `AbortSignal` (engine `abortController.signal` + 30s timeout controller) to every direct Gemini `fetch()` and every proxy `fetch()`.
    - Make the proxy `429` countdown (up to 60s, honoring `Retry-After`) abort immediately on `abortController.signal` instead of blocking for the full duration.
    - Retry only `429`, `500`, `502`, `503`, `504`, and transient network/timeout errors (max 2 retries, exponential backoff + jitter). Zero retries on `ABORTED`, `MISSING_KEY`, `INVALID_KEY`, `MODEL_UNAVAILABLE`, and `PROXY_UNREACHABLE`.
21. **Stop / start race conditions**: Assign a monotonic `runId` token to every `start()` and `resume()` invocation. Re-check `this.runId === myRunId && !signal.aborted` after every `await` before dispatching CDP actions, navigating, or saving state. Guard teardown (`stopLoopKeepAlive`, `chrome.debugger.detach`, overlay cleanup, state persistence) with `this.runId === myRunId` so an old run can never tear down a newly started run.
22. **No stuck-loop protection**: Populate and enforce `historySignatures` (`${normalizedUrl}|${actionType}|${targetId}|${normalizedArg}|${domFingerprint}`) and `completedMilestones`. Inject a corrective warning after 2 consecutive identical no-op actions; pause into `PAUSED_FOR_USER` after 3 consecutive identical no-op actions (or 6 total identical repeats in one run).
23. **Iframe targets breaking after navigation**: Add `allFrames: true` to post-navigation script re-injection, allow short frame readiness settle, re-verify `checkDomainAllowed(tab.url)` before re-attaching CDP, and skip restricted subframes without aborting the top frame.
24. **`Escape` killing running task while closing popups**: Implement a topmost-first overlay check (`diagnosticOverlay`, `helpModal`, `auditModal`, `settingsDrawer`, `historyDrawer`, `doctorDrawer`, `tabGroupDrawer`, `slashMenu`). Close only the topmost open overlay on `Escape`; stop the agent run **only** when zero overlays are open and status is `RUNNING` or `PAUSED_429`.
25. **Backtick / tilde opening broken dev overlay**: Remove bare `` ` `` and `~` triggers. Require `Ctrl+Shift+D` (`Cmd+Shift+D` on macOS) or an explicit control inside Doctor/Settings. Show a clear plain-language offline notice when no local diagnostic server is running (without telling users to run developer commands).
26. **New answers silently disappearing in chat**: Replace `[data-step-result="${stepCount}"]` deduplication with a unique run-scoped ID: `${runId || startTime}:${stepCount}:${messageKind}`.
27. **Unimplemented `upload_file`**: Remove `upload_file` from server-advertised tools and agent prompts. If an autonomous run encounters `<input type="file">`, pause with `PAUSED_FOR_USER` asking the user to attach the file manually.

##### C. Chromebook-Specific (Non-Visual Scope Only)
28. **Display scaling & zoom coordinate drift**: Include `window.devicePixelRatio`, `visualViewport.scale`, `visualViewport.offsetLeft`, and `visualViewport.offsetTop` in viewport geometry snapshots so ChromeOS 125%–150% scaling, browser zoom, and split-screen resizing map accurately between extracted DOM rects, screenshots, and CDP click coordinates.
29. **ChromeOS / non-HTML target detection**: Explicitly detect and report unsupported targets before attaching CDP: built-in Chrome PDF viewer (`chrome-extension://mhjfbmdgcfjbbpaeojofohoefgiehjai`), `chrome://`, `chrome-untrusted://`, `devtools://`, Chrome Web Store, Android Play Store apps, Crostini Linux apps, OS file pickers, and canvas-based editors (such as Google Docs), guiding users with clear copy.
30. **Visual/globe/typography items**: Explicitly excluded per your confirmation (see Warning alert at the top of this plan).

##### D. Privacy & Security
31. **Truthful API key storage copy**: Replace Doctor's `"Local encrypted storage verified"` claim with `"Stored locally in Chrome extension storage on this device profile (not encrypted with a custom passphrase)."`
32. **Autonomous mode PII redaction & secret field masking**:
    - Run `sanitizeString()` on `visiblePageText`, element labels, titles, and extracted values inside the autonomous DOM extractor (redacting emails, SSNs, card-like digit sequences, bearer/API tokens).
    - Run `sanitizeUrl()` on reported URLs (stripping query values for `token`, `key`, `auth`, `code`, `password`, `email`, `ssn`).
    - Check every input with `isPaymentWidgetOrSensitiveField(el)` (`type="password"`, `autocomplete` matching `cc-*`, `current-password`, `new-password`, `one-time-code`, or names/IDs matching `card`, `cvv`, `cvc`, `ssn`, `routing`, `iban`, `pin`, `secret`, `token`, `password`). Mark as `[PROTECTED_FIELD]` and never transmit its `value`. Also omit raw `value` for `email`, `hidden`, and `tel` inputs.
33. **Privacy Policy accuracy & MV3 CSP compliance**: Update the privacy policy page to remove the nonexistent "Tab Reading toggle" claim, accurately document session-persistent debugger attachment during active tasks, honestly explain the screenshot caveat (visible pixels can appear in screenshots outside denylisted domains), and remove inline `onclick` handlers in favor of a CSP-compliant external listener so `script-src 'self'` passes cleanly.

##### E. After Finishing, Closing Panel, or Restarting
34. **Stuck UI after MV3 sleep / lid close**: Persist `sidekickAgentSnapshot` in `chrome.storage.local`. On service worker startup/wake, if status is `RUNNING` with no active in-memory loop: detach any orphaned debugger target via `chrome.debugger.getTargets()`, set status to `PAUSED_FOR_USER` with `"Paused after browser sleep or background restart"`, and wire the **Resume** button (`RESUME_AGENT_LOOP`) to restore `tabId`, `objective`, and `actionHistory`.
35. **"New Chat" & multi-session history**: Replace the flat 80-message list with `sidekickConversations` (up to 30 sessions, 80 messages per session) and `sidekickActiveConversationId`. **New Chat** saves the current session and creates a fresh empty thread; clicking any History entry restores that full thread; **Clear All History** wipes all sessions.
36. **Stuck floating cursor overlay**: Add `CLEANUP_OVERLAYS` / `HIDE_CURSOR_OVERLAY` message handling in the content script to remove the floating cursor, click dots, timers, and temporary `data-sidekick-id` attributes. Call on `stop()`, `FINISH`, `ERROR`, tab migration, and sleep recovery.
37. **Background observers piling up on every tab**: Convert `MutationObserver`, `scroll`, and `resize` listeners in the content script to **lazy activation** (attach only when extraction or page-settle checking is requested, auto-disconnect after 10s of idle). Register a teardown function on `window.__SIDEKICK_CLEANUP__` and execute it before re-injection so listeners never stack. Skip unnecessary work on empty `about:blank` frames.
38. **DOM pollution from citation highlights**: Replace `range.surroundContents()` with CSS Custom Highlight API (`CSS.highlights`), falling back to a non-destructive floating outline overlay driven by `range.getClientRects()`.
39. **Stuck debugger session after crash**: On service worker startup (`chrome.runtime.onStartup` and top-level worker wake with no active run), inspect `chrome.debugger.getTargets()` and detach any target attached by this extension.
40. **Side panel keep-alive battery drain**: Send the 15-second keep-alive `PING` port messages **only** while `currentAgentState.status` is `RUNNING` or `PAUSED_429`. Close/idle the port when `IDLE`, `DONE`, `ERROR`, or `PAUSED_FOR_USER` so ChromeOS lets the service worker sleep.
41. **Session state wiped on browser restart**: Store `sidekickAgentSnapshot` and `sidekickActiveConversationId` in `chrome.storage.local` rather than `chrome.storage.session` alone, clearing stale `pendingApproval` coordinates if the associated tab no longer exists after restart.

##### F. Core Feature Wiring & Dead Code Removal
42. **Remove dead agent modules & references**: Delete the 8 unused agent modules (apiClient, coordinator, critic, gate, retriever, router, surveyEngine, workers) while retaining `doctor.js`, and remove `SurveyDOMEngine` / `SurveyJunkieDOMEngine` and their message handlers from the content script. Update the extension packager, in-browser fallback ZIP builder, packaging tests, and remove/update obsolete benchmark scripts referencing deleted modules so the entire repository compiles and packages cleanly.
43. **Wire core features (zero CSS/UI redesign)**:
    - **Onboarding Card**: Automatic display when unconfigured, key validation + save flow.
    - **Sludge Auditor (`/sludge-audit`)**: Triggers `RUN_SLUDGE_AUDIT`, renders detected issues as an interactive message card with a user-confirmed **Disinfect (Uncheck Fees)** trigger (`EXECUTE_DISINFECT`), or reports cleanly if no deceptive patterns are found.
    - **Click-to-Cancel (`/cancel-helper`)**: Triggers `EXECUTE_CANCEL_STEP`, pauses at a mandatory approval prompt with readable target metadata, and executes `EXECUTE_APPROVED_CANCEL_CLICK` only after confirmation.
    - **Grounded `/summarize` + click-to-locate citations**: Uses PII-sanitized `extractContext`, requests structured JSON summary + verbatim quotes from `gemini-3.5-flash-lite`, and renders clickable citation triggers calling `scrollToQuote` with non-destructive highlighting.
    - **Selection Quote Banner**: Reads highlighted text from the active tab on panel open, tab switch, and prompt focus; displays snippet with dismiss button; attaches quote context to the next outgoing prompt.
    - **Lightweight secondary wiring**: Wire existing inline wordmark rename (`sidekickCustomTitle` in local storage) and stop-speech button (Web Speech API cancel) without modifying any CSS, colors, typography, or layout.

---

#### Verification & Test Plan

1. **Automated Unit & Logic Verification (`node:test`)**:
   - Quote/apostrophe action parser (contractions, escaped quotes, nested quotes, digits at line start)
   - Safety approval gate matching visible button text, `aria-label`, `href`, payment and destructive actions
   - PII redaction & sensitive-field masking (`password`, `cc-*`, `cvv`, `email`, `hidden`, `tel`, query token stripping)
   - Proxy URL normalization (`//api/health` prevention, protocol validation, HTTPS vs loopback check)
   - Stuck-loop signature detector (2-repeat warning, 3-repeat pause)
   - Multi-session conversation state transitions (New Chat preserves prior sessions, restore thread, Clear All wipes all)
2. **Packaging & Build Verification**:
   - Rebuild the Chrome extension bundle ZIP after removing dead agent modules and verify all referenced files/icons/fonts/scripts exist with zero missing or dangling dead-module imports.
   - Run the applet TypeScript build (`compile_applet`) and lint check (`lint_applet`) together to confirm zero errors across the host web app, server proxy, packager, and extension scripts.
3. **Interactive & Visual Boundary Check**:
   - Verify no CSS, typography, color, blur, or 3D globe files were altered (confirming strict adherence to the UI freeze).
   - Smoke-test Onboarding, `/summarize`, `/sludge-audit`, Stop/Resume, `Escape` precedence, and History flows.
