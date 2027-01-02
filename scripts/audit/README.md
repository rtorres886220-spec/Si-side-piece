# Audit tests

These tests run the packed extension (`public/sidekick-extension.zip`) in a real Chrome, against a stand-in for Gemini and a small test website. They report what happens; they do not pass or fail. The findings are written up in `docs/AUDIT_2027-01-02.md`.

Nothing here calls Google. Only `real-sites-1` and `real-sites-2` open public websites. The project's files are never changed.

## Run

```bash
scripts/audit/run.sh stale-page form-fields
```

```bash
scripts/audit/run.sh all
```

The first runs the tests you name, the second runs all of them (about 12 minutes). Each test's output is kept in `scripts/audit/results/`.

Needs Node 22, `unzip` and Playwright with Chromium (`npm install --no-save playwright`, then `npx playwright install chromium`). Some tests need more:

- `accessibility`, `web-app`: axe-core (`npm install --no-save axe-core`, or set `AXE_PATH`).
- `screen-*`: a virtual screen (`apt-get install xvfb openbox xdotool imagemagick`).
- `server*`, `web-app`: a build first (`npm run build`).

`CHROME_PATH` picks another Chrome. `RIG_TMP` picks another folder for temporary browser profiles.

## Tests

| Test | Question it answers |
| --- | --- |
| `stale-page` | Does Sidekick answer from what the page shows now? |
| `stale-selection` | How long does it keep sending text I selected earlier? |
| `everyday-pages` | PDFs, text files, photos, long pages, other languages, text inside frames |
| `real-sites-1`, `real-sites-2` | Reading time, prompt size and commands on real websites |
| `commands-1` to `-3`, `buttons-1`, `buttons-2` | Every command, drawer and button |
| `first-run` | Setup without a key, saved recipes, page watchers |
| `model-switch` | Can I switch to a model that thinks for a long time, and does a refused switch say why? |
| `right-click-prompts`, `shortcut-keys`, `screen-shortcuts` | Every way to open Sidekick |
| `screen-panel`, `screen-two-windows`, `screen-voice`, `voice` | Real window: closing the panel mid-task, Esc, two windows, microphone, live voice |
| `screen-fix-ideas` | Stop key, opening the closed panel, and live voice in a real window |
| `form-fields`, `type-and-enter`, `page-erased`, `frame-erased`, `frame-typing`, `frames-and-scroll` | What the click agent sees and types |
| `tasks-1` to `-4`, `many-tasks`, `dialogs`, `approve-deny-ask`, `task-interrupted`, `worker-killed` | Click tasks from start to end, and what interrupts them |
| `macro-replay`, `lab` | Macros, test batch, checkpoints, `/paginate` |
| `limit-questions`, `limit-google`, `google-silent`, `google-errors`, `busy-pages`, `typing-while-busy` | Waiting and failing |
| `private-details`, `hidden-numbers`, `page-gives-orders`, `risky-clicks` | Privacy and safety |
| `ui-panel` | the panel's look and small habits: message box, spacing, Stop, drawers, settings, names |
| `web-app-panels` | the web app's panels: Esc, real checks, clearing chats, names (after `npm run build`) |
| `accessibility` | axe-core on each screen, keyboard reach, narrow widths |
| `speed-*` | Timings. Run one at a time. |
| `server`, `server-and-extension`, `web-app` | The Express server and its web page |
| `update-steps` | Replace the files, press reload: do open tabs and settings survive? |

`lib/site.cjs` holds the test pages, `lib/model.cjs` the stand-in for Gemini, `lib/rig.cjs` starts Chrome, `lib/screen.cjs` adds a real window with real mouse and keyboard. All private data and keys in them are invented.
