import JSZip from "jszip";
import fs from "fs";
import path from "path";

export interface PackagingValidationResult {
  valid: boolean;
  fileCount: number;
  totalUncompressedBytes: number;
  archiveSizeBytes: number;
  manifestVersion: string;
  files: string[];
}

/**
 * Validates extension sources, compiles ZIP archive, and performs
 * post-packaging integrity checks.
 *
 * FAILS LOUDLY (process.exit(1)) if any required file or manifest constraint is violated.
 */
export async function validateAndPackExtension(options: {
  rootDir?: string;
  outputPath?: string;
  silent?: boolean;
} = {}): Promise<PackagingValidationResult> {
  const rootDir = options.rootDir || process.cwd();
  const publicDir = path.join(rootDir, "public");
  const outputPath = options.outputPath || path.join(publicDir, "sidekick-extension.zip");
  const silent = Boolean(options.silent);

  const log = (msg: string) => {
    if (!silent) console.log(msg);
  };

  log("==================================================");
  log("  SIDEKICK MV3 EXTENSION PACKAGING & VALIDATION   ");
  log("==================================================");

  // 1. Verify public directory exists
  if (!fs.existsSync(publicDir)) {
    throw new Error(`[pack-extension] CRITICAL: Extension source directory '${publicDir}' does not exist.`);
  }

  // 2. Parse and Validate manifest.json
  const manifestPath = path.join(publicDir, "manifest.json");
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`[pack-extension] CRITICAL: Required file missing: ${manifestPath}`);
  }

  let manifest: any;
  try {
    const raw = fs.readFileSync(manifestPath, "utf-8");
    manifest = JSON.parse(raw);
  } catch (err: any) {
    throw new Error(`[pack-extension] CRITICAL: manifest.json is invalid JSON: ${err.message}`);
  }

  if (manifest.manifest_version !== 3) {
    throw new Error(`[pack-extension] CRITICAL: manifest.json must specify manifest_version: 3 (got ${manifest.manifest_version})`);
  }
  if (!manifest.name || typeof manifest.name !== "string") {
    throw new Error("[pack-extension] CRITICAL: manifest.json missing valid 'name' field");
  }
  if (!manifest.version || typeof manifest.version !== "string") {
    throw new Error("[pack-extension] CRITICAL: manifest.json missing valid 'version' field");
  }
  if (!manifest.permissions || !Array.isArray(manifest.permissions)) {
    throw new Error("[pack-extension] CRITICAL: manifest.json missing 'permissions' array");
  }
  if (!manifest.side_panel?.default_path) {
    throw new Error("[pack-extension] CRITICAL: manifest.json missing 'side_panel.default_path'");
  }
  if (!manifest.background?.service_worker) {
    throw new Error("[pack-extension] CRITICAL: manifest.json missing 'background.service_worker'");
  }

  log(`[VALIDATION 1/5] manifest.json verified: ${manifest.name} v${manifest.version} (MV3)`);

  // 3. Collect & Verify Root Extension Files
  const rootRequiredFiles = [
    "manifest.json",
    manifest.background.service_worker,
    manifest.side_panel.default_path,
    "sidepanel.css",
    "sidepanel.js",
    "content.js",
    "privacy.html",
    "privacy.js",
    "manual.html",
    "manual.js",
    "microphone.html",
    "microphone.js",
  ];

  for (const relFile of rootRequiredFiles) {
    const full = path.join(publicDir, relFile);
    if (!fs.existsSync(full)) {
      throw new Error(`[pack-extension] CRITICAL: Required root extension file missing: ${full}`);
    }
    const stat = fs.statSync(full);
    if (stat.size === 0) {
      throw new Error(`[pack-extension] CRITICAL: Required extension file is 0 bytes: ${full}`);
    }
  }

  // Verify cropped local city diorama backdrop asset
  const dioramaRelPath = "assets/city-diorama.webp";
  const dioramaFullPath = path.join(publicDir, dioramaRelPath);
  if (!fs.existsSync(dioramaFullPath)) {
    throw new Error(`[pack-extension] CRITICAL: Required backdrop asset missing: ${dioramaFullPath}`);
  }
  const dioramaStat = fs.statSync(dioramaFullPath);
  if (dioramaStat.size < 5000) {
    throw new Error(
      `[pack-extension] CRITICAL: ${dioramaRelPath} is unexpectedly small (${dioramaStat.size} bytes).`
    );
  }

  log(`[VALIDATION 2/5] All ${rootRequiredFiles.length} core extension files + diorama verified (${dioramaRelPath}: ${dioramaStat.size} bytes)`);

  // 4. Validate HTML Script & Image References
  const sidepanelHtmlPath = path.join(publicDir, manifest.side_panel.default_path);
  const sidepanelHtml = fs.readFileSync(sidepanelHtmlPath, "utf-8");

  // Extract <script src="...">
  const scriptRegex = /<script\s+[^>]*src=["']([^"']+)["'][^>]*>/gi;
  let scriptMatch: RegExpExecArray | null;
  const referencedScripts: string[] = [];
  while ((scriptMatch = scriptRegex.exec(sidepanelHtml)) !== null) {
    referencedScripts.push(scriptMatch[1]);
  }

  for (const scriptSrc of referencedScripts) {
    const full = path.join(publicDir, scriptSrc);
    if (!fs.existsSync(full)) {
      throw new Error(`[pack-extension] CRITICAL: sidepanel.html references missing script: ${scriptSrc} (full path: ${full})`);
    }
  }

  // Extract local <img src="...">
  const imgRegex = /<img\s+[^>]*src=["']([^"']+)["'][^>]*>/gi;
  let imgMatch: RegExpExecArray | null;
  const referencedImages: string[] = [];
  while ((imgMatch = imgRegex.exec(sidepanelHtml)) !== null) {
    const src = imgMatch[1];
    if (!/^https?:|^data:/i.test(src)) {
      referencedImages.push(src);
      const full = path.join(publicDir, src);
      if (!fs.existsSync(full)) {
        throw new Error(`[pack-extension] CRITICAL: sidepanel.html references missing image: ${src} (full path: ${full})`);
      }
    }
  }

  log(`[VALIDATION 3/5] sidepanel.html scripts (${referencedScripts.join(", ")}) & images (${referencedImages.join(", ") || "none"}) verified`);

  // 5. Verify Agent Modules
  const requiredAgents = [
    "core.js",
    "docparser.js",
    "markdown.js",
    "lab.js",
    "doctor.js",
    "pcm-worklet.js",
    "pipeline.bundle.js",
  ];

  const agentsDir = path.join(publicDir, "agents");
  if (!fs.existsSync(agentsDir)) {
    throw new Error(`[pack-extension] CRITICAL: public/agents directory is missing: ${agentsDir}`);
  }

  for (const agentFile of requiredAgents) {
    const full = path.join(agentsDir, agentFile);
    if (!fs.existsSync(full)) {
      throw new Error(`[pack-extension] CRITICAL: Required agent module missing: ${full}`);
    }
    const stat = fs.statSync(full);
    if (stat.size === 0) {
      throw new Error(`[pack-extension] CRITICAL: Agent file is 0 bytes: ${full}`);
    }
  }

  const pipelineStat = fs.statSync(path.join(agentsDir, "pipeline.bundle.js"));
  if (pipelineStat.size < 10000) {
    throw new Error(
      `[pack-extension] CRITICAL: agents/pipeline.bundle.js is unexpectedly small (${pipelineStat.size} bytes). Run 'npm run build:agents' first.`
    );
  }

  // Drift check: ensure core.js enforces explicit purchase verbs before benign exemptions
  const coreJsText = fs.readFileSync(path.join(agentsDir, "core.js"), "utf-8");
  const verbIdx = coreJsText.indexOf("EXPLICIT_PURCHASE_VERBS.test(combined)");
  const exemptIdx = coreJsText.indexOf("BENIGN_EXEMPTIONS.test(combined)");
  if (verbIdx === -1 || exemptIdx === -1 || verbIdx > exemptIdx) {
    throw new Error(
      "[pack-extension] CRITICAL: Safety regression in public/agents/core.js — EXPLICIT_PURCHASE_VERBS must be checked before BENIGN_EXEMPTIONS."
    );
  }

  log(`[VALIDATION 4/5] All ${requiredAgents.length} client-side agent modules verified in public/agents/ (pipeline.bundle.js: ${pipelineStat.size} bytes)`);

  // 6. Verify Icons & Fonts
  const requiredIcons = [16, 32, 48, 128];
  const iconsDir = path.join(publicDir, "icons");
  if (!fs.existsSync(iconsDir)) {
    throw new Error(`[pack-extension] CRITICAL: public/icons directory is missing: ${iconsDir}`);
  }
  for (const size of requiredIcons) {
    const iconName = `icon${size}.png`;
    const full = path.join(iconsDir, iconName);
    if (!fs.existsSync(full)) {
      throw new Error(`[pack-extension] CRITICAL: Required icon missing: ${full}`);
    }
  }

  const fontsDir = path.join(publicDir, "fonts");
  const fontFiles: string[] = [];
  if (fs.existsSync(fontsDir)) {
    for (const f of fs.readdirSync(fontsDir)) {
      if (f.endsWith(".woff2")) {
        fontFiles.push(f);
      }
    }
  }

  log(`[VALIDATION 5/5] Visual assets verified: 4 icons, ${fontFiles.length} fonts`);

  // 7. Assemble ZIP Archive
  const zip = new JSZip();

  // Root files
  for (const file of rootRequiredFiles) {
    zip.file(file, fs.readFileSync(path.join(publicDir, file)));
  }

  // Agents folder
  const zipAgentsFolder = zip.folder("agents");
  for (const agentFile of requiredAgents) {
    zipAgentsFolder?.file(agentFile, fs.readFileSync(path.join(agentsDir, agentFile)));
  }

  // Icons folder
  const zipIconsFolder = zip.folder("icons");
  for (const size of requiredIcons) {
    const iconName = `icon${size}.png`;
    zipIconsFolder?.file(iconName, fs.readFileSync(path.join(iconsDir, iconName)));
  }

  // Assets folder (cropped city diorama backdrop)
  const zipAssetsFolder = zip.folder("assets");
  zipAssetsFolder?.file("city-diorama.webp", fs.readFileSync(dioramaFullPath));

  // Fonts folder
  if (fontFiles.length > 0) {
    const zipFontsFolder = zip.folder("fonts");
    for (const font of fontFiles) {
      zipFontsFolder?.file(font, fs.readFileSync(path.join(fontsDir, font)));
    }
  }

  // README with clear ChromeOS / Chromebook installation instructions
  const readmeContent = `# Sidekick - Chrome DevTools Protocol (CDP) Browser Companion (Manifest V3)

Enterprise-grade browser companion with Just-In-Time (JIT) CDP hardware automation, click-to-locate citations, and defense-in-depth security.

---

## 💻 Installation on Chromebook (ChromeOS):

1. **Download the ZIP**: Download \`sidekick-extension.zip\` to your Chromebook.
2. **Extract Archive (CRITICAL for ChromeOS)**:
   - Open the **Files** app on your Chromebook.
   - Right-click \`sidekick-extension.zip\` and select **"Extract all"** (or create a folder named \`Sidekick\` under **"My files"** or **"Downloads"** and copy all files into it).
   - *Note: Do NOT try to load directly from the mounted zip drive in the sidebar; it must be extracted into a regular folder.*
3. **Open Extensions Page**:
   - In Google Chrome, open a new tab and navigate to: \`chrome://extensions\`
4. **Enable Developer Mode**:
   - In the top-right corner of \`chrome://extensions\`, toggle **Developer mode** to ON.
   *(Note: This is standard extension developer mode in Chrome; no OS wipe or BIOS developer mode is required).*
5. **Load the Extension**:
   - Click the **"Load unpacked"** button in the top-left corner.
   - Select your extracted \`Sidekick\` folder (the folder containing \`manifest.json\`).
6. **Set Up Gemini API Key**:
   - Click the **Sidekick** extension icon in your Chrome toolbar or side panel.
   - On first launch, enter your free Gemini API key (starts with \`AIzaSy...\`) from [Google AI Studio](https://aistudio.google.com/app/apikey).
   - Default model is **\`gemini-3.5-flash-lite\`**.
7. **Beginner's Manual**:
   - Open \`manual.html\` (or click **Beginner's Manual** inside Settings or Help) for a plain-English guide to every button, drawer, Lab tool, and command. Works offline.

---

## ⚡ Important Notes for Chromebook Users:
- **School / Managed Chromebooks**: If your Chromebook is enrolled in an enterprise or school management program, administrators may disable "Developer mode" in \`chrome://extensions\` or block the \`debugger\` permission. On personal Chromebooks, this is fully unlocked.
- **Chrome Protected Pages**: Chrome strictly prohibits all extensions from automating internal pages like \`chrome://extensions\`, \`chrome://settings\`, or the Chrome Web Store. Navigate to any regular website (e.g., Wikipedia, GitHub, news) to activate Sidekick.
- **Chromebook Apps**: Sidekick controls Chrome browser tabs. It cannot interact with separate Android apps from Google Play or Linux Crostini desktop apps.
`;

  zip.file("README.md", readmeContent);

  // Generate ZIP NodeBuffer
  const outBuffer = await zip.generateAsync({
    type: "nodebuffer",
    compression: "DEFLATE",
    compressionOptions: { level: 9 },
  });

  // 8. POST-PACKAGING INTEGRITY VALIDATION
  log("Validating generated ZIP archive structure…");
  const reloadedZip = await JSZip.loadAsync(outBuffer);
  const zipFileNames = Object.keys(reloadedZip.files).filter((k) => !reloadedZip.files[k].dir);

  // Check manifest inside ZIP
  const zipManifestEntry = reloadedZip.file("manifest.json");
  if (!zipManifestEntry) {
    throw new Error("[pack-extension] CRITICAL: manifest.json missing inside generated ZIP");
  }
  const zipManifestText = await zipManifestEntry.async("text");
  const zipParsedManifest = JSON.parse(zipManifestText);
  if (zipParsedManifest.version !== manifest.version) {
    throw new Error(
      `[pack-extension] CRITICAL: Version mismatch in ZIP manifest (${zipParsedManifest.version} vs ${manifest.version})`
    );
  }

  // Ensure all required agents are in the ZIP
  for (const ag of requiredAgents) {
    const entry = reloadedZip.file(`agents/${ag}`);
    if (!entry) {
      throw new Error(`[pack-extension] CRITICAL: agents/${ag} is missing inside generated ZIP`);
    }
  }

  // Ensure cropped city diorama backdrop is in the ZIP and dead globe bundle is excluded
  const zipDiorama = reloadedZip.file("assets/city-diorama.webp");
  if (!zipDiorama) {
    throw new Error("[pack-extension] CRITICAL: assets/city-diorama.webp missing inside generated ZIP");
  }
  if (reloadedZip.file("cosmos.bundle.js")) {
    throw new Error("[pack-extension] CRITICAL: decommissioned cosmos.bundle.js should not be packaged inside generated ZIP");
  }

  // Ensure all icons are in the ZIP
  for (const s of requiredIcons) {
    const entry = reloadedZip.file(`icons/icon${s}.png`);
    if (!entry) {
      throw new Error(`[pack-extension] CRITICAL: icons/icon${s}.png missing inside generated ZIP`);
    }
  }

  // Calculate uncompressed bytes
  let totalUncompressedBytes = 0;
  for (const name of zipFileNames) {
    const entry = reloadedZip.files[name];
    const data = await entry.async("nodebuffer");
    totalUncompressedBytes += data.length;
    if (data.length === 0) {
      throw new Error(`[pack-extension] CRITICAL: Zero-byte file inside generated ZIP: ${name}`);
    }
  }

  // 9. Write to output destination
  const outputDir = path.dirname(outputPath);
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }
  fs.writeFileSync(outputPath, outBuffer);

  log(`[SUCCESS] Release archive generated: ${outputPath}`);
  log(`  • Compressed size:   ${outBuffer.length.toLocaleString()} bytes`);
  log(`  • Uncompressed size: ${totalUncompressedBytes.toLocaleString()} bytes`);
  log(`  • Packaged files:    ${zipFileNames.length} files`);
  log("==================================================");

  return {
    valid: true,
    fileCount: zipFileNames.length,
    totalUncompressedBytes,
    archiveSizeBytes: outBuffer.length,
    manifestVersion: manifest.version,
    files: zipFileNames,
  };
}

// Execution entry point: ensure process exits with non-zero code on failure
if (process.argv[1] && process.argv[1].endsWith("pack-extension.ts")) {
  validateAndPackExtension().catch((err) => {
    console.error("\n❌ [pack-extension] CRITICAL PACKAGING FAILURE:\n", err.message || err);
    process.exit(1);
  });
}
