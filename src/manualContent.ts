/**
 * Single Source of Truth for the Sidekick v1.3.0 Beginner's Manual.
 * Written in warm, everyday, non-technical language.
 * Rendered inside the Web Preview "Manual" view AND compiled into offline
 * public/manual.html + public/manual.js for the Chrome extension ZIP.
 */

export interface ManualEntry {
  id: string;
  title: string;
  badge?: string;
  what: string;
  why: string;
  how: string[];
  example?: string;
  tip?: string;
}

export interface ManualChapter {
  id: string;
  number: string;
  title: string;
  subtitle: string;
  intro: string;
  entries: ManualEntry[];
}

export const MANUAL_META = {
  title: "Sidekick Beginner's Manual",
  version: "v1.3.0",
  subtitle:
    "A plain-English guide to every single button, tool, shortcut, and safety feature in Sidekick — no tech background needed.",
};

export const MANUAL_CHAPTERS: ManualChapter[] = [
  // =========================================================================
  // 1. START HERE
  // =========================================================================
  {
    id: "start-here",
    number: "01",
    title: "Start Here (Your First 5 Minutes)",
    subtitle: "What Sidekick is and how to get comfortable right away.",
    intro:
      "Sidekick is a calm helper that sits right beside any webpage you're reading. It can explain confusing text, find exact quotes to back up its answers, pull out lists or tables, click buttons or fill in forms when you ask, and double-check suspicious pages before you get tripped up.",
    entries: [
      {
        id: "first-launch",
        title: "What you see on a fresh screen",
        what: "A quiet dark panel with a city skyline, a friendly greeting, a row of small icons along the top, a tab-group bar just below that, and a rounded typing box at the bottom.",
        why: "Keeping the screen uncluttered makes it easier to focus on the webpage you're reading without pop-ups or noisy dashboards fighting for your attention.",
        how: [
          "Open any normal website (like a news article, shopping page, or Wikipedia).",
          "Click the Sidekick icon in your Chrome toolbar to open the side panel next to the page.",
          "Type a question in plain English in the bottom box and press Enter — or type / to see quick shortcuts.",
        ],
        example: "Summarize this page in 3 simple bullet points",
        tip: "Chrome does not let extensions read Chrome's own internal pages (like settings or the extensions list). Switch to any regular website if a page won't connect.",
      },
      {
        id: "connect-key",
        title: "Connecting your free Gemini key",
        badge: "First-time setup",
        what: "A personal passkey from Google AI Studio (it starts with AIzaSy...) that lets Sidekick think and write replies directly from your own browser.",
        why: "Your key is stored privately inside your own Chrome browser on your device — never shared with outsiders — so you stay in control.",
        how: [
          "Open Settings (the sliders icon at the top) or use the welcome card the very first time you launch the extension.",
          "Click 'Get key' to open Google AI Studio, create a free key, and copy it.",
          "Paste the key into the Gemini API Key box and click Save.",
        ],
        tip: "If you're using the web preview right here, you can test the interface and try commands immediately without pasting a key.",
      },
      {
        id: "rename-wordmark",
        title: "Renaming the title at the top",
        what: "The 'SuperIntelligence' title in the top-left corner can be clicked and renamed to anything you like (for example, 'Si', 'Helper', or your own nickname).",
        why: "It makes the side panel feel personal and saves space on narrow screens.",
        how: [
          "Click the title text in the top-left corner of Sidekick.",
          "Type the name you want and press Enter to save.",
          "Clear the text or hit reset anytime to go back to the default name.",
        ],
      },
    ],
  },

  // =========================================================================
  // 2. TOP HEADER BUTTONS
  // =========================================================================
  {
    id: "header-buttons",
    number: "02",
    title: "Buttons Along the Top",
    subtitle: "A quick tour of every icon in the top row.",
    intro:
      "Every main view in Sidekick starts from the small row of icons across the very top edge. Here is what each one does from left to right.",
    entries: [
      {
        id: "btn-new-chat",
        title: "New Chat (+ icon)",
        what: "Clears the current conversation and brings back a clean welcome screen.",
        why: "Helpful when you switch to a totally different webpage or topic and don't want older messages cluttering the conversation.",
        how: [
          "Click the + icon in the top bar.",
          "Start typing your new question right away.",
        ],
        example: "/clear",
      },
      {
        id: "btn-history",
        title: "Chat History (clock icon)",
        what: "Opens a list of your past conversations so you can revisit them or clear them out.",
        why: "Saves you from re-asking questions or losing a useful summary you generated earlier.",
        how: [
          "Click the clock icon at the top.",
          "Click a previous chat to bring it back, or click 'Clear All History' to wipe old chats.",
        ],
      },
      {
        id: "btn-workflows",
        title: "Workflows (four-squares icon)",
        badge: "6 tools inside",
        what: "Opens the main toolbox drawer containing Recipes, Watchers, Profile, Memory, Diff, and the Power-User Lab.",
        why: "Keeps all of your reusable tasks, saved notes, page checks, and advanced controls tucked neatly in one place instead of cluttering the screen.",
        how: [
          "Click the four-squares icon in the top bar.",
          "Click any tab across the top of the drawer (scroll sideways on narrow screens if you don't see Lab right away).",
        ],
        example: "/recipes",
      },
      {
        id: "btn-settings",
        title: "Settings (sliders icon)",
        what: "The control panel for your key, optional server address, which AI helper you prefer, live web checking, permissions, and syncing.",
        why: "Lets you tune how Sidekick behaves without digging through Chrome menus.",
        how: [
          "Click the sliders icon at the top.",
          "Adjust any option and click Save (or Done in the preview).",
        ],
      },
      {
        id: "btn-doctor",
        title: "System Doctor (heartbeat line icon)",
        what: "Runs a quick 5-point checkup on Sidekick — checking your connection, current page, model, safety shields, and extension bundle.",
        why: "When something feels stuck or a button won't respond, Doctor tells you what's wrong in plain English and offers one-click fixes.",
        how: [
          "Click the heartbeat line icon at the top.",
          "Look for any warning badge and click 'Auto-Fix All Issues' or 'Retest System'.",
        ],
      },
      {
        id: "btn-help",
        title: "Help & Shortcut List (? icon)",
        what: "Opens the searchable list of all 29 quick slash commands plus a link to this full Beginner's Manual.",
        why: "You never have to memorize commands — just tap ? to search and run one.",
        how: [
          "Click the ? icon at the top (or type /help).",
          "Search by keyword or click 'Run' next to any command.",
        ],
        example: "/help",
      },
      {
        id: "btn-manual",
        title: "Beginner's Manual (open book icon)",
        what: "Opens this complete plain-English guide inside the web preview (and in the extension, opens the offline manual.html page).",
        why: "Gives you step-by-step help anytime, even without an internet connection.",
        how: [
          "Click the book icon in the preview header or click 'Beginner's Manual' inside Settings or Help.",
        ],
      },
      {
        id: "btn-audit-download",
        title: "Security Audit (shield) & Download (arrow)",
        badge: "Web preview",
        what: "The shield opens a report showing what sensitive data Sidekick automatically hides. The download arrow saves the complete Chrome extension ZIP file to your computer.",
        why: "Lets you double-check privacy safeguards and grab the latest ready-to-install version of Sidekick anytime.",
        how: [
          "Click the shield icon (or type /audit) to inspect safety redactions.",
          "Click the download arrow to save sidekick-extension.zip.",
        ],
      },
      {
        id: "btn-stop-resume",
        title: "Stop · Esc & Resume buttons",
        what: "Temporary action buttons that only appear when Sidekick is busy working on multi-step tasks or paused waiting for your go-ahead.",
        why: "Keeps you in full control — you can stop anything immediately with one click or the Esc key, and pick right back up with Resume when ready.",
        how: [
          "Press Esc, on the page or in Sidekick, or click 'Stop · Esc' to halt an active task immediately.",
          "From any window, press Alt+Shift+K.",
          "Click 'Resume' if a task paused for your attention and you want it to continue.",
        ],
        example: "/stop",
      },
    ],
  },

  // =========================================================================
  // 3. TAB GROUP & STATUS BARS
  // =========================================================================
  {
    id: "tab-group",
    number: "03",
    title: "Your Tab Group & Notice Banners",
    subtitle: "How Sidekick knows which tabs it is allowed to touch.",
    intro:
      "Just under the top icons sits a slim bar labeled 'Si · 1 tab' with '+ New Tab' on the right. This keeps Sidekick focused on the exact tabs you want it working with.",
    entries: [
      {
        id: "si-group",
        title: "The 'Si' tab group chip",
        what: "A small button showing how many browser tabs belong to your active Sidekick group.",
        why: "It keeps Sidekick organized and stops it from wandering into unrelated personal tabs like email or banking.",
        how: [
          "Click the 'Si · X tabs' label to open the Managed Chrome Tab Group drawer.",
          "Click '+ Add Current Tab' to include the page you're viewing, or 'Unbind Group' to detach it.",
        ],
      },
      {
        id: "new-group-tab",
        title: "+ New Tab",
        what: "Opens a fresh blank tab and places it straight inside your Sidekick group.",
        why: "Saves you from dragging tabs around manually when you start a new search or comparison.",
        how: [
          "Click '+ New Tab' on the right side of the tab group bar.",
        ],
      },
      {
        id: "strict-isolation",
        title: "Strict Group Isolation switch",
        what: "A safety lock inside the tab group drawer. When turned on, Sidekick will ONLY control tabs inside the Si group.",
        why: "Great peace of mind if you have private tabs open in the same browser window.",
        how: [
          "Click the 'Si' chip and toggle 'Strict Group Isolation' on.",
          "If you switch to a tab outside the group, a warning banner lets you click '+ Add to Si' or 'Switch to Si'.",
        ],
      },
      {
        id: "notice-banners",
        title: "Alert & warning banners",
        what: "Slim strips that appear only when something needs your attention — like a missing key, a restricted browser page, or a tab outside your group.",
        why: "Explains the exact reason something can't run yet and gives you a one-click button to fix it.",
        how: [
          "Read the short sentence in the banner and click its action button (such as 'Resolve Issue', 'Doctor', or '+ Add to Si').",
        ],
      },
    ],
  },

  // =========================================================================
  // 4. TYPING, VOICE & ATTACHMENTS
  // =========================================================================
  {
    id: "composer",
    number: "04",
    title: "Typing, Voice, Attachments & Reading Bar",
    subtitle: "Everything inside and just above the message box at the bottom.",
    intro:
      "You can talk to Sidekick however feels most natural: type normally, trigger a shortcut, attach a document or picture, drag a file right onto the box, highlight text on a page, or speak out loud.",
    entries: [
      {
        id: "composer-box",
        title: "The message box & send / stop button",
        what: "The rounded box where you write questions, plus the round arrow button on the right (which turns into a glowing moving line while Sidekick is thinking).",
        why: "One button handles sending and stopping cleanly without cluttering the bottom bar.",
        how: [
          "Type what you want and press Enter (use Shift + Enter to add a new line).",
          "Click the round button while it shows the moving line if you want Sidekick to stop right away.",
        ],
        example: "Explain the main pricing difference on this page",
      },
      {
        id: "slash-button",
        title: "The / shortcut button",
        what: "A quick button in the bottom-left corner that opens the list of slash commands right above the box.",
        why: "Handy when you don't remember the exact name of a command or prefer tapping over typing.",
        how: [
          "Click / (or type / on your keyboard).",
          "Keep typing to narrow the list, use the Up/Down arrow keys, press Tab to fill it in, or Enter to run it.",
        ],
      },
      {
        id: "attachments",
        title: "Attach file (paperclip icon) & drag-and-drop",
        what: "Lets you add PDFs, Word documents (.docx), spreadsheets (.csv/.tsv), text or Markdown notes, web pages (.html), data files (.json), or images (.png, .jpg, .webp).",
        why: "Perfect when you want Sidekick to summarize a contract, explain a screenshot, or pull numbers from a spreadsheet without copying and pasting.",
        how: [
          "Click the paperclip icon and pick a file — or simply drag and drop a file right onto the typing box.",
          "Type what you'd like Sidekick to do with the file and hit Enter.",
          "Click the small × next to the attached filename to remove it.",
        ],
        example: "Pull out all due dates and fees from this attached document",
      },
      {
        id: "mic-dictation",
        title: "Voice dictation (microphone icon)",
        what: "Turns your spoken words into text right inside the message box.",
        why: "Faster and easier on your hands when asking longer questions.",
        how: [
          "Click the microphone icon. The first time, a tab opens where Chrome asks for permission. You only do this once.",
          "Click the microphone again and speak. Your words appear in the box after you stop.",
          "Click the icon again when you are done, check the text, then press Enter to send.",
        ],
      },
      {
        id: "selection-quote",
        title: "Selected-text quote bar",
        what: "When you highlight text on a webpage, a one-line preview strip appears just above the typing box.",
        why: "Tells Sidekick to focus directly on the exact sentence or paragraph you highlighted.",
        how: [
          "Highlight any sentence on a webpage.",
          "Ask a short question like 'Explain this' or 'Is this accurate?'",
          "Click × on the quote strip anytime to clear it.",
        ],
      },
      {
        id: "speech-bar",
        title: "Read-aloud bar",
        what: "A slim bar showing 'Reading aloud…' with a Stop button whenever Sidekick speaks an answer out loud.",
        why: "Lets you listen to long summaries hands-free and silence playback instantly.",
        how: [
          "Type /speak (or click the speaker button if shown on an answer).",
          "Click 'Stop' on the bar — or type /speak stop — to stop reading.",
        ],
        example: "/speak",
      },
    ],
  },

  // =========================================================================
  // 5. WORKFLOWS DRAWER (ALL 6 TABS)
  // =========================================================================
  {
    id: "workflows",
    number: "05",
    title: "Workflows Drawer (All 6 Tabs)",
    subtitle: "Your personal organizer for reusable prompts, page checks, notes, and advanced tools.",
    intro:
      "Click the four-squares icon in the top bar to open Workflows. Across the top of that panel sit six tabs — Recipes, Watchers, Profile, Memory, Diff, and Lab. Scroll that tab row sideways if your panel is narrow.",
    entries: [
      {
        id: "wf-recipes",
        title: "Recipes",
        badge: "Tab 1",
        what: "Saved favorite instructions you can run again with one click — even with fill-in-the-blank spots written like {{target}}.",
        why: "If you keep asking Sidekick the same thing every week (like checking product reviews or summarizing meeting notes), saving it once saves you typing it every time.",
        how: [
          "Open Workflows → Recipes.",
          "Give it a short name, write the instruction (optional {{topic}} blank), and click 'Save Recipe'.",
          "Click 'Run' anytime to launch it, or 'Delete' to remove it.",
        ],
        example: "Compare warranty length and return fees for {{product}}",
      },
      {
        id: "wf-watchers",
        title: "Watchers",
        badge: "Tab 2",
        what: "A checklist of webpages you want Sidekick to keep an eye on at a set interval (from every 5 minutes up to once a day).",
        why: "Great for catching updates on pricing pages, concert tickets, policy documents, or job listings without hitting refresh yourself.",
        how: [
          "Open Workflows → Watchers.",
          "Add an optional label and paste a web address (leave blank to watch your current tab).",
          "Pick how many minutes between checks and click 'Watch'. Use 'Check Now' to compare right away.",
        ],
        tip: "Clocks, today's date and other parts that change by themselves are ignored. Some pages are empty until their scripts run: Sidekick opens those in a muted background tab for a few seconds at each check.",
        example: "/watch 60",
      },
      {
        id: "wf-profile",
        title: "Profile",
        badge: "Tab 3",
        what: "A safe note card telling Sidekick your name, your role, how you like answers written (like 'short bullet points'), and one extra preference.",
        why: "Saves you from repeating 'keep it short' or 'explain it like I'm new to this' in every single chat.",
        how: [
          "Open Workflows → Profile.",
          "Fill in only non-sensitive preferences and click 'Save Profile'.",
        ],
        tip: "Your profile goes along with every question and task. For your safety, Profile automatically refuses passwords, credit card numbers, Social Security numbers, and API keys.",
      },
      {
        id: "wf-memory",
        title: "Memory",
        badge: "Tab 4",
        what: "A simple search box that digs through your past conversations, saved recipes, and previous findings.",
        why: "Lets you instantly track down that quote, number, or product comparison you found days ago.",
        how: [
          "Open Workflows → Memory (or type /recall followed by a keyword).",
          "Type a word you remember and click 'Search'.",
        ],
        example: "/recall warranty",
      },
      {
        id: "wf-diff",
        title: "Diff (Before & After Comparison)",
        badge: "Tab 5",
        what: "Takes a 'before' snapshot of the webpage you're viewing, then later compares the live page against it line by line.",
        why: "Makes it effortless to spot silent edits in terms of service, changed prices, or updated schedules.",
        how: [
          "Open Workflows → Diff and click 'Save Baseline' on the page today.",
          "Come back later and click 'Compare Now' (or type /diff) to see what was added or removed.",
        ],
        example: "/diff",
      },
      {
        id: "wf-lab-tab",
        title: "Lab",
        badge: "Tab 6",
        what: "Home to Sidekick's six power-user controls, tucked into clean fold-open rows so they stay quiet until you need them.",
        why: "Gives beginners room to grow into deeper accuracy, speed, automation, and safety tools at their own pace.",
        how: [
          "Open Workflows → Lab (scroll the tab row right if needed).",
          "Click any row title (Macros, Grounding, Context X-Ray, Evals, Checkpoints, or Firewall) to unfold it.",
        ],
      },
    ],
  },

  // =========================================================================
  // 6. POWER-USER LAB (ALL 6 TOOLS)
  // =========================================================================
  {
    id: "power-lab",
    number: "06",
    title: "Power-User Lab (All 6 Tools in Plain English)",
    subtitle: "Smart extras for repeating tasks, double-checking facts, trimming noise, and blocking traps.",
    intro:
      "Inside Workflows → Lab you'll find six collapsible sections. You never have to touch them to enjoy Sidekick, and every single setting works across both normal chats and hands-free page tasks.",
    entries: [
      {
        id: "lab-macros",
        title: "Macros (Reusable One-Click Shortcuts)",
        badge: "Self-healing",
        what: "Turns a task you already did successfully into a saved shortcut that replays your steps quickly without wasting AI thinking time.",
        why: "If a website moves a button slightly, Sidekick compares what the button looks like and tries to fix the step automatically instead of giving up. Sensitive details like passwords are turned into blank fill-in boxes instead of being saved.",
        how: [
          "Open Lab → Macros, give it a name, and click 'Compile' to capture your latest task.",
          "Click 'Run' to replay it — or 'Dry Run' when Checkpoints preview mode is turned on.",
          "If a macro asks for changing info (like a search term or password), fill in the small boxes right inside that macro card. Any password field is masked and wiped clear immediately after running.",
        ],
        tip: "When a button changes location and gets auto-repaired, Sidekick shows you the before/after repair so you always know what changed.",
      },
      {
        id: "lab-grounding",
        title: "Grounding (Fact-Check Against the Page)",
        badge: "Accuracy check",
        what: "Checks the claims and numbers inside Sidekick's latest reply directly against the real words on the webpage you're reading.",
        why: "Gives you confidence you're seeing facts that actually appear on the page — clearly flagging matches (verified), mismatched numbers (conflict), and claims that aren't directly on the page (unverified).",
        how: [
          "Open Lab → Grounding.",
          "Click 'Verify Latest' to inspect the newest answer, or check 'Auto-verify claims on new replies' to do it automatically.",
          "Click 'Clear Highlight' to remove any on-page quote highlights.",
        ],
      },
      {
        id: "lab-context",
        title: "Context X-Ray (See & Trim What Sidekick Reads)",
        badge: "Focus & speed",
        what: "Shows a simple breakdown of how much reading material Sidekick is sending for each part of a prompt: instructions, tools, page text, clickable layout, highlighted text, chat history, and pinned quotes.",
        why: "If a webpage is huge and messy, unchecking noisy sections keeps answers sharper and faster. Pinning a key sentence guarantees Sidekick never forgets it even on long pages.",
        how: [
          "Open Lab → Context X-Ray and click 'Measure'.",
          "Uncheck 'Page text' or 'DOM elements' if you don't want them included right now.",
          "Highlight a must-keep sentence on the page and click 'Pin Selection'. Remove pins anytime.",
        ],
        tip: "Your exclusions and pinned quotes stay active for both normal chats and step-by-step browsing tasks until you change them.",
      },
      {
        id: "lab-evals",
        title: "Evals (Mini Practice Tests)",
        badge: "Quality check",
        what: "Lets you save a small checklist of test prompts and words that MUST appear in a good answer, then run them all together as a batch.",
        why: "Helpful if you want to make sure your favorite task still passes reliably after switching models or tweaking settings.",
        how: [
          "Open Lab → Evals.",
          "Enter a short case name, the prompt to test, and optional comma-separated words that should appear in the answer.",
          "Click 'Save Case', then click 'Run Batch' to see Pass/Fail results (or 'Stop' to cancel).",
        ],
      },
      {
        id: "lab-checkpoints",
        title: "Checkpoints & Dry Run (Save Your Spot)",
        badge: "Safety net",
        what: "Saves a quick snapshot of non-sensitive form entries and how far down the page you've scrolled. Includes a 'Dry-run preview' switch that shows planned changes before making edits.",
        why: "Lets you try changes carefully and roll back accidental form edits without losing your place.",
        how: [
          "Open Lab → Checkpoints and click 'Snapshot' before editing a long form.",
          "Toggle 'Dry-run preview before macro edits' on if you want an approval preview showing every planned click or edit before it happens.",
          "Click 'Restore' on any saved snapshot to put those fields and scroll position back.",
        ],
        tip: "Checkpoints never store passwords or payment details, and they cannot undo an order or form that was already submitted to a website's server.",
      },
      {
        id: "lab-firewall",
        title: "Firewall (Hidden Trap Blocker)",
        badge: "Protection",
        what: "Scans webpages for sneaky hidden text trying to boss Sidekick around (like invisible instructions pretending to be you or asking to leak secrets).",
        why: "Some bad websites hide instructions in tiny or invisible text to trick AI assistants. The Firewall catches those traps before Sidekick follows them.",
        how: [
          "Open Lab → Firewall.",
          "Choose 'Quarantine & strip' (quietly removes suspicious text) or 'Block & require approval' (pauses and asks you first whenever a serious trap shows up).",
          "Click 'Scan Tab' anytime to inspect the current page, and 'Clear Log' when you're done reviewing past alerts.",
        ],
      },
    ],
  },

  // =========================================================================
  // 7. ALL 29 QUICK SLASH COMMANDS
  // =========================================================================
  {
    id: "slash-commands",
    number: "07",
    title: "All 29 Quick Commands (Slash Shortcuts)",
    subtitle: "Type / in the message box anytime to pick one — no memorization needed.",
    intro:
      "Every command below works by typing a forward slash (/) followed by its short name. They are grouped from simple everyday helpers to deeper checking and safety tools.",
    entries: [
      // Tier 1 (7)
      {
        id: "cmd-summarize",
        title: "/summarize — Quick page summary",
        badge: "Everyday · Aliases: /sum, /brief",
        what: "Turns a long article or webpage into a clean summary with direct quotes showing where the facts came from.",
        why: "Saves reading time when you just need the main point.",
        how: ["Type /summarize and optionally add tldr, bullets, or deep, then press Enter."],
        example: "/summarize bullets",
      },
      {
        id: "cmd-cite",
        title: "/cite — Find exact proof on the page",
        badge: "Everyday · Alias: /evidence",
        what: "Searches the page for word-for-word sentences that support a topic or claim.",
        why: "Stops guessing by showing you the exact quote straight from the author.",
        how: ["Type /cite followed by the topic you want proof for."],
        example: "/cite Multi-Head Attention",
      },
      {
        id: "cmd-explain",
        title: "/explain — Plain-English breakdown",
        badge: "Everyday · Alias: /eli5",
        what: "Explains a confusing word, paragraph, or highlighted quote in simple everyday language.",
        why: "Turns dense legalese, manuals, or textbooks into something readable.",
        how: ["Type /explain followed by a term — or highlight text first and just type /explain."],
        example: "/explain self-attention",
      },
      {
        id: "cmd-actions",
        title: "/actions — See clickable buttons & fields",
        badge: "Everyday · Alias: /scan",
        what: "Lists the buttons, links, and typing boxes Sidekick can see on the current webpage.",
        why: "Helpful before asking Sidekick to click or fill in something so you know the exact label to use.",
        how: ["Type /actions and press Enter."],
        example: "/actions",
      },
      {
        id: "cmd-copy",
        title: "/copy — Copy or export notes",
        badge: "Everyday · Alias: /export",
        what: "Copies the last reply, the whole chat, or extracted data cleanly to your clipboard in plain text, Markdown, JSON, or spreadsheet CSV format.",
        why: "Makes it painless to paste summaries into Docs, email, or Excel.",
        how: ["Type /copy followed by last, all, md, json, or csv."],
        example: "/copy md",
      },
      {
        id: "cmd-clear",
        title: "/clear — Fresh start",
        badge: "Everyday · Aliases: /reset, /new",
        what: "Clears the current conversation thread just like clicking the + button.",
        why: "Keeps new topics clean and uncluttered.",
        how: ["Type /clear and press Enter."],
        example: "/clear",
      },
      {
        id: "cmd-help",
        title: "/help — Open command cheat sheet",
        badge: "Everyday · Alias: /shortcuts",
        what: "Opens the quick searchable list of all commands and links to this full manual.",
        why: "Instant refresher whenever you forget a command name.",
        how: ["Type /help and press Enter."],
        example: "/help",
      },

      // Tier 2 (9)
      {
        id: "cmd-click",
        title: "/click — Press a button or link",
        badge: "Doing things",
        what: "Clicks a button or link on the webpage using real mouse movement.",
        why: "Great when you want Sidekick to navigate menus or click a specific item by name.",
        how: ["Type /click followed by the button's visible label."],
        example: "/click Download PDF",
      },
      {
        id: "cmd-fill",
        title: "/fill — Type into a box",
        badge: "Doing things · Alias: /type",
        what: "Types text into a named input box on the page. It replaces what the box held. In message and document editors, the text is added instead.",
        why: "Saves repetitive typing when filling out search bars or simple forms.",
        how: ["Type /fill <box name> = <what to type>."],
        example: "/fill Search = headphones",
      },
      {
        id: "cmd-hover",
        title: "/hover — Rest mouse over a menu",
        badge: "Doing things",
        what: "Moves the pointer over a button or menu label without clicking it.",
        why: "Reveals hidden dropdown menus or helpful pop-up tooltips.",
        how: ["Type /hover followed by the element label."],
        example: "/hover Account",
      },
      {
        id: "cmd-key",
        title: "/key — Press a keyboard key or shortcut",
        badge: "Doing things · Alias: /shortcut",
        what: "Presses a special key (like Enter, Tab, or Escape) or combo (like Ctrl+A).",
        why: "Useful for submitting forms, closing pop-ups, or moving between fields.",
        how: ["Type /key followed by the key name or combination."],
        example: "/key Enter",
      },
      {
        id: "cmd-scroll",
        title: "/scroll — Move up or down the page",
        badge: "Doing things",
        what: "Scrolls the current webpage down, up, all the way to the top, or straight to the bottom.",
        why: "Hands-free way to skim long articles or reach a footer quickly.",
        how: ["Type /scroll followed by down, up, top, or bottom."],
        example: "/scroll down",
      },
      {
        id: "cmd-extract",
        title: "/extract — Pull out clean lists & tables",
        badge: "Pulling info · Alias: /scrape",
        what: "Gathers structured tables, outbound links, JSON data, or spreadsheet-ready CSV rows from the page.",
        why: "Saves you from highlighting messy columns one by one.",
        how: ["Type /extract followed by table, links, json, or csv."],
        example: "/extract table",
      },
      {
        id: "cmd-compare-tabs",
        title: "/compare-tabs — Compare open tabs side by side",
        badge: "Pulling info · Alias: /tabs",
        what: "Reads all tabs in your current Sidekick group and compares them for you.",
        why: "Awesome when shopping between 3 products or comparing two articles without bouncing back and forth.",
        how: ["Type /compare-tabs and optionally add what to focus on (like pricing)."],
        example: "/compare-tabs pricing",
      },
      {
        id: "cmd-paginate",
        title: "/paginate — Collect items across 'Next' pages",
        badge: "Pulling info",
        what: "Clicks through multiple listing pages, collects items, and removes duplicates automatically.",
        why: "Saves you from copying page 1, page 2, and page 3 manually.",
        how: ["Type /paginate followed by the maximum number of pages to check."],
        example: "/paginate 3",
      },
      {
        id: "cmd-speak",
        title: "/speak — Read the last answer aloud",
        badge: "Audio · Alias: /tts",
        what: "Uses your device's built-in voice to read Sidekick's most recent answer out loud.",
        why: "Rest your eyes and listen while multitasking.",
        how: ["Type /speak to start reading, or /speak stop to silence it."],
        example: "/speak",
      },

      // Tier 3 (13)
      {
        id: "cmd-verify",
        title: "/verify — Double-check on the live web",
        badge: "Deep checks · Alias: /webcheck",
        what: "Checks a statement (or key claims on the current page) using live Google Search results.",
        why: "Catches outdated claims, rumors, or misleading stats that aren't true anymore.",
        how: ["Type /verify followed by a claim — or leave it blank to check the page."],
        example: "/verify",
      },
      {
        id: "cmd-factcheck",
        title: "/factcheck — Check strictly against this page",
        badge: "Deep checks",
        what: "Verifies a single claim strictly against exact quotes on the open webpage (no outside guessing).",
        why: "Ideal for checking contracts, papers, or news reports to make sure a claim actually matches the source.",
        how: ["Type /factcheck followed by the claim you want tested."],
        example: "/factcheck trained for 3.5 days on 8 P100 GPUs",
      },
      {
        id: "cmd-diff",
        title: "/diff — Spot what changed since last time",
        badge: "Deep checks",
        what: "Compares the open webpage against the last baseline snapshot you saved in Workflows → Diff.",
        why: "Immediately flags edits, price jumps, or deleted sentences.",
        how: ["Save a baseline in Workflows → Diff first, then type /diff anytime later."],
        example: "/diff",
      },
      {
        id: "cmd-sludge-audit",
        title: "/sludge-audit — Spot sneaky website tricks",
        badge: "Safety",
        what: "Scans a page for manipulative design traps (like hidden fees, fake urgency countdowns, pre-checked add-ons, or hard-to-find cancel buttons).",
        why: "Helps you keep your money and avoid unwanted subscriptions.",
        how: ["Type /sludge-audit on any checkout, signup, or pricing page."],
        example: "/sludge-audit",
      },
      {
        id: "cmd-cancel-helper",
        title: "/cancel-helper — Find how to cancel a subscription",
        badge: "Safety",
        what: "Looks for the account or billing path to cancel a service and pauses to confirm every important step with you.",
        why: "Saves frustration when websites bury their cancel link three menus deep.",
        how: ["Open your account/settings page on a service and type /cancel-helper."],
        example: "/cancel-helper",
      },
      {
        id: "cmd-watch",
        title: "/watch — Start watching this page for changes",
        badge: "Deep checks",
        what: "Creates a scheduled Watcher for the current tab inside Workflows → Watchers.",
        why: "Fastest way to keep tabs on an important page without leaving chat.",
        how: ["Type /watch followed by how many minutes between checks (default is 60)."],
        example: "/watch 60",
      },
      {
        id: "cmd-recipes",
        title: "/recipes — Open saved Workflows drawer",
        badge: "Utility",
        what: "Jumps straight into Workflows → Recipes so you can run or edit saved playbooks.",
        why: "Shortcut for keyboard lovers who don't want to reach for the top icons.",
        how: ["Type /recipes and press Enter."],
        example: "/recipes",
      },
      {
        id: "cmd-recall",
        title: "/recall — Search your past chats & notes",
        badge: "Utility · Alias: /search",
        what: "Searches across past conversations and saved findings for any keyword.",
        why: "Brings old research right back to your fingertips.",
        how: ["Type /recall followed by a word or phrase you remember."],
        example: "/recall attention",
      },
      {
        id: "cmd-bookmarks",
        title: "/bookmarks — Search Chrome bookmarks",
        badge: "Optional permission",
        what: "Searches your saved Chrome bookmarks by keyword.",
        why: "Finds a site you bookmarked months ago without opening the Bookmark Manager.",
        how: ["Grant Bookmarks access once in Settings, then type /bookmarks <word>."],
        example: "/bookmarks docs",
      },
      {
        id: "cmd-history",
        title: "/history — Search Chrome browsing history",
        badge: "Optional permission",
        what: "Looks through pages you visited recently in Chrome.",
        why: "Lifesaver when you remember reading something yesterday but closed the tab.",
        how: ["Grant History access once in Settings, then type /history <word>."],
        example: "/history arxiv",
      },
      {
        id: "cmd-downloads",
        title: "/downloads — Check recent downloads",
        badge: "Optional permission",
        what: "Shows a quick list of files you recently downloaded in Chrome.",
        why: "Makes it easy to spot a saved PDF or check whether a file finished downloading.",
        how: ["Grant Downloads access once in Settings, then type /downloads."],
        example: "/downloads",
      },
      {
        id: "cmd-audit",
        title: "/audit — Privacy & redaction check",
        badge: "Safety",
        what: "Opens the Security Enclave report showing what personal info Sidekick hides and how your data is protected.",
        why: "Gives you full transparency into what stays on your computer.",
        how: ["Type /audit and press Enter."],
        example: "/audit",
      },
      {
        id: "cmd-stop",
        title: "/stop — Emergency stop",
        badge: "Safety",
        what: "Immediately stops any multi-step task Sidekick is currently performing.",
        why: "Peace of mind that you can hit the brakes anytime with a single command or the Esc key.",
        how: ["Type /stop, tap the Esc key, or press Alt+Shift+K from any window."],
        example: "/stop",
      },
    ],
  },

  // =========================================================================
  // 8. SETTINGS EXPLAINED SIMPLY
  // =========================================================================
  {
    id: "settings",
    number: "08",
    title: "Settings Explained Simply",
    subtitle: "What every switch and dropdown inside the sliders menu does.",
    intro:
      "You rarely need to touch Settings after setup — everything works cleanly right out of the box. When you do want to customize Sidekick, here's what each option means in everyday words.",
    entries: [
      {
        id: "set-key-proxy",
        title: "Gemini API Key & Optional Server Address",
        what: "Your personal Google AI Studio passkey, plus an optional box if you prefer routing through your own local helper server instead.",
        why: "The personal key is the simplest option for most people. Your key stays strictly inside your own browser.",
        how: [
          "Paste your AIzaSy... key and tap 'show' if you want to check for typos.",
          "Leave 'Server Proxy URL' blank unless you intentionally run your own local server.",
        ],
      },
      {
        id: "set-model",
        title: "Model & Adaptive Thinking",
        what: "Choose between gemini-3.5-flash-lite (the fast everyday default) and gemini-helium (a deeper thinker for harder reading and tricky comparisons). Thinking Level adjusts automatically — quick for simple clicks, deeper for research and safety checks.",
        why: "Gives you snappy everyday replies while still offering extra brainpower when a question actually deserves it.",
        how: [
          "Open Settings → Model & Escalation.",
          "Keep the default for speed, or pick gemini-helium when you want more thorough reasoning.",
        ],
      },
      {
        id: "set-verify-web",
        title: "Verify on Live Web",
        what: "A toggle allowing Sidekick to look up current information on Google Search for answers and /verify checks.",
        why: "Turn it on when checking prices, recent news, or claims that might have changed since an article was written.",
        how: [
          "Open Settings and flip 'Verify on Live Web' on or off, then click Save.",
        ],
      },
      {
        id: "set-permissions",
        title: "Optional Chrome Permissions",
        what: "Three separate buttons — Bookmarks, History, and Downloads — that stay turned OFF unless you decide to turn them on.",
        why: "Sidekick follows a 'minimum access' promise: it only asks for extra browser access when you specifically want /bookmarks, /history, or /downloads.",
        how: [
          "Click any button in Settings → Optional Chrome Permissions and accept Chrome's prompt if you want that shortcut enabled.",
        ],
      },
      {
        id: "set-sync",
        title: "Optional Sync (Non-Sensitive Only)",
        what: "Push Sync and Pull Sync buttons to back up your Recipes, Watchers, Profile preferences, and general settings across your signed-in Chrome computers.",
        why: "Handy if you use Sidekick on both a laptop and a desktop. Your private API keys NEVER sync.",
        how: [
          "Click 'Push Sync' on the device you set up, and 'Pull Sync' on your second device.",
        ],
      },
    ],
  },

  // =========================================================================
  // 9. SAFETY, PRIVACY & STAYING IN CONTROL
  // =========================================================================
  {
    id: "safety",
    number: "09",
    title: "Safety, Privacy & Staying in Control",
    subtitle: "The built-in guardrails that keep you and your accounts protected.",
    intro:
      "Sidekick is built around one simple rule: you are always the driver. Multiple safety layers work quietly in the background to protect your privacy and stop unwanted actions before they happen.",
    entries: [
      {
        id: "safe-approval",
        title: "Approval pauses before big actions",
        what: "Before clicking anything serious — like buying an item, submitting a form, deleting data, or sending a message — Sidekick pauses and shows an approval card.",
        why: "Nothing irreversible happens behind your back. You can read the exact planned step and decide whether to proceed.",
        how: [
          "Click 'Approve & Execute' only if the action looks right.",
          "Click 'Deny Action' to cancel that step safely.",
        ],
      },
      {
        id: "safe-banks",
        title: "Sensitive-site blocking",
        what: "Automatic lockouts on high-sensitivity financial sites (like major banks, brokers, crypto wallets and payment processors in many countries).",
        why: "Stops hands-free automation from ever touching your money or login screens.",
        how: [
          "If a site is locked, you can still read it yourself normally; automation stays safely disabled.",
        ],
      },
      {
        id: "safe-privacy",
        title: "Automatic hiding of private info",
        what: "Before sending page text to be analyzed, Sidekick automatically scrubs passwords, login codes, credit card numbers, Social Security numbers, bank account numbers and API keys. Phone numbers and email addresses are not hidden, so that you can ask about them.",
        why: "Protects personal data from leaving your computer when you summarize a webpage.",
        how: [
          "This runs automatically on every page — no setup required. Type /audit anytime to review what's protected.",
        ],
      },
      {
        id: "safe-esc",
        title: "Emergency Stop (Esc key)",
        what: "A universal panic brake that cancels everything in flight the moment you press Esc.",
        why: "You never have to hunt for a tiny button if Sidekick starts clicking in the wrong place.",
        how: [
          "Press Esc on the page or in Sidekick, click 'Stop · Esc', or type /stop.",
          "Alt+Shift+K works from any Chrome window. If it does nothing, set the key at chrome://extensions/shortcuts: Chrome keeps the old key after an update.",
        ],
      },
    ],
  },

  // =========================================================================
  // 10. TROUBLESHOOTING & SYSTEM DOCTOR
  // =========================================================================
  {
    id: "doctor",
    number: "10",
    title: "Troubleshooting & System Doctor",
    subtitle: "Plain-English help when something doesn't work the first time.",
    intro:
      "Most hiccups have a super simple fix. Start by clicking the heartbeat line icon at the top to open System Doctor — it checks everything locally right in your browser.",
    entries: [
      {
        id: "doc-checks",
        title: "Understanding the 5 Doctor checks",
        what: "A quick checklist covering your connection/API key, whether the current webpage can be read, your model setting, the safety shields, and the extension package.",
        why: "Pinpoints the exact problem in one second instead of leaving you guessing.",
        how: [
          "Click the heartbeat line icon at the top.",
          "Look for any item not marked green/OK, read its one-line hint, and click 'Auto-Fix All Issues' or 'Retest System'.",
        ],
      },
      {
        id: "doc-quick-key",
        title: "Quick key setup & helper console",
        what: "If your key is missing or expired, Doctor shows a quick paste-in box right inside the panel. Pressing Ctrl+Shift+D also opens the built-in Diagnostic Console where you can ask why something failed.",
        why: "Fixes setup problems right where you are without bouncing through tabs.",
        how: [
          "Paste your AIzaSy... key in Doctor's quick setup box and click 'Connect'.",
          "For trickier questions, press Ctrl+Shift+D (or click 'Open Diagnostic Console' inside Doctor).",
        ],
      },
      {
        id: "doc-common",
        title: "Quick fixes for everyday hiccups",
        what: "Fast plain-English answers for the four most common surprises.",
        why: "Saves time before you even need to troubleshoot.",
        how: [
          "Won't read a tab? Switch off internal pages like chrome://extensions or the Chrome Web Store and try a normal site like Wikipedia.",
          "Reloaded an update and things look old? Go to chrome://extensions, click the circular refresh icon on Sidekick, then refresh your webpage.",
          "School or work Chromebook won't allow Developer mode? Managed accounts sometimes block unpacked extensions — personal Chromebooks support it fully.",
          "Key isn't saving? Make sure there are no extra spaces before AIzaSy... and that you're connected to the internet so it can verify.",
        ],
      },
    ],
  },

  // =========================================================================
  // 11. INSTALLING & UPDATING
  // =========================================================================
  {
    id: "install",
    number: "11",
    title: "Installing & Updating on Chrome or Chromebook",
    subtitle: "Step-by-step instructions anyone can follow in under 2 minutes.",
    intro:
      "You only have to set Sidekick up once. Whenever a new version comes out, just replace the folder files and click refresh on the Extensions page.",
    entries: [
      {
        id: "install-steps",
        title: "Install Sidekick in 5 easy steps",
        badge: "Chrome & ChromeOS",
        what: "Adds the full Sidekick side panel directly into Google Chrome with all offline fonts, icons, tools, and this manual included.",
        why: "Running the real extension lets Sidekick work beside ANY website you visit, not just the demo preview.",
        how: [
          "1. Download: Click the Download arrow to save sidekick-extension.zip to your computer.",
          "2. Unzip (important on Chromebook): Right-click the ZIP in your Files app and choose 'Extract all' into a regular folder (do not try to load directly from inside the ZIP).",
          "3. Open chrome://extensions in a new Chrome tab and flip 'Developer mode' ON in the top-right corner.",
          "4. Click 'Load unpacked' in the top-left corner and choose your unzipped Sidekick folder (the one containing manifest.json).",
          "5. Click the puzzle-piece icon in Chrome's toolbar, pin Sidekick, and click it whenever you want the side panel open.",
        ],
        tip: "Don't delete the unzipped Sidekick folder after loading it — Chrome reads the extension from that folder every time it starts.",
      },
      {
        id: "install-update",
        title: "How to update to a newer version",
        what: "Replaces your old files with the latest release while keeping your workflow smooth.",
        why: "Gives you the newest fixes, tools, and updated offline manual.",
        how: [
          "Download and extract the newest sidekick-extension.zip over your existing folder.",
          "Go to chrome://extensions and click the circular reload arrow on the Sidekick card.",
          "Refresh any open webpage you want Sidekick to read right away.",
        ],
      },
    ],
  },
];

export const ALL_MANUAL_ENTRIES_COUNT = MANUAL_CHAPTERS.reduce(
  (sum, ch) => sum + ch.entries.length,
  0
);
