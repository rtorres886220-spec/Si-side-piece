# STATUS: security fixes (2027-01-01), dead code removal and bug fixes (2027-01-02)

Locks not loaded (no DECISIONS.md or DESIGN_SPEC.md in repo).

## PROVEN
Reproduce with `npx tsx --test scripts/test-security-gates.ts` (17 tests: runs the real background worker against a stubbed Chrome API, and the real server). The approval cases were also replayed in Chromium with the built extension zip.

- Every agent action and macro step goes through one approval check (`assessActionRisk` in public/agents/core.js). Double-click, right-click, drag, click by position, Enter/Space, dropdowns, accepting dialogs and closing the user's tabs are now covered.
- "Send", "Transfer", "Confirm", "Publish", "Submit" and similar ask, with or without a server. The server's second opinion can add an approval but never remove one.
- An approval is cancelled if the page, button or site changes before the user answers.
- Dry-run mode covers every mutating action.
- Macros pause at each risky step and only run on the site they were recorded on.
- Scripts inside websites cannot start, approve or drive automation.
- The server uses its own key only for direct requests from the same machine, or with SIDEKICK_PROXY_SECRET. The extension and web app can now send that token.
- Rate limits cannot be dodged with a fake X-Forwarded-For.
- Oversized WebSocket frames and malformed upgrade URLs no longer crash the server.

17 test scripts exit 0. eval-flash-lite-live was not run (needs a key). tsc and build clean.

### Dead code removal
- Removed: 3 unused web components, 2 modules only tests used (rate-limit scheduler, telemetry), unused background and content-script messages, the file-upload path nothing could reach, 2 duplicate fallbacks, unused CSS, one screenshot.
- Removed with them: the test sections that only exercised that code. No other test was weakened.
- Checked at the time: tsc and build clean, the same 17 scripts exit 0, approval cases replayed in Chromium. Computed styles of 485 side panel elements are identical before and after.

### Bug fixes
Reproduce with `npm run test:bugs` (14 tests on the real background worker). Items marked * were also reproduced in Chromium on the previous build and replayed on the new one.

- * Cancelling Chrome's debugging bar stops the run. The next run works.
- * A click that reached the page is never repeated.
- * Website popups are detected, shown in the side panel, and the run carries on after the answer.
- * Macros follow page changes, wait for slow pages, and refuse to open sites they were not recorded on.
- * Checkpoints only restore on the site they were saved on.
- * `/paginate` walks all pages, including lists that change without changing the address. It stays on one site.
- * Switching to a loaded tab: about 0.5 s, was about 10.5 s.
- * Watchers work on `http://` pages (connect-src in the manifest now allows http:). Private addresses are blocked in every form tested.
- * Firewall "Block" mode can be overridden by the user, for the flagged content only.
- Emergency Stop also stops macros, `/paginate` and evals.
- Watcher checks no longer overwrite each other. Sync leaves out page text and skips items too big for Chrome.
- `npm install --dry-run` resolves (esbuild raised to ^0.28.0).
- `npm test` now includes the audit, red-team and regression scripts. All 18 scripts exit 0 when run one by one.

## UNPROVEN
- Cancelling the debugging bar by hand: the cancel event was simulated.
- Chrome Sync between two real devices.
- Hosted deployment (Cloud Run / AI Studio) with the token.
- Live voice after sign-in, against real Gemini.

## BLOCKED
- Live Gemini behaviour: no API key here. Run scripts/eval-flash-lite-live.ts where GEMINI_API_KEY is set.

## FAKE
- Test keys and tokens in scripts/ are placeholders.

## STILL OPEN
- Macros cannot replay steps that open, switch or close tabs, or answer popups. They stop with a message saying so.
- `.aistudio/` and the reports in docs/ are left for the owner to decide.

## LOCKS TOUCHED
None.

## NEXT ACTION
Before redeploying a hosted server, set SIDEKICK_PROXY_SECRET and enter it in Settings.
