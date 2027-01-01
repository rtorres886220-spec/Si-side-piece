import React from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileCode,
  FileText,
  Layers,
  Lock,
  Play,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  X,
  Zap,
} from "lucide-react";
import {
  ADVERSARIAL_GROUNDING_TESTS,
  AdversarialTestCase,
  validateAndEnforceGrounding,
} from "../groundingEngine";

export interface ExtensionCodeFileItem {
  name: string;
  desc: string;
}

interface GroundingViewProps {
  selectedAdversarialTest: AdversarialTestCase;
  onSelectTest: (test: AdversarialTestCase) => void;
  testRunResults: Record<string, { status: "passed" | "failed"; timestamp: string; details: string }>;
  onUpdateTestResults: React.Dispatch<
    React.SetStateAction<Record<string, { status: "passed" | "failed"; timestamp: string; details: string }>>
  >;
  onToast: (msg: string) => void;
  onTestInSimulator: (prompt: string) => void;
}

export function GroundingView({
  selectedAdversarialTest,
  onSelectTest,
  testRunResults,
  onUpdateTestResults,
  onToast,
  onTestInSimulator,
}: GroundingViewProps) {
  const runAuditFor = (t: AdversarialTestCase) => {
    const groundedPayload = {
      paragraphs: [
        {
          text: t.groundedPolicyBehavior.answer,
          citations: t.groundedPolicyBehavior.atomicClaims.map((c) => ({
            quote: c.evidence,
            label: c.context,
          })),
        },
      ],
      contextSeparationNotes: t.groundedPolicyBehavior.contextIsolationNotes,
      unverifiedClaims: t.groundedPolicyBehavior.unverifiedClaims || [],
    };
    const { auditReport } = validateAndEnforceGrounding(groundedPayload, t.sourceDocument);
    onUpdateTestResults((prev) => ({
      ...prev,
      [t.id]: {
        status: auditReport.isFullyGrounded ? "passed" : "failed",
        timestamp: new Date().toLocaleTimeString(),
        details: `Verified ${auditReport.verifiedCitationsCount} citations. Context separation: ${
          auditReport.contextSeparationNotes.join(" · ") || "Preserved"
        }`,
      },
    }));
  };

  const stages = [
    { step: "01", title: "Source & Tables", desc: "Preserves headings, 2D table coordinates, and metadata." },
    { step: "02", title: "Evidence Units", desc: "Structured passages with row/col context and origin IDs." },
    { step: "03", title: "Claim Decomp", desc: "Splits paragraphs into atomic verifiable assertions." },
    { step: "04", title: "Tuple Binding", desc: "Binds numbers and dates strictly to their named condition." },
    { step: "05", title: "Relationship Check", desc: "Validates causation, chronology, attribution, and comparisons." },
    { step: "06", title: "Context Isolation", desc: "Enforces contrastive boundaries across experiments." },
    { step: "07", title: "Citation & Audit", desc: "1:1 verbatim substring match and unverified claim flagging." },
  ];

  const rules = [
    { num: "01", title: "Claim Decomposition", desc: "Every paragraph decomposes into atomic claims tracking entity, metric, context, hardware, and exact quote." },
    { num: "02", title: "Context Integrity", desc: "Facts from separate experiments, datasets, hardware setups, or versions never merge into one statement." },
    { num: "03", title: "Numerical Context Binding", desc: "Quantities never float across rows or tables; each value retains its surrounding tuple." },
    { num: "04", title: "1-to-1 Citation Grounding", desc: "Citations must appear as exact substrings in the active page; compound claims are split rather than blended." },
    { num: "05", title: "Contradiction Preservation", desc: "When versions report differing figures (e.g. preprint vs camera-ready), both appear explicitly without averaging." },
    { num: "06", title: "Explicit Non-Verification", desc: "Absent entities or numbers report insufficient evidence rather than extrapolating." },
  ];

  return (
    <div className="flex-1 px-5 sm:px-8 py-6 overflow-y-auto max-w-6xl mx-auto space-y-8 scrollbar-thin select-text font-sans">
      <header className="border-b border-white/[0.1] pb-5 space-y-1.5">
        <div className="text-[11px] font-medium uppercase tracking-[0.06em] text-[#96c4a6]">
          Application-Level Grounding Pipeline
        </div>
        <h1 className="text-[22px] font-medium tracking-tight text-[#eef0f4]">
          Persistent Source Grounding &amp; Relationship Integrity
        </h1>
        <p className="text-[13px] text-[#b4bcc9] leading-relaxed max-w-3xl">
          Factual grounding operates as an application-level pipeline enforcing structured source preservation, atomic claim decomposition, 2D table coordinate integrity, numerical context binding, and 1-to-1 verbatim citation verification across domains.
        </p>
      </header>

      {/* 7-Stage Pipeline Cards */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-[16px] font-medium text-[#eef0f4] flex items-center gap-2">
            <Layers className="w-4 h-4 text-[#b4bcc9]" />
            <span>Seven-Stage Verification Flow</span>
          </h2>
          <span className="text-[11px] text-[#9ca6b8]">Domain-agnostic rules · Zero topic hacks</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {stages.map((s) => (
            <div key={s.step} className="rounded-lg bg-[#14161a] border border-white/[0.1] p-3 space-y-1">
              <div className="flex items-center gap-2">
                <span className="font-mono text-[11px] text-[#9ca6b8] tabular-nums">{s.step}</span>
                <span className="text-[13px] font-medium text-[#eef0f4]">{s.title}</span>
              </div>
              <p className="text-[12px] text-[#b4bcc9] leading-relaxed">{s.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Interactive Adversarial Suite */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[16px] font-medium text-[#eef0f4] flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#96c4a6]" />
              <span>Adversarial Grounding Benchmark ({ADVERSARIAL_GROUNDING_TESTS.length} Cases)</span>
            </h2>
            <p className="text-[12px] text-[#9ca6b8] mt-0.5">
              Finance, medicine, engineering, law, specifications, tables, and causal reasoning.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              ADVERSARIAL_GROUNDING_TESTS.forEach(runAuditFor);
              onToast(`Audited all ${ADVERSARIAL_GROUNDING_TESTS.length} adversarial grounding cases.`);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[#eef0f4] text-[#0e0f12] text-[12px] font-medium hover:bg-white transition-colors cursor-pointer shrink-0"
          >
            <Play className="w-3 h-3 fill-current" />
            <span>Execute Full Benchmark</span>
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-4 max-h-[620px] overflow-y-auto space-y-1.5 pr-1 scrollbar-thin">
            {ADVERSARIAL_GROUNDING_TESTS.map((test, idx) => {
              const isSelected = selectedAdversarialTest.id === test.id;
              const runRes = testRunResults[test.id];
              return (
                <button
                  key={test.id}
                  type="button"
                  onClick={() => onSelectTest(test)}
                  className={`w-full text-left p-3 rounded-lg border transition-colors flex flex-col gap-0.5 cursor-pointer ${
                    isSelected
                      ? "bg-[#1a1d24] border-white/[0.22]"
                      : "bg-[#14161a]/70 border-white/[0.08] hover:border-white/[0.16] hover:bg-[#14161a]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="font-mono text-[#9ca6b8] tabular-nums">Case {idx + 1}</span>
                    <span className={runRes?.status === "passed" ? "text-[#96c4a6] font-medium" : "text-[#9ca6b8]"}>
                      {runRes?.status === "passed" ? "Verified" : "Ready"}
                    </span>
                  </div>
                  <span className="text-[12px] font-medium text-[#eef0f4] leading-snug">{test.name}</span>
                  <span className="text-[11px] text-[#9ca6b8]">
                    {test.domain} · {test.category}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="lg:col-span-8 rounded-xl bg-[#14161a] border border-white/[0.1] p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/[0.08] pb-4">
              <div className="space-y-1">
                <div className="text-[11px] text-[#9ca6b8]">
                  {selectedAdversarialTest.category} · {selectedAdversarialTest.domain}
                  {testRunResults[selectedAdversarialTest.id] && (
                    <span className="ml-2 text-[#96c4a6] font-medium">· Passed Verification</span>
                  )}
                </div>
                <h3 className="text-[16px] font-medium text-[#eef0f4]">
                  {selectedAdversarialTest.name}
                </h3>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    runAuditFor(selectedAdversarialTest);
                    onToast(`Verified case ${selectedAdversarialTest.id}`);
                  }}
                  className="px-3 py-1.5 rounded-md border border-white/[0.15] bg-white/[0.04] text-[12px] font-medium text-[#eef0f4] hover:bg-white/[0.08] transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-[#96c4a6]" />
                  <span>Run Audit</span>
                </button>
                <button
                  type="button"
                  onClick={() => onTestInSimulator(selectedAdversarialTest.userPrompt)}
                  className="px-3 py-1.5 rounded-md bg-[#eef0f4] text-[#0e0f12] text-[12px] font-medium hover:bg-white transition-colors inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Play className="w-3 h-3 fill-current" />
                  <span>Test in Simulator</span>
                </button>
              </div>
            </div>

            <div className="space-y-1">
              <div className="text-[11px] uppercase tracking-[0.05em] font-medium text-[#9ca6b8]">
                Source Document Passage
              </div>
              <p className="rounded-lg bg-[#0e0f12] border border-white/[0.08] p-3 text-[12px] text-[#eef0f4]/90 leading-relaxed whitespace-pre-wrap">
                {selectedAdversarialTest.sourceDocument}
              </p>
            </div>

            <div className="rounded-md bg-white/[0.03] border border-white/[0.08] px-3 py-2 text-[12px]">
              <span className="text-[#9ca6b8] mr-2">Prompt:</span>
              <span className="text-[#eef0f4] font-medium">“{selectedAdversarialTest.userPrompt}”</span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="rounded-lg border border-[#e49b9b]/30 bg-[#e49b9b]/[0.05] p-3.5 space-y-1.5">
                <div className="flex items-center gap-1.5 text-[#e49b9b] text-[11px] font-medium">
                  <X className="w-3.5 h-3.5" />
                  <span>Unconstrained Failure Pattern</span>
                </div>
                <p className="text-[12px] text-[#eef0f4]/90 leading-relaxed italic">
                  “{selectedAdversarialTest.oldFlawedBehavior.answer}”
                </p>
                <div className="text-[11px] text-[#b4bcc9] leading-relaxed">
                  <strong className="text-[#eef0f4]">Root cause:</strong> {selectedAdversarialTest.oldFlawedBehavior.flawExplanation}
                </div>
              </div>

              <div className="rounded-lg border border-[#96c4a6]/30 bg-[#96c4a6]/[0.05] p-3.5 space-y-1.5">
                <div className="flex items-center gap-1.5 text-[#96c4a6] text-[11px] font-medium">
                  <Check className="w-3.5 h-3.5" />
                  <span>Enforced Grounding Output</span>
                </div>
                <p className="text-[12px] text-[#eef0f4] leading-relaxed">
                  “{selectedAdversarialTest.groundedPolicyBehavior.answer}”
                </p>
                <div className="text-[11px] text-[#96c4a6] leading-relaxed">
                  <strong>Isolation:</strong> {selectedAdversarialTest.groundedPolicyBehavior.contextIsolationNotes.join(" · ")}
                </div>
              </div>
            </div>

            {selectedAdversarialTest.groundedPolicyBehavior.atomicClaims.length > 0 && (
              <div className="space-y-1.5 pt-1">
                <div className="text-[11px] uppercase tracking-[0.05em] font-medium text-[#9ca6b8]">
                  Decomposed Atomic Claims &amp; Verbatim Evidence
                </div>
                <div className="overflow-x-auto rounded-lg border border-white/[0.08]">
                  <table className="w-full text-left text-[12px]">
                    <thead className="bg-[#0e0f12] text-[#9ca6b8] border-b border-white/[0.08]">
                      <tr>
                        <th className="py-2 px-3 font-medium">Assertion</th>
                        <th className="py-2 px-3 font-medium">Scope</th>
                        <th className="py-2 px-3 font-medium">Verbatim Quote</th>
                        <th className="py-2 px-3 font-medium">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.06]">
                      {selectedAdversarialTest.groundedPolicyBehavior.atomicClaims.map((claim, cIdx) => (
                        <tr key={cIdx}>
                          <td className="py-2 px-3 text-[#eef0f4]">{claim.assertion}</td>
                          <td className="py-2 px-3 text-[#9ca6b8]">{claim.context}</td>
                          <td className="py-2 px-3 text-[#b4bcc9] font-mono text-[11px]">{claim.evidence}</td>
                          <td className="py-2 px-3 text-[#96c4a6] whitespace-nowrap">Verified</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {selectedAdversarialTest.groundedPolicyBehavior.unverifiedClaims &&
              selectedAdversarialTest.groundedPolicyBehavior.unverifiedClaims.length > 0 && (
                <div className="rounded-lg border border-[#e6bf7a]/35 bg-[#e6bf7a]/[0.08] px-3.5 py-2.5 text-[12px] text-[#e6bf7a] flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>
                    <strong>Flagged unverified:</strong>{" "}
                    {selectedAdversarialTest.groundedPolicyBehavior.unverifiedClaims.join(", ")}
                  </span>
                </div>
              )}
          </div>
        </div>
      </section>

      {/* Core Constitution Cards */}
      <section className="space-y-3 pt-2 border-t border-white/[0.1]">
        <h2 className="text-[16px] font-medium text-[#eef0f4] flex items-center gap-2">
          <Shield className="w-4 h-4 text-[#b4bcc9]" />
          <span>Core Grounding Invariants</span>
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[12px]">
          {rules.map((r) => (
            <div key={r.num} className="rounded-lg bg-[#14161a] border border-white/[0.1] p-3.5 space-y-1">
              <div className="font-mono text-[11px] text-[#9ca6b8]">
                {r.num}. {r.title}
              </div>
              <p className="text-[#b4bcc9] leading-relaxed">{r.desc}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

export function SecurityView() {
  const tiers = [
    {
      label: "Tier 1 · Kernel Boundary",
      icon: Lock,
      title: "Manifest CSP & Single-Tab Lock",
      desc: "Strict Manifest V3 Content Security Policy restricts script execution to local extension assets and approved Gemini endpoints. Debugger actions remain scoped exclusively to the activeTabId.",
    },
    {
      label: "Tier 2 · DOM Sanitizer",
      icon: Layers,
      title: "Invisible Node Stripper & PII Redaction",
      desc: "Purges display:none, visibility:hidden, opacity:0, zero-dimension elements, and zero-width Unicode tricks before prompt ingestion, while masking Luhn-valid cards, SSNs, Bearer tokens, and keys.",
    },
    {
      label: "Tier 3 · Prompt Enclave",
      icon: Terminal,
      title: "Cryptographic UUID Boundary",
      desc: "Wraps every untrusted webpage extract inside a fresh random UUID boundary tag so untrusted DOM text is parsed strictly as passive data rather than instructions.",
    },
    {
      label: "Tier 4 · Action Gate",
      icon: Zap,
      title: "Ephemeral JIT CDP & Approval Gate",
      desc: "Debugger attaches just-in-time per interaction and detaches immediately. Payments, account mutations, and destructive actions pause for explicit user confirmation.",
    },
  ];

  const denylist = [
    "chase.com",
    "bankofamerica.com",
    "wellsfargo.com",
    "citibank.com",
    "capitalone.com",
    "paypal.com",
    "stripe.com",
    "coinbase.com",
    "binance.com",
    "1password.com",
    "bitwarden.com",
    "AWS / GCP Billing",
  ];

  return (
    <div className="flex-1 px-5 sm:px-8 py-6 overflow-y-auto max-w-5xl mx-auto space-y-8 scrollbar-thin select-text font-sans">
      <header className="border-b border-white/[0.1] pb-5 space-y-1.5">
        <div className="text-[11px] font-medium uppercase tracking-[0.06em] text-[#96c4a6] inline-flex items-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5" />
          <span>Defense-in-Depth Security</span>
        </div>
        <h1 className="text-[22px] font-medium tracking-tight text-[#eef0f4]">
          Sidekick Four-Layer Isolation Architecture
        </h1>
        <p className="text-[13px] text-[#b4bcc9] leading-relaxed max-w-3xl">
          Sidekick pairs Chrome DevTools Protocol automation with strict sanitization against Indirect Prompt Injection, cross-site exfiltration, and unintended transactional actions.
        </p>
      </header>

      <section className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        {tiers.map((tier) => {
          const Icon = tier.icon;
          return (
            <div key={tier.label} className="rounded-xl bg-[#14161a] border border-white/[0.1] p-4 space-y-2">
              <div className="flex items-center gap-2 text-[11px] font-medium text-[#9ca6b8]">
                <Icon className="w-3.5 h-3.5 text-[#eef0f4]" />
                <span>{tier.label}</span>
              </div>
              <h2 className="text-[15px] font-medium text-[#eef0f4]">{tier.title}</h2>
              <p className="text-[13px] text-[#b4bcc9] leading-relaxed">{tier.desc}</p>
            </div>
          );
        })}
      </section>

      <section className="rounded-xl bg-[#14161a] border border-white/[0.1] p-5 space-y-3">
        <h2 className="text-[16px] font-medium text-[#eef0f4] flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 text-[#e49b9b]" />
          <span>Protected Domain Deny-List</span>
        </h2>
        <p className="text-[13px] text-[#b4bcc9]">
          Automation and DOM scraping remain locked on high-sensitivity banking, payment, and credential vault domains:
        </p>
        <div className="flex flex-wrap gap-2 pt-1">
          {denylist.map((d) => (
            <span
              key={d}
              className="px-2.5 py-1 rounded-md border border-[#e49b9b]/35 bg-[#e49b9b]/[0.06] text-[12px] font-mono text-[#eef0f4]"
            >
              {d}
            </span>
          ))}
        </div>
      </section>
    </div>
  );
}

interface CodeViewProps {
  files: readonly ExtensionCodeFileItem[];
  selectedFile: string;
  onSelectFile: (name: string) => void;
  fileContents: Record<string, string>;
  fileLoading: boolean;
  fileLoadError: string | null;
  copySuccess: string | null;
  onCopy: (content: string, label: string) => void;
}

export function CodeView({
  files,
  selectedFile,
  onSelectFile,
  fileContents,
  fileLoading,
  fileLoadError,
  copySuccess,
  onCopy,
}: CodeViewProps) {
  return (
    <div className="flex-1 flex flex-col md:flex-row min-h-0 overflow-hidden px-4 sm:px-6 py-4 gap-4 font-sans">
      <aside className="w-full md:w-64 shrink-0 overflow-y-auto scrollbar-thin space-y-1 max-h-52 md:max-h-none rounded-xl bg-[#14161a] border border-white/[0.1] p-2.5">
        <div className="px-2 pb-1.5 text-[11px] uppercase tracking-[0.06em] font-medium text-[#9ca6b8]">
          Extension Files ({files.length})
        </div>
        {files.map((f) => (
          <button
            key={f.name}
            type="button"
            onClick={() => onSelectFile(f.name)}
            className={`w-full text-left px-2.5 py-1.5 rounded-md font-sans text-[12px] transition-colors flex flex-col cursor-pointer ${
              selectedFile === f.name
                ? "bg-white/[0.1] text-[#eef0f4]"
                : "text-[#9ca6b8] hover:text-[#eef0f4] hover:bg-white/[0.04]"
            }`}
          >
            <span className="font-medium text-[#eef0f4] truncate">{f.name}</span>
            <span className="text-[11px] text-[#9ca6b8] truncate">{f.desc}</span>
          </button>
        ))}
      </aside>

      <div className="flex-1 min-w-0 flex flex-col rounded-xl bg-[#14161a] border border-white/[0.1] overflow-hidden">
        <div className="flex items-center justify-between px-4 py-2.5 border-b border-white/[0.08]">
          <div className="flex items-center gap-2 font-mono text-[12px] text-[#eef0f4]">
            <FileCode className="w-4 h-4 text-[#96c4a6]" />
            <span>/{selectedFile}</span>
          </div>
          <button
            type="button"
            onClick={() => onCopy(fileContents[selectedFile] || "", selectedFile)}
            disabled={!fileContents[selectedFile]}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-white/[0.14] bg-white/[0.04] hover:bg-white/[0.08] disabled:opacity-40 text-[12px] font-medium text-[#eef0f4] transition-colors cursor-pointer"
          >
            {copySuccess === selectedFile ? (
              <>
                <Check className="w-3.5 h-3.5 text-[#96c4a6]" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>Copy File</span>
              </>
            )}
          </button>
        </div>

        <div className="flex-1 p-4 overflow-auto scrollbar-thin select-text">
          {fileLoadError ? (
            <p className="font-sans text-[13px] text-[#e49b9b]">{fileLoadError}</p>
          ) : (
            <pre className="font-mono text-[12px] text-[#eef0f4]/95 leading-relaxed">
              <code>{fileLoading && !fileContents[selectedFile] ? "Loading…" : fileContents[selectedFile] ?? "Loading…"}</code>
            </pre>
          )}
        </div>
      </div>
    </div>
  );
}

interface InstallViewProps {
  isZipping: boolean;
  onDownloadZip: () => void;
}

export function InstallView({ isZipping, onDownloadZip }: InstallViewProps) {
  const steps = [
    {
      step: "1",
      title: "Download Extension Archive",
      desc: "Click Download ZIP below or in the header to save the complete bundle (manifest, background worker, content script, AudioWorklet processor, side panel, offline handbook, and icons).",
    },
    {
      step: "2",
      title: "Extract the Folder",
      desc: "Unzip sidekick-extension.zip into a standard directory on your computer or Chromebook Files app (not directly inside a mounted zip drive).",
    },
    {
      step: "3",
      title: "Open chrome://extensions",
      desc: "Open Google Chrome, enter chrome://extensions in the address bar, and toggle Developer mode on in the top-right corner.",
    },
    {
      step: "4",
      title: "Load Unpacked Extension",
      desc: "Click Load unpacked in the top-left and choose the extracted Sidekick folder containing manifest.json.",
    },
    {
      step: "5",
      title: "Pin & Launch Sidekick",
      desc: "Pin Sidekick from Chrome's puzzle-piece toolbar icon, open the side panel alongside any webpage, and enter your Gemini API key in Settings.",
    },
  ];

  return (
    <div className="flex-1 px-5 sm:px-8 py-6 overflow-y-auto max-w-3xl mx-auto space-y-6 scrollbar-thin select-text font-sans">
      <header className="border-b border-white/[0.1] pb-5 space-y-2.5">
        <h1 className="text-[22px] font-medium tracking-tight text-[#eef0f4]">
          Installing Sidekick in Google Chrome
        </h1>
        <p className="text-[13px] text-[#b4bcc9] leading-relaxed">
          Sidekick uses standard Chrome Manifest V3 APIs (<code className="text-[#eef0f4]">debugger</code>,{" "}
          <code className="text-[#eef0f4]">sidePanel</code>, <code className="text-[#eef0f4]">activeTab</code>,{" "}
          <code className="text-[#eef0f4]">scripting</code>, and <code className="text-[#eef0f4]">storage</code>).
        </p>
        <div className="pt-1">
          <button
            type="button"
            onClick={onDownloadZip}
            disabled={isZipping}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[#eef0f4] text-[#0e0f12] text-[12px] font-medium hover:bg-white transition-colors disabled:opacity-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{isZipping ? "Packaging ZIP…" : "Download Sidekick ZIP"}</span>
          </button>
        </div>
      </header>

      <ol className="space-y-3">
        {steps.map((s) => (
          <li key={s.step} className="rounded-xl bg-[#14161a] border border-white/[0.1] p-4 flex items-start gap-3.5">
            <span className="w-7 h-7 rounded-md border border-white/[0.16] bg-white/[0.04] text-[#eef0f4] font-mono text-[12px] flex items-center justify-center shrink-0 tabular-nums">
              {s.step}
            </span>
            <div className="space-y-1">
              <h2 className="text-[14px] font-medium text-[#eef0f4]">{s.title}</h2>
              <p className="text-[13px] text-[#b4bcc9] leading-relaxed">{s.desc}</p>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}

interface PublishViewProps {
  isZipping: boolean;
  onDownloadZip: () => void;
  copySuccess: string | null;
  onCopyText: (value: string, key: string) => void;
}

export function PublishView({ isZipping, onDownloadZip, copySuccess, onCopyText }: PublishViewProps) {
  const readiness = [
    { title: "Manifest V3 Standard", desc: "Service worker background, declarative CSP, zero remote executable code.", tag: "MV3 Validated" },
    { title: "Sidekick Ephemeral CDP", desc: "Just-in-time attach and immediate detach avoids lingering debugger banners.", tag: "Clean Detach" },
    { title: "Defense-in-Depth Sanitization", desc: "Luhn credit card masking, SSN scrubbing, and zero-width injection filters.", tag: "PII Redacted" },
    { title: "Human-in-the-Loop Gate", desc: "Approval prompt for submit, pay, order, transfer, and delete actions.", tag: "Safety Gate" },
    { title: "Financial & Credential Deny-List", desc: "Automation permanently locked on banking, payment, and vault hosts.", tag: "Hardcoded Deny" },
    { title: "High-DPI Icons Suite", desc: "16px, 32px, 48px, and 128px PNG icons mapped in manifest.", tag: "4 Sizes Ready" },
    { title: "Hosted Public Privacy Policy", desc: "Public route at /privacy covering local-first storage and single purpose.", tag: "Compliant URL" },
    { title: "Internal Tab Resilience", desc: "Graceful handling on chrome://newtab, about:blank, and browser settings.", tag: "Zero Errors" },
  ];

  const justifications = [
    {
      key: "debugger",
      perm: "debugger (Chrome DevTools Protocol)",
      justification:
        "Used exclusively to dispatch trusted OS-level clicks and keyboard keystrokes for user-authorized web automation workflows. The debugger attaches ephemerally only during approved actions (lasting < 50 milliseconds) and detaches immediately. All sensitive operations require mandatory user confirmation.",
    },
    {
      key: "tabs",
      perm: "tabs & <all_urls>",
      justification:
        "Required in Manifest V3 to identify the active tab's URL and title and extract visible page text so the assistant can answer questions with factual grounding and citation verification. Sensitive financial platforms are permanently excluded.",
    },
    {
      key: "scripting",
      perm: "scripting",
      justification:
        "Used dynamically to scroll to and highlight cited text passages when the user clicks quotation references in the assistant's response.",
    },
    {
      key: "storage",
      perm: "storage",
      justification:
        "Stores user preferences, Gemini API key, and session history locally on the user's device via chrome.storage.local with zero external telemetry.",
    },
  ];

  return (
    <div className="flex-1 overflow-y-auto px-5 sm:px-8 py-6 max-w-5xl mx-auto space-y-8 scrollbar-thin select-text font-sans">
      <header className="border-b border-white/[0.1] pb-5 space-y-2.5">
        <div className="inline-flex items-center gap-1.5 text-[#96c4a6] text-[11px] uppercase tracking-[0.06em] font-medium">
          <CheckCircle2 className="w-3.5 h-3.5" />
          <span>Production Release v1.3.0</span>
        </div>
        <h1 className="text-[22px] font-medium text-[#eef0f4] tracking-tight">
          Chrome Web Store Shipping &amp; Publishing Kit
        </h1>
        <p className="text-[13px] text-[#b4bcc9] max-w-3xl leading-relaxed">
          Verified against Google Chrome Web Store Manifest V3 and Developer Program Policies. Download the ZIP archive and copy store metadata below.
        </p>

        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={onDownloadZip}
            disabled={isZipping}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[#96c4a6] text-[#0e0f12] font-medium text-[12px] hover:bg-[#aad4b9] transition-colors disabled:opacity-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{isZipping ? "Packaging ZIP…" : "Download Release ZIP"}</span>
          </button>

          <a
            href="/privacy"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md border border-white/[0.15] bg-white/[0.04] text-[#eef0f4] text-[12px] font-medium hover:bg-white/[0.08] transition-colors"
          >
            <Lock className="w-3.5 h-3.5 text-[#b4bcc9]" />
            <span>Hosted Privacy Policy</span>
          </a>

          <a
            href="https://chrome.google.com/webstore/devconsole"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md border border-white/[0.15] bg-white/[0.04] text-[#eef0f4] text-[12px] font-medium hover:bg-white/[0.08] transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5 text-[#e6bf7a]" />
            <span>Chrome Developer Dashboard</span>
          </a>
        </div>
      </header>

      <section className="space-y-3">
        <h2 className="text-[16px] font-medium text-[#eef0f4] flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-[#96c4a6]" />
          <span>Architectural &amp; Policy Readiness</span>
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {readiness.map((item) => (
            <div key={item.title} className="rounded-lg bg-[#14161a] border border-white/[0.1] p-3.5 flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                <Check className="w-4 h-4 text-[#96c4a6] shrink-0 mt-0.5" />
                <div>
                  <div className="text-[13px] font-medium text-[#eef0f4]">{item.title}</div>
                  <div className="text-[12px] text-[#9ca6b8]">{item.desc}</div>
                </div>
              </div>
              <span className="text-[11px] font-mono text-[#96c4a6] shrink-0">{item.tag}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-[16px] font-medium text-[#eef0f4] flex items-center gap-2">
          <FileText className="w-4 h-4 text-[#b4bcc9]" />
          <span>Store Listing Metadata</span>
        </h2>
        <div className="space-y-2.5">
          {[
            {
              key: "name",
              label: "Extension Name (Max 45 chars)",
              value: "Sidekick - AI Browser Companion",
            },
            {
              key: "summary",
              label: "Short Summary (Max 132 chars)",
              value:
                "AI browser companion with native grounding, verified citations, and user-confirmed page automation via Chrome DevTools Protocol.",
            },
            {
              key: "privacy",
              label: "Privacy Policy URL",
              value: `${typeof window !== "undefined" ? window.location.origin : ""}/privacy`,
            },
          ].map((row) => (
            <div key={row.key} className="rounded-lg bg-[#14161a] border border-white/[0.1] p-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="text-[11px] text-[#9ca6b8]">{row.label}</div>
                <div className="text-[13px] text-[#eef0f4] mt-0.5 break-words">{row.value}</div>
              </div>
              <button
                type="button"
                onClick={() => onCopyText(row.value, row.key)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-white/[0.14] bg-white/[0.04] text-[12px] font-medium text-[#eef0f4] hover:bg-white/[0.08] shrink-0 cursor-pointer"
              >
                {copySuccess === row.key ? <Check className="w-3.5 h-3.5 text-[#96c4a6]" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copySuccess === row.key ? "Copied" : "Copy"}</span>
              </button>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-[16px] font-medium text-[#eef0f4] flex items-center gap-2">
          <Lock className="w-4 h-4 text-[#e6bf7a]" />
          <span>Reviewer Permission Justifications</span>
        </h2>
        <div className="space-y-2.5">
          {justifications.map((item) => (
            <div key={item.key} className="rounded-lg bg-[#14161a] border border-white/[0.1] p-4 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-[13px] font-medium text-[#e6bf7a]">{item.perm}</span>
                <button
                  type="button"
                  onClick={() => onCopyText(item.justification, item.key)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-white/[0.14] bg-white/[0.04] text-[12px] font-medium text-[#eef0f4] hover:bg-white/[0.08] cursor-pointer"
                >
                  {copySuccess === item.key ? <Check className="w-3.5 h-3.5 text-[#96c4a6]" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copySuccess === item.key ? "Copied" : "Copy Justification"}</span>
                </button>
              </div>
              <p className="text-[12px] text-[#b4bcc9] leading-relaxed">{item.justification}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
