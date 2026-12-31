import React, { useMemo, useRef, useState } from "react";
import { ArrowLeft, BookOpen, Check, Copy, ExternalLink, Search, X } from "lucide-react";
import { ALL_MANUAL_ENTRIES_COUNT, MANUAL_CHAPTERS, MANUAL_META } from "../manualContent";

interface ManualViewProps {
  onBack: () => void;
}

export function ManualView({ onBack }: ManualViewProps) {
  const [query, setQuery] = useState("");
  const [activeChapterId, setActiveChapterId] = useState(MANUAL_CHAPTERS[0].id);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  const filteredChapters = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return MANUAL_CHAPTERS;
    return MANUAL_CHAPTERS.map((ch) => {
      const chMatches =
        ch.title.toLowerCase().includes(q) ||
        ch.subtitle.toLowerCase().includes(q) ||
        ch.intro.toLowerCase().includes(q);
      if (chMatches) return ch;
      const entries = ch.entries.filter((e) => {
        const hay = [
          e.title,
          e.badge || "",
          e.what,
          e.why,
          e.how.join(" "),
          e.example || "",
          e.tip || "",
        ]
          .join(" ")
          .toLowerCase();
        return hay.includes(q);
      });
      return { ...ch, entries };
    }).filter((ch) => ch.entries.length > 0);
  }, [query]);

  const totalMatches = useMemo(
    () => filteredChapters.reduce((sum, ch) => sum + ch.entries.length, 0),
    [filteredChapters]
  );

  const jumpToChapter = (id: string) => {
    setActiveChapterId(id);
    if (query.trim()) {
      setQuery("");
      requestAnimationFrame(() => {
        document.getElementById(`manual-ch-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
      return;
    }
    document.getElementById(`manual-ch-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(id);
    window.setTimeout(() => {
      setCopiedId((prev) => (prev === id ? null : prev));
    }, 1600);
  };

  return (
    <div className="relative z-20 flex-1 flex flex-col h-full w-full bg-[#0e0f12] text-[#e2e5ea] overflow-hidden select-text">
      {/* Top Bar */}
      <header className="shrink-0 flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-white/[0.08] bg-[#14161a]/95">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 border border-white/[0.1] rounded text-[12px] text-[#e2e5ea] hover:bg-white/[0.06] transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back</span>
          </button>
          <div className="flex items-center gap-2 min-w-0">
            <BookOpen className="w-4 h-4 text-[#98a0ac] shrink-0" />
            <h1 className="text-[14px] font-normal text-[#e2e5ea] truncate">
              {MANUAL_META.title}
            </h1>
            <span className="text-[11px] font-mono text-[#767f8e] shrink-0">
              {MANUAL_META.version}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          <div className="relative flex items-center">
            <Search className="w-3.5 h-3.5 text-[#767f8e] absolute left-2.5 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search any tool or task…"
              aria-label="Search manual"
              className="w-56 sm:w-64 bg-[#0e0f12] border border-white/[0.1] rounded pl-8 pr-7 py-1.5 text-[12px] text-[#e2e5ea] placeholder-[#767f8e] outline-none focus:border-white/[0.25]"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="Clear search"
                className="absolute right-2 text-[#767f8e] hover:text-[#e2e5ea] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <a
            href="/manual.html"
            target="_blank"
            rel="noopener noreferrer"
            className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 border border-white/[0.1] rounded text-[11px] text-[#98a0ac] hover:text-[#e2e5ea] hover:bg-white/[0.05] transition-colors shrink-0"
            title="Open standalone offline manual page"
          >
            <span>Offline page</span>
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      </header>

      {/* Mobile horizontal chapter bar */}
      <nav
        aria-label="Manual chapters"
        className="md:hidden shrink-0 flex gap-1.5 px-4 py-2 border-b border-white/[0.06] bg-[#111317] overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {MANUAL_CHAPTERS.map((ch) => (
          <button
            key={ch.id}
            type="button"
            onClick={() => jumpToChapter(ch.id)}
            className={`shrink-0 whitespace-nowrap bg-transparent border-0 border-b px-2 py-1 text-[11px] transition-colors cursor-pointer ${
              activeChapterId === ch.id
                ? "text-[#e2e5ea] border-[#e2e5ea]"
                : "text-[#767f8e] border-transparent hover:text-[#e2e5ea]"
            }`}
          >
            {ch.number} · {ch.title.split(" (")[0]}
          </button>
        ))}
      </nav>

      {/* Main two-column layout */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Desktop Chapter Sidebar */}
        <aside className="hidden md:flex flex-col w-64 shrink-0 border-r border-white/[0.06] bg-[#111317] px-3 py-4 overflow-y-auto">
          <div className="px-2 pb-2 text-[11px] uppercase tracking-[0.06em] text-[#767f8e]">
            Chapters ({MANUAL_CHAPTERS.length})
          </div>
          <nav className="space-y-0.5" aria-label="Manual chapters">
            {MANUAL_CHAPTERS.map((ch) => (
              <button
                key={ch.id}
                type="button"
                onClick={() => jumpToChapter(ch.id)}
                className={`w-full text-left px-2.5 py-2 rounded text-[12px] leading-snug transition-colors cursor-pointer flex items-start gap-2 ${
                  activeChapterId === ch.id
                    ? "bg-white/[0.07] text-[#e2e5ea]"
                    : "text-[#767f8e] hover:text-[#e2e5ea] hover:bg-white/[0.03]"
                }`}
              >
                <span className="font-mono text-[11px] text-[#767f8e] mt-0.5 shrink-0">{ch.number}</span>
                <span>{ch.title}</span>
              </button>
            ))}
          </nav>
          <div className="mt-auto pt-6 px-2 text-[11px] text-[#767f8e] leading-relaxed">
            {ALL_MANUAL_ENTRIES_COUNT} plain-English guides covering every button, drawer, Lab tool, and command.
          </div>
        </aside>

        {/* Scrollable Handbook Body */}
        <div
          ref={scrollContainerRef}
          className="flex-1 min-w-0 overflow-y-auto px-5 sm:px-10 py-8"
        >
          <div className="max-w-3xl mx-auto space-y-12 pb-16">
            {/* Hero Intro */}
            <div className="border-b border-white/[0.08] pb-6">
              <div className="text-[11px] uppercase tracking-[0.06em] text-[#767f8e] mb-2">
                Plain-English Handbook · {MANUAL_META.version}
              </div>
              <h2 className="text-[22px] font-light tracking-tight text-[#e2e5ea] mb-2">
                {MANUAL_META.title}
              </h2>
              <p className="text-[14px] text-[#98a0ac] leading-relaxed max-w-2xl">
                {MANUAL_META.subtitle}
              </p>
              {query.trim() && (
                <div className="mt-3 text-[12px] text-[#98a0ac]">
                  Showing <span className="text-[#e2e5ea] font-normal">{totalMatches}</span>{" "}
                  matching {totalMatches === 1 ? "guide" : "guides"} for &ldquo;{query.trim()}&rdquo;.
                </div>
              )}
            </div>

            {filteredChapters.length === 0 ? (
              <div className="border border-white/[0.08] rounded-md p-8 text-center space-y-3 bg-white/[0.015]">
                <p className="text-[14px] text-[#e2e5ea]">No guides matched &ldquo;{query.trim()}&rdquo;.</p>
                <p className="text-[12px] text-[#767f8e]">
                  Try a simple word like &ldquo;summary&rdquo;, &ldquo;password&rdquo;, &ldquo;undo&rdquo;, &ldquo;price&rdquo;, or &ldquo;macro&rdquo;.
                </p>
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  className="px-3 py-1.5 border border-white/[0.12] rounded text-[12px] text-[#e2e5ea] hover:bg-white/[0.06] cursor-pointer"
                >
                  Clear search
                </button>
              </div>
            ) : (
              filteredChapters.map((chapter) => (
                <section
                  key={chapter.id}
                  id={`manual-ch-${chapter.id}`}
                  className="scroll-mt-6 space-y-5"
                >
                  <div className="border-b border-white/[0.08] pb-3">
                    <div className="font-mono text-[11px] text-[#767f8e] mb-1">
                      CHAPTER {chapter.number}
                    </div>
                    <h3 className="text-[18px] font-light text-[#e2e5ea]">
                      {chapter.title}
                    </h3>
                    <p className="text-[13px] text-[#98a0ac] mt-1 leading-relaxed">
                      {chapter.intro}
                    </p>
                  </div>

                  <div className="space-y-4">
                    {chapter.entries.map((entry) => (
                      <article
                        key={entry.id}
                        className="border border-white/[0.08] rounded-md p-5 bg-[#14161a]/60 space-y-3.5"
                      >
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <h4 className="text-[15px] font-normal text-[#e2e5ea]">
                            {entry.title}
                          </h4>
                          {entry.badge && (
                            <span className="text-[11px] text-[#767f8e] font-sans">
                              {entry.badge}
                            </span>
                          )}
                        </div>

                        <div className="grid sm:grid-cols-2 gap-3.5 text-[13px] leading-relaxed">
                          <div>
                            <div className="text-[11px] uppercase tracking-[0.05em] text-[#767f8e] mb-1">
                              What it is
                            </div>
                            <p className="text-[#e2e5ea]/90">{entry.what}</p>
                          </div>
                          <div>
                            <div className="text-[11px] uppercase tracking-[0.05em] text-[#767f8e] mb-1">
                              Why it helps
                            </div>
                            <p className="text-[#98a0ac]">{entry.why}</p>
                          </div>
                        </div>

                        <div>
                          <div className="text-[11px] uppercase tracking-[0.05em] text-[#767f8e] mb-1.5">
                            How to use it
                          </div>
                          <ol className="space-y-1 text-[13px] text-[#e2e5ea]/90 list-decimal list-inside leading-relaxed">
                            {entry.how.map((step, i) => (
                              <li key={i}>{step}</li>
                            ))}
                          </ol>
                        </div>

                        {entry.example && (
                          <div className="flex items-center justify-between gap-3 border-t border-white/[0.06] pt-3">
                            <div className="min-w-0">
                              <span className="text-[11px] uppercase tracking-[0.05em] text-[#767f8e] mr-2">
                                Try this
                              </span>
                              <code className="font-mono text-[12px] text-[#e2e5ea] break-all">
                                {entry.example}
                              </code>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleCopy(entry.id, entry.example!)}
                              className="inline-flex items-center gap-1 px-2 py-1 border border-white/[0.1] rounded text-[11px] text-[#98a0ac] hover:text-[#e2e5ea] hover:bg-white/[0.05] shrink-0 cursor-pointer"
                            >
                              {copiedId === entry.id ? (
                                <>
                                  <Check className="w-3 h-3 text-[#96c4a6]" />
                                  <span>Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3 h-3" />
                                  <span>Copy</span>
                                </>
                              )}
                            </button>
                          </div>
                        )}

                        {entry.tip && (
                          <div className="border-t border-white/[0.06] pt-2.5 text-[12px] text-[#98a0ac] leading-relaxed">
                            <span className="text-[#e2e5ea] font-normal">Good to know: </span>
                            {entry.tip}
                          </div>
                        )}
                      </article>
                    ))}
                  </div>
                </section>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
