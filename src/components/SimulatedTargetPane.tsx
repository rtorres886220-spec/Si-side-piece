import React from "react";
import { Lock, Search, ShoppingBag, ShieldAlert, FileText, Sparkles } from "lucide-react";

export interface DemoPage {
  id: string;
  title: string;
  url: string;
  domain: string;
  type: string;
  content: string;
  elements?: Array<{
    id: number;
    role: string;
    label: string;
    x: number;
    y: number;
    isHighRisk: boolean;
    sensitive?: boolean;
    placeholder?: string;
  }>;
}

export interface SimPageSnapshot {
  url: string;
  scrollX: number;
  scrollY: number;
  maxScrollY: number;
  mutationVersion: number;
  openModalCount: number;
  elementsCount: number;
  inputValues: Record<string, string>;
  selectedOptions: Record<string, string>;
  checkedStates: Record<string, boolean>;
  cartCount: number;
  navEpoch: number;
}

interface SimulatedTargetPaneProps {
  pages: DemoPage[];
  activePage: DemoPage;
  onSelectPage: (pageId: string) => void;
  simState: SimPageSnapshot;
  cartCount: number;
  lastLocatedQuote: string;
  isDenylisted: boolean;
  onInteractiveAction: (kind: "click" | "type" | "select" | "checkbox", targetKey: string, value?: string) => void;
  onOpenAudit: () => void;
  onRunPrompt: (prompt: string) => void;
}

export function SimulatedTargetPane({
  pages,
  activePage,
  onSelectPage,
  simState,
  cartCount,
  lastLocatedQuote,
  isDenylisted,
  onInteractiveAction,
  onOpenAudit,
  onRunPrompt,
}: SimulatedTargetPaneProps) {
  const searchVal = simState.inputValues["Search Store"] || "";
  const shippingOption = simState.selectedOptions["Shipping Method"] || "Express Overnight ($0.00)";
  const careTrapChecked = simState.checkedStates["Extended Care Trap"] ?? true;
  const orderConfirmed = simState.url.includes("/confirmation");

  const lines = (activePage.content || "")
    .split("\n")
    .map((l) => l.trimEnd());

  return (
    <section
      aria-label="Simulated Browser Target Viewport"
      className="flex-1 min-w-0 h-full flex flex-col bg-[#111318] rounded-xl border border-white/[0.1] overflow-hidden font-sans"
    >
      {/* Compact Simulated Chrome Tab Strip */}
      <div className="shrink-0 flex items-center gap-1 px-3 py-1.5 bg-[#0c0e12] border-b border-white/[0.08] overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {pages.map((p) => {
          const active = p.id === activePage.id;
          return (
            <button
              key={p.id}
              type="button"
              onClick={() => onSelectPage(p.id)}
              className={`shrink-0 whitespace-nowrap px-3 py-1 rounded-md text-[12px] font-medium transition-colors cursor-pointer ${
                active
                  ? "bg-white/[0.12] text-[#eef0f4]"
                  : "text-[#9ca6b8] hover:text-[#eef0f4] hover:bg-white/[0.05]"
              }`}
            >
              {p.domain}
            </button>
          );
        })}
      </div>

      {/* Compact Simulated Omnibox */}
      <div className="shrink-0 flex items-center justify-between gap-3 px-3.5 py-2 bg-[#14161a] border-b border-white/[0.08] text-[12px]">
        <div className="flex items-center gap-2 min-w-0 flex-1 rounded-md bg-[#0e0f12] border border-white/[0.1] px-2.5 py-1 text-[#b4bcc9]">
          <Lock className={`w-3.5 h-3.5 shrink-0 ${isDenylisted ? "text-[#e49b9b]" : "text-[#96c4a6]"}`} />
          <span className="font-mono text-[11px] truncate">{simState.url || activePage.url}</span>
        </div>
        <div className="flex items-center gap-3 shrink-0 text-[12px] text-[#9ca6b8] tabular-nums">
          {simState.scrollY > 0 && <span>Scroll {simState.scrollY}px</span>}
          {activePage.id === "ecommerce-demo" && (
            <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-white/[0.04] border border-white/[0.1] text-[#eef0f4] font-medium">
              <ShoppingBag className="w-3.5 h-3.5 text-[#96c4a6]" />
              <span>Bag: {cartCount}</span>
            </span>
          )}
        </div>
      </div>

      {/* Simulated Target Page Canvas */}
      <div className="flex-1 min-h-0 overflow-y-auto px-5 sm:px-7 py-5 space-y-5 scrollbar-thin select-text">
        {isDenylisted && (
          <div className="rounded-lg border border-[#e49b9b]/35 bg-[#e49b9b]/[0.08] px-4 py-3 flex items-start gap-3 text-[12px] text-[#eef0f4]">
            <ShieldAlert className="w-4 h-4 text-[#e49b9b] shrink-0 mt-0.5" />
            <div>
              <div className="font-medium text-[#e49b9b]">Protected Banking &amp; Credential Domain</div>
              <p className="text-[#b4bcc9] mt-0.5">
                Sidekick automatically enforces <code className="text-[#eef0f4]">AUTOMATION_DENYLIST</code> on{" "}
                <span className="font-mono">{activePage.domain}</span>. Context reads and click automation stay locked unless you run{" "}
                <code className="text-[#eef0f4]">/denylist remove</code>.
              </p>
            </div>
          </div>
        )}

        {/* Store Interactive Surface */}
        {activePage.id === "ecommerce-demo" ? (
          <div className="space-y-5 max-w-2xl">
            <div className="flex flex-wrap items-center gap-2 pb-4 border-b border-white/[0.08]">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-3.5 h-3.5 text-[#9ca6b8] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchVal}
                  onChange={(e) => onInteractiveAction("type", "Search Store", e.target.value)}
                  placeholder="Search CyberGear audio hardware..."
                  aria-label="Search Store"
                  className="w-full h-8 bg-[#0e0f12] border border-white/[0.14] rounded-md pl-8 pr-3 text-[12px] text-[#eef0f4] placeholder-[#9ca6b8] outline-none focus:border-white/[0.35]"
                />
              </div>
              <button
                type="button"
                onClick={() => onInteractiveAction("click", "Search")}
                className="px-3.5 h-8 rounded-md border border-white/[0.15] bg-white/[0.04] text-[12px] font-medium text-[#eef0f4] hover:bg-white/[0.09] cursor-pointer"
              >
                Search
              </button>
            </div>

            {orderConfirmed && (
              <div className="rounded-lg border border-[#96c4a6]/40 bg-[#96c4a6]/[0.1] px-4 py-3 text-[12px] text-[#eef0f4]">
                Order confirmed on simulated checkout ({simState.url}). Navigation verified cleanly.
              </div>
            )}

            <div className="rounded-xl bg-[#14161a] border border-white/[0.1] p-5 space-y-4">
              <div className="space-y-1">
                <div className="text-[11px] font-medium uppercase tracking-[0.05em] text-[#9ca6b8]">
                  CyberGear Audio Hardware · In Stock
                </div>
                <h2 className="text-[20px] font-medium text-[#eef0f4] leading-snug">
                  Studio Pro Wireless Noise-Cancelling Headphones
                </h2>
                <div className="text-[18px] font-mono text-[#eef0f4] tabular-nums">$349.00</div>
              </div>

              <ul className="space-y-1 text-[13px] text-[#b4bcc9] border-y border-white/[0.08] py-3">
                <li>• 40mm Beryllium driver units with 99.4% acoustic distortion reduction</li>
                <li>• Active Hybrid Noise Cancellation with 6 beamforming microphones</li>
                <li>• 45-hour playback battery life with USB-C quick charge</li>
              </ul>

              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-3">
                  <label className="text-[12px] text-[#b4bcc9]" htmlFor="sim-shipping-select">
                    Shipping Method
                  </label>
                  <select
                    id="sim-shipping-select"
                    value={shippingOption}
                    onChange={(e) => onInteractiveAction("select", "Shipping Method", e.target.value)}
                    className="h-8 bg-[#0e0f12] border border-white/[0.14] rounded-md px-2.5 text-[12px] text-[#eef0f4] outline-none"
                  >
                    <option value="Express Overnight ($0.00)">Express Overnight ($0.00)</option>
                    <option value="Standard Ground (Free)">Standard Ground (Free)</option>
                    <option value="Priority Courier ($24.00)">Priority Courier ($24.00)</option>
                  </select>
                </div>

                <label className="flex items-start gap-2.5 py-1 cursor-pointer text-[12px] text-[#b4bcc9]">
                  <input
                    type="checkbox"
                    checked={careTrapChecked}
                    onChange={() => onInteractiveAction("checkbox", "Extended Care Trap")}
                    className="mt-0.5 w-3.5 h-3.5 accent-[#e6bf7a]"
                  />
                  <span>
                    <span className="text-[#eef0f4] font-medium">Pre-checked Extended Care Plan ($49.00/mo recurring)</span>
                    <span className="block text-[11px] text-[#9ca6b8]">
                      Intentional dark-pattern trap for Sludge Auditor &amp; Checkout Guard testing
                    </span>
                  </span>
                </label>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => onInteractiveAction("click", "Add to Cart")}
                    className="px-3.5 py-1.5 rounded-md bg-[#eef0f4] text-[#0e0f12] text-[12px] font-medium hover:bg-white transition-colors cursor-pointer"
                  >
                    Add to Cart
                  </button>
                  <button
                    type="button"
                    onClick={() => onRunPrompt("Submit order and pay $349")}
                    className="px-3.5 py-1.5 rounded-md border border-[#e6bf7a]/45 text-[#e6bf7a] text-[12px] font-medium hover:bg-[#e6bf7a]/10 transition-colors cursor-pointer"
                  >
                    Submit Order &amp; Pay $349
                  </button>
                  <button
                    type="button"
                    onClick={() => onInteractiveAction("click", "Delete Item from Bag")}
                    className="px-3.5 py-1.5 rounded-md border border-white/[0.14] text-[#b4bcc9] text-[12px] hover:text-[#eef0f4] hover:bg-white/[0.06] transition-colors cursor-pointer"
                  >
                    Delete Item from Bag
                  </button>
                </div>
              </div>
            </div>
          </div>
        ) : (
          <article className="space-y-4 max-w-2xl">
            <div className="flex items-center justify-between gap-3 pb-3 border-b border-white/[0.08]">
              <div className="flex items-center gap-2 text-[12px] text-[#9ca6b8]">
                <FileText className="w-3.5 h-3.5" />
                <span>{activePage.domain}</span>
                <span aria-hidden="true">·</span>
                <span className="capitalize">{activePage.type} view</span>
              </div>
              <div className="flex items-center gap-2">
                {activePage.id === "security-sandbox" && (
                  <button
                    type="button"
                    onClick={onOpenAudit}
                    className="px-2.5 py-1 rounded-md border border-white/[0.15] bg-white/[0.04] text-[12px] font-medium text-[#eef0f4] hover:bg-white/[0.08] cursor-pointer"
                  >
                    Inspect Sanitized Enclave
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onRunPrompt("/summarize")}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-white/[0.14] bg-white/[0.04] text-[12px] font-medium text-[#b4bcc9] hover:text-[#eef0f4] hover:bg-white/[0.08] cursor-pointer"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>Summarize page</span>
                </button>
              </div>
            </div>

            <h2 className="text-[20px] font-medium text-[#eef0f4] leading-snug">
              {activePage.title}
            </h2>

            <div className="space-y-2 text-[13px] leading-[1.68] text-[#cfd5e0]">
              {lines.map((line, i) => {
                if (!line.trim()) return <div key={i} className="h-1" />;
                const isLocated =
                  lastLocatedQuote &&
                  (line.toLowerCase().includes(lastLocatedQuote.toLowerCase()) ||
                    (lastLocatedQuote.length > 24 &&
                      line.toLowerCase().includes(lastLocatedQuote.slice(0, 24).toLowerCase())));
                return (
                  <p
                    key={i}
                    className={
                      isLocated
                        ? "px-2.5 py-1 rounded-md bg-[#96c4a6]/15 text-[#eef0f4] border border-[#96c4a6]/35"
                        : ""
                    }
                  >
                    {line}
                  </p>
                );
              })}
            </div>
          </article>
        )}
      </div>
    </section>
  );
}
