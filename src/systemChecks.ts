/** Checks the web app really runs when the audit report or the Doctor opens. */

export interface SystemCheck {
  id: "server" | "key" | "manifest" | "rules" | "download" | "audio" | "private" | "hidden";
  name: string;
  state: "pass" | "warn" | "fail";
  detail: string;
}

/** Hides cards, social security numbers, tokens and keys, and drops characters nobody can see. */
export function scrubText(text: string): string {
  return String(text || "")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/\b\d{4}[-\s]?\d{4}[-\s]?\d{4}[-\s]?\d{4}\b/g, "[REDACTED_CREDIT_CARD]")
    .replace(/\b\d{3}-\d{2}-\d{4}\b/g, "[REDACTED_SSN]")
    .replace(/\bBearer\s+[A-Za-z0-9._-]+/g, "Bearer [REDACTED_AUTH_TOKEN]")
    .replace(/\bAIza[0-9A-Za-z_-]{10,}/g, "[REDACTED_API_KEY]");
}

// Invented values, only here to see that they get hidden
const PRIVATE_SAMPLES = ["4111 1111 1111 1111", "078-05-1120", "Bearer sample.token-123", "AIza" + "SampleSampleSample"];

type Outcome = Pick<SystemCheck, "state" | "detail">;

async function attempt(check: () => Promise<Outcome> | Outcome): Promise<Outcome> {
  try {
    return await check();
  } catch (err) {
    return { state: "fail", detail: err instanceof Error ? err.message : "Could not be checked" };
  }
}

async function load(path: string): Promise<Response> {
  const res = await fetch(path, { cache: "no-store", signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`${path} answered ${res.status}`);
  return res;
}

export async function runSystemChecks(): Promise<SystemCheck[]> {
  const health = load("/api/health").then((r) => r.json());
  const manifest = load("/manifest.json").then((r) => r.json());
  health.catch(() => {});
  manifest.catch(() => {});

  const list: Array<[SystemCheck["id"], string, () => Promise<Outcome> | Outcome]> = [
    ["server", "Server", async () => ((await health).status === "ok" ? { state: "pass", detail: "Answering" } : { state: "fail", detail: "Not ready" })],
    ["key", "Gemini key on server", async () => ((await health).hasApiKey ? { state: "pass", detail: "Set" } : { state: "warn", detail: "Missing, answers are simulated" })],
    ["manifest", "Extension manifest", async () => {
      const m = await manifest;
      return m.manifest_version === 3 && m.version ? { state: "pass", detail: `v${m.version}` } : { state: "fail", detail: "Not a Manifest V3 file" };
    }],
    ["rules", "Extension script rules", async () => {
      const rules = String((await manifest).content_security_policy?.extension_pages || "");
      const scripts = (rules.match(/script-src ([^;]*)/) || [])[1]?.trim();
      return scripts === "'self'" ? { state: "pass", detail: "Own scripts only" } : { state: "fail", detail: scripts ? `Also allows ${scripts}` : "No rule set" };
    }],
    ["download", "Extension download", async () => {
      const bytes = new Uint8Array(await (await load("/sidekick-extension.zip")).arrayBuffer());
      return bytes[0] === 0x50 && bytes[1] === 0x4b ? { state: "pass", detail: `${Math.round(bytes.length / 1024)} KB ZIP` } : { state: "fail", detail: "Not a ZIP file" };
    }],
    ["audio", "Microphone script", async () =>
      (await (await load("/agents/pcm-worklet.js")).text()).includes("registerProcessor") ? { state: "pass", detail: "Found" } : { state: "fail", detail: "Missing" }],
    ["private", "Private details hidden", () => {
      const out = scrubText(PRIVATE_SAMPLES.join("\n"));
      const hidden = PRIVATE_SAMPLES.filter((s) => !out.includes(s)).length;
      return { state: hidden === PRIVATE_SAMPLES.length ? "pass" : "fail", detail: `${hidden} of ${PRIVATE_SAMPLES.length} samples` };
    }],
    ["hidden", "Invisible characters removed", () =>
      scrubText("a\u200Bb\u200Dc\uFEFF") === "abc" ? { state: "pass", detail: "Sample cleaned" } : { state: "fail", detail: "Sample still has them" }],
  ];
  return Promise.all(list.map(async ([id, name, check]) => ({ id, name, ...(await attempt(check)) })));
}
