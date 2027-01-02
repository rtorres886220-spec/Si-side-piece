# STATUS: security fixes (2027-01-01), dead code removal and bug fixes, answer quality, full test and its fixes, model switching (2027-01-02)

Locks not loaded (no DECISIONS.md or DESIGN_SPEC.md in repo).

## Switching to Helium or Hydrogen (2027-01-02)

PROVEN. Reproduce with `scripts/audit/run.sh model-switch` (real Chrome, stand-in for Gemini that thinks for 20 s). Output: `scripts/audit/results/model-switch.txt`.
- Cause: Save made the chosen model answer "hi" and gave up after 15 s. Nothing was saved then. Before the fix, both models ended in "Request timed out" and stayed on flash-lite.
- Save now looks the model up at Google. Both models are saved in about a second or less, and the next question goes to them. The check no longer asks for an answer.
- A model the key cannot use is refused with the reason. Before, it was saved as "Verified".
- "Verify free-tier models" asks for the least thinking the model allows. Before, it gave up on both models after 20 s.
- Google's model lookup refuses a made-up key (HTTP 400, API_KEY_INVALID) for all three models.
- Project tests: 138 pass, 0 fail, 1 skipped (needs a key). `tsc` clean.

UNPROVEN: that the 15 s limit is what the owner hit with real Gemini; that the owner's key may use both models. The lookup does not show whether today's limit is used up.
BLOCKED: real Helium and Hydrogen (no key here). Try it where a key is set.
FAKE: the key, the 20 s delay and the answers in the test.
Locks touched: none.
Open: after Google refuses a call for its limit, all models are paced at 14 a minute. Helium's free limit may be lower.
Next action: load the new zip, pick gemini-helium, press Save.

## UI fixes (2027-01-02)

All 14 points of the UI review are fixed in the packed extension and the web app. The look is kept: no new boxes, square buttons or pills.

PROVEN. Reproduce with `npm run build`, then `node scripts/audit/tests/ui-panel.cjs` (26 checks) and `node scripts/audit/tests/web-app-panels.cjs` (14 checks). Output: `scripts/audit/results/ui-panel.txt`, `web-app-panels.txt`.
- Name: "SI" short, "Super Intelligence" long, in the panel, web app, manual, privacy page, prompts and exports. An existing tab group named "Si" is renamed.
- Message box grows to 160 px, then scrolls. It was stuck at 28 px.
- A one-line question takes 51 px. It took 141.
- Stop fits at 420, 380, 360 and 320 px. The title folds to "SI" while it shows.
- Warning bar shows its whole message.
- Clear All History needs a second press and is off when there is nothing to clear, in both apps.
- Settings: typed changes are kept and marked "Not saved yet" until Save. The live web switch saves at once.
- A stopped answer or task leaves a note in the chat.
- Web app: Esc closes every header panel. The audit report and the Doctor run real checks (`src/systemChecks.ts`) and show a failure when one is forced.
- Workflow tabs stay on one row at 380, 360 and 320 px. Slash menu shows what to type instead of "T1". "1 issue".
- Web app fields, buttons, placeholder and Pass/Warn words match the extension.
- Project tests: 138 pass, 0 fail, 1 skipped (needs a key). `tsc` and build clean. 16 browser audits were run again (`scripts/audit/results/`); they differ from before only in the name and the new notes and messages.
- Three test expectations were changed: two for the name, one that required the wrong thinking-level caption (`scripts/test-flash-lite-pipeline.ts`).

UNPROVEN: look on Windows, Mac and Chromebook, and in Chrome's real docked side panel (tested as a page at panel width). The other 45 browser audits were not run again after these changes.
BLOCKED: answers from the real Gemini (no key here).
FAKE: the key, pages and answers in the tests and screenshots.
Locks touched: none.
Kept on purpose: the file name `sidekick-extension.zip` and the setting `SIDEKICK_PROXY_SECRET`, so existing installs and servers keep working.
Open: the manual and README mention a download arrow in the web app that is not in its header.
Next action: load the new zip in Chrome and look at the docked panel.

## PROVEN

### Full test of the extension, and the fixes (2027-01-02)
Before and after, per problem, with the test that shows it: `docs/AUDIT_2027-01-02.md`. Reproduce with `scripts/audit/run.sh all` (61 tests in real Chrome 159, about 12 minutes here). Raw output: `scripts/audit/results/`.

- All 17 ranked problems and the smaller issues are fixed in the packed extension and the server.
- Project tests: 138 pass, 0 fail, 1 skipped (needs a key), plus 50 of 50 packaging checks. `npm run test:fixes` is new: 11 tests for these fixes. `tsc` and build clean.
- Three audit tests were corrected after the full run because the test was outdated, then run again: `tasks-3`, `screen-fix-ideas`, `screen-shortcuts`.

Behaviour that changed on purpose:
- Phone numbers and email addresses on pages now reach Gemini (the owner's decision). The privacy page and manual say so.
- Typing replaces what a box held. In message and document editors it adds.
- Stop key is Alt+Shift+K. Chrome may keep the old setting after an update: check chrome://extensions/shortcuts.
- Many more buttons ask first, and more banks and wallets are blocked.
- New permission `unlimitedStorage`. The microphone asks once, in a tab.
- Watchers open pages that are drawn by scripts in a muted background tab for a few seconds per check.
- The profile goes along with questions and tasks.

### Security fixes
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

### Answer quality
Reproduce with `npm run test:answers` (12 tests on the real background worker). Items marked * were also compared in Chromium, old build against new, with a stand-in model server.

- * Questions reach the answer model. Before, the page reader was called with its arguments swapped, crashed every time, and all 15 test questions fell through to the click agent. That agent ran on minimal thinking and was told each question was a step that must change the page.
- * The model gets the conversation so far, so follow-ups work. Before, every message was sent alone.
- * One model call per question instead of three, and no debugging bar.
- * Answers use the model's highest thinking level. Operating pages uses medium, or high after a failure. Both were minimal or medium.
- The model gets the whole page (up to 100,000 characters). Nothing is cut because the question used other words than the page.
- The output cap leaves room for thinking (up to 65,536). Temperature is no longer sent: Google has deprecated it for these models.
- The old answer checker sent 5 of 8 correct sample answers to be rewritten. Now only a quote or figure that is not in the sources triggers a check, and the check keeps correct sums.
- Cut-off, blocked and empty replies are shown as errors. Before, they could appear as an answer.
- `/cite`, `/factcheck`, `/explain` and `/verify` now get the page text.
- The hidden-text firewall, pinned notes and Lab exclusions apply to answers too.
- * Estimates (2027-01-02, from a user's chat): "what would this site cost to build?" got "The page does not contain this answer" and a wide range three times. The cause was our own rule telling the model to say that. The rules now separate facts on the page from judgment, ask for one figure with its parts, and ask for deeper work when the user objects. The model also gets how the site is built (tools, sections, 3D, forms, linked pages) and a screenshot. On the real site from that chat the page text is only 226 characters, so image descriptions, control labels and CSS 3D are sent too. Only the visible screen is captured, not the whole scroll. Replayed in Chromium: all three messages send this, in one model call each. What real Gemini then answers is UNPROVEN.
- Old settings asserted in 4 test files were updated to the new ones. No test was removed.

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
- How much faster real answers feel now that text appears as it is written: depends on how long Gemini thinks first.
- Shortcut keys and side panel behaviour on Windows, Mac and Chromebook: tested on Linux only.
- Microphone and live voice with real speech.
- How good real Gemini answers are after this change: `GEMINI_API_KEY=... npm run eval:answers` asks 10 questions and prints the answers.
- Conversation history through a hosted server with real Gemini (only the request was checked).
- Very slow answers (over 30 s) in Chrome when a server proxy is used.
- Cancelling the debugging bar by hand: the cancel event was simulated.
- Chrome Sync between two real devices.
- Hosted deployment (Cloud Run / AI Studio) with the token.
- Live voice after sign-in, against real Gemini.

## BLOCKED
- Live Gemini behaviour and speed: no API key here. All timings are Sidekick's own time. Run `npm run eval:answers` and scripts/eval-flash-lite-live.ts where GEMINI_API_KEY is set.

## FAKE
- Test keys and tokens in scripts/ are placeholders. The pages, people, keys and the stand-in for Gemini in scripts/audit/ are invented.

## STILL OPEN
- Small leftovers are listed under "Still not perfect" in `docs/AUDIT_2027-01-02.md`.
- Macros cannot replay steps in frames, steps that open, switch or close tabs, or answer popups. They stop with a message saying so.
- `.aistudio/` and the older reports in docs/ are left for the owner to decide.

## LOCKS TOUCHED
None.

## NEXT ACTION
Update the extension in Chrome, check the stop key at chrome://extensions/shortcuts, and use it with a real key for a day.
Run `npm run eval:answers` with a Gemini key and read the answers.
Before redeploying a hosted server, set SIDEKICK_PROXY_SECRET and enter it in Settings.
