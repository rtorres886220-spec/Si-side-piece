# STATUS: security fixes (2027-01-01) and dead code removal (2027-01-02)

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
- Checked: tsc and build clean, the same 17 scripts exit 0, approval cases replayed in Chromium. Computed styles of 485 side panel elements are identical before and after.

## UNPROVEN
- Hosted deployment (Cloud Run / AI Studio) with the token.
- Live voice after sign-in, against real Gemini.

## BLOCKED
- Live Gemini behaviour: no API key here. Run scripts/eval-flash-lite-live.ts where GEMINI_API_KEY is set.

## FAKE
- Test keys and tokens in scripts/ are placeholders.

## STILL OPEN (not part of this change)
- Cancelling Chrome's debugger bar breaks the current and next run.
- A failed check can repeat a click the gate considers harmless.
- Website popups are not detected during agent runs.
- Macros with a page navigation always fail. Emergency Stop does not interrupt a macro mid-step.
- Checkpoint restore ignores which site it came from.
- `npm install` fails (esbuild vs vite peer range). `bun install` works.
- `/paginate` never goes past page 1: content.js replies with `next`, background.js reads `found`. Reproduced in Chromium, also on the version before these changes. It has no stop control either.
- `.aistudio/` and the reports in docs/ are left for the owner to decide.

## LOCKS TOUCHED
None.

## NEXT ACTION
Before redeploying a hosted server, set SIDEKICK_PROXY_SECRET and enter it in Settings.
