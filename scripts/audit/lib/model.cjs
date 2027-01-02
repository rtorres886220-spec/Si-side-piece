// Stand-in for generativelanguage.googleapis.com. Same URL, same streaming format, no real model.
const https = require("https");
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

function cert(dir) {
  const key = path.join(dir, "k.pem"), crt = path.join(dir, "c.pem");
  if (!fs.existsSync(crt)) execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", crt, "-days", "3", "-subj", "/CN=generativelanguage.googleapis.com"], { stdio: "ignore" });
  return { key: fs.readFileSync(key), cert: fs.readFileSync(crt) };
}
const textOf = (c) => (c?.parts || []).map((p) => p.text || "").join("\n");
function classify(body) {
  const sys = textOf(body.systemInstruction);
  const contents = body.contents || [];
  const prompt = textOf(contents[contents.length - 1]);
  let kind = "other";
  if (/assistant in the user's browser side panel/.test(sys)) kind = "answer";
  else if (/autonomous browser agent/.test(sys)) kind = "agent";
  else if (/^Break the USER OBJECTIVE/.test(prompt)) kind = "plan";
  else if (/check a draft answer/.test(sys)) kind = "review";
  else if (/^Summarize this webpage/.test(prompt)) kind = "summarize";
  else if (/comparing multiple open tabs/.test(sys)) kind = "compare";
  else if (/external web verification/.test(sys)) kind = "verify";
  else if (/attached document or image/.test(sys)) kind = "attachment";
  return { kind, sys, prompt, turns: contents.length };
}
const json = (o) => JSON.stringify(o);
/** Default brain: answers from what is really in the prompt, so stale or missing page text shows up. */
function defaultBrain({ kind, prompt, sys }) {
  const seen = (re) => (prompt.match(re) || [])[1] || "";
  if (kind === "answer") {
    const q = (prompt.split("\nUSER: ").pop() || "").trim();
    const price = seen(/Current price: ?\n?\$(\d+)/);
    return { text: json({ needsBrowser: false, answer: `Reply to "${q.slice(0, 80)}". Title seen: ${seen(/Title: (.*)/).slice(0, 80)}. Price seen: ${price || "none"}.`, citations: [] }) };
  }
  if (kind === "summarize") return { text: json({ summary: "A short overview of the page.", bullets: [{ text: "First point", quote: seen(/\nURL: [^\n]*\n\n(?:[#*\[(-][^\n]*\n+)*([^\n]{10,80})/) }] }) };
  if (kind === "plan") return { text: json({ steps: [{ description: "Do what was asked", requiresUserInfo: false, precondition: {}, expectedPostcondition: { type: "dom_mutated" } }] }) };
  if (kind === "review") return { text: json({ answer: seen(/DRAFT ANSWER:\n([\s\S]*?)\n\n<<</) || "checked" }) };
  if (kind === "agent") return { text: json(decision({ actionType: "FINISH", summary: "Done." })) };
  return { text: `Plain reply for ${kind}.` };
}
const decision = (d) => ({ visualCheck: "", thought: "", checklist: [], targetId: "", value: "", pressEnter: false, evidenceNotes: [], summary: "", ...d });

function startModel({ dir, brain = defaultBrain }) {
  const calls = [];
  const api = { calls, brain, port: 0, defaultBrain };
  const server = https.createServer(cert(dir), (req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", async () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
      if (req.method === "OPTIONS") { res.writeHead(204, cors); return res.end(); }
      const refused = req.method === "GET" && api.lookup?.(req.url);
      if (refused) { res.writeHead(refused.status, { ...cors, "content-type": "application/json" }); return res.end(json(refused.body)); }
      if (req.method === "GET") { res.writeHead(200, { ...cors, "content-type": "application/json" }); return res.end(json({ models: [{ name: "models/gemini-3.5-flash-lite", supportedGenerationMethods: ["generateContent"] }] })); }
      let body = {};
      try { body = JSON.parse(raw); } catch {}
      const info = classify(body);
      const images = (body.contents || []).flatMap((c) => c.parts || []).filter((p) => p.inlineData).reduce((n, p) => n + p.inlineData.data.length, 0);
      const call = { n: calls.length + 1, t: Date.now(), url: req.url, key: req.headers["x-goog-api-key"] ? "header" : "none", kind: info.kind, model: (req.url.match(/models\/([^:]+)/) || [])[1], bytes: raw.length, textChars: raw.length - images, imageChars: images, thinking: body.generationConfig?.thinkingConfig?.thinkingLevel || "", turns: info.turns, tools: (body.tools || []).length, prompt: info.prompt, sys: info.sys, aborted: false };
      calls.push(call);
      res.on("close", () => { if (!res.writableEnded) call.aborted = true; });
      const out = (await api.brain({ ...info, call, body, n: calls.length })) || defaultBrain(info);
      if (out.hang) return;
      if (out.delayMs) await new Promise((r) => setTimeout(r, out.delayMs));
      if (out.status && out.status !== 200) {
        res.writeHead(out.status, { ...cors, "content-type": "application/json", ...(out.headers || {}) });
        res.end(typeof out.body === "string" ? out.body : json(out.body || { error: { code: out.status, message: `HTTP ${out.status}`, status: "X" } }));
        call.end = Date.now(); return;
      }
      const streaming = req.url.includes("streamGenerateContent");
      const text = String(out.text ?? "");
      if (!streaming) { res.writeHead(200, { ...cors, "content-type": "application/json" }); res.end(json({ candidates: [{ content: { parts: [{ text }] }, finishReason: out.finishReason || "STOP" }] })); call.end = Date.now(); return; }
      res.writeHead(200, { ...cors, "content-type": "text/event-stream" });
      const n = out.chunks || 3;
      const size = Math.max(1, Math.ceil(text.length / n));
      for (let i = 0; i < text.length; i += size) {
        if (res.destroyed) break;
        res.write(`data: ${json({ candidates: [{ content: { role: "model", parts: [{ text: text.slice(i, i + size) }] }, index: 0 }] })}\r\n\r\n`);
        if (out.cutAfter && i / size + 1 >= out.cutAfter) { res.destroy(); call.end = Date.now(); return; }
        if (out.chunkDelayMs) await new Promise((r) => setTimeout(r, out.chunkDelayMs));
      }
      if (!res.destroyed) res.end(`data: ${json({ candidates: [{ content: { role: "model", parts: [{ text: "" }] }, finishReason: out.finishReason || "STOP", index: 0 }], usageMetadata: { promptTokenCount: Math.round(raw.length / 4) } })}\r\n\r\n`);
      call.end = Date.now();
    });
  });
  return new Promise((r) => server.listen(0, "127.0.0.1", () => { api.port = server.address().port; api.server = server; r(api); }));
}
module.exports = { startModel, decision, classify };
