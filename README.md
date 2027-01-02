# Sidekick - Chrome DevTools Protocol (CDP) Browser Companion (Manifest V3)

Enterprise-grade browser companion with Just-In-Time (JIT) CDP hardware automation, click-to-locate citations, and defense-in-depth security.

---

## 💻 Installation on Chromebook (ChromeOS):

1. **Download the ZIP**: Click the **Download** icon in the simulator header or download `sidekick-extension.zip`.
2. **Extract Archive (CRITICAL for ChromeOS)**:
   - Open the **Files** app on your Chromebook.
   - Right-click `sidekick-extension.zip` and select **"Extract all"** (or create a folder named `Sidekick` under **"My files"** or **"Downloads"** and copy all files into it).
   - *Note: Do NOT try to load directly from the mounted zip drive in the sidebar; it must be extracted into a regular folder.*
3. **Open Extensions Page**:
   - In Google Chrome, open a new tab and navigate to: `chrome://extensions`
4. **Enable Developer Mode**:
   - In the top-right corner of `chrome://extensions`, toggle **Developer mode** to ON.
   *(Note: This is standard extension developer mode in Chrome; no OS wipe or BIOS developer mode is required).*
5. **Load the Extension**:
   - Click the **"Load unpacked"** button in the top-left corner.
   - Select your extracted `Sidekick` folder (the folder containing `manifest.json`).
6. **Set Up Gemini API Key**:
   - Click the **Sidekick** extension icon in your Chrome toolbar or side panel.
   - On first launch, enter your free Gemini API key (starts with `AIzaSy...`) from [Google AI Studio](https://aistudio.google.com/app/apikey).
   - Default model is **`gemini-3.5-flash-lite`**.

---

## ⚡ Important Notes for Chromebook Users:
- **School / Managed Chromebooks**: If your Chromebook is enrolled in an enterprise or school management program, administrators may disable "Developer mode" in `chrome://extensions` or block the `debugger` permission. On personal Chromebooks, this is fully unlocked.
- **Chrome Protected Pages**: Chrome strictly prohibits all extensions from automating internal pages like `chrome://extensions`, `chrome://settings`, or the Chrome Web Store. Navigate to any regular website (e.g., Wikipedia, GitHub, news) to activate Sidekick.
- **Chromebook Apps**: Sidekick controls Chrome browser tabs. It cannot interact with separate Android apps from Google Play or Linux Crostini desktop apps.

## Updating

1. Download and extract the new `sidekick-extension.zip` over the old folder.
2. Press the reload button on Sidekick's card at `chrome://extensions`. Settings and chats stay.
3. Open `chrome://extensions/shortcuts` and check that **Emergency stop** has the key Alt+Shift+K. Chrome does not change keys of an extension you already have.

## Good to know

- **Stop a task:** Esc (on the page or in Sidekick), the Stop button, or Alt+Shift+K from any window.
- **What Gemini sees:** the page's text, frames and PDFs included, with phone numbers and email addresses. Passwords, login codes, card, bank and social security numbers and API keys are hidden.
- **Asks first:** buttons that buy, book, send, delete or sign you up, in the main European languages, Chinese, Japanese and Korean, and buttons without a name.

## 🔒 Running the optional server

The server spends your own `GEMINI_API_KEY`, so it only answers callers it can trust:

- **On your own computer:** works with no setup, for requests from that same computer.
- **Hosted, in Docker, or behind a tunnel:** set `SIDEKICK_PROXY_SECRET` to a long random value, then enter the same value under **Settings → Server Access Token** in the extension or web app. Until then, the server refuses to use its key.
- **Behind your own reverse proxy:** also set `TRUST_PROXY=1` so rate limits count real visitors. Cloud Run is detected automatically.
