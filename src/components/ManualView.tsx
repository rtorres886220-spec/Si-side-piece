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
    <div className="relative z-20 flex-1 flex flex-col h-full w-full bg-transparent text-[#eef0f4] overflow-hidden select-text font-sans">
      {/* Compact Sub-Bar */}
      <div className="shrink-0 flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-2.5 border-b border-white/[0.1] bg-[#111317]/90">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-white/[0.12] bg-white/[0.04] text-[12px] font-medium text-[#eef0f4] hover:bg-white/[0.08] transition-colors cursor-pointer shrink-0 whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Workbench</span>
          </button>
          <div className="flex items-center gap-2 min-w-0">
            <BookOpen className="w-4 h-4 text-[#b4bcc9] shrink-0" />
            <h1 className="text-[15px] font-medium text-[#eef0f4] truncate">
              {MANUAL_META.title}
            </h1>
            <span className="text-[11px] font-mono text-[#9ca6b8] shrink-0">
              {MANUAL_META.version}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex items-center">
            <Search className="w-3.5 h-3.5 text-[#9ca6b8] absolute left-2.5 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search any tool or task…"
              aria-label="Search manual"
              className="w-52 sm:w-64 h-8 bg-[#14161a] border border-white/[0.14] rounded-md pl-8 pr-8 text-[12px] text-[#eef0f4] placeholder-[#9ca6b8] outline-none focus:border-white/[0.34]"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label="Clear search"
                className="absolute right-1.5 w-6 h-6 rounded flex items-center justify-center text-[#9ca6b8] hover:text-[#eef0f4] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <a
            href="/manual.html"
            target="_blank"
            rel="noopener noreferrer"
            className="hidden sm:inline-flex items-center gap-1.5 px-2.5 h-8 border border-white/[0.12] rounded-md text-[12px] font-medium text-[#b4bcc9] hover:text-[#eef0f4] hover:bg-white/[0.06] transition-colors shrink-0 whitespace-nowrap"
            title="Open standalone offline manual page"
          >
            <span>Offline copy</span>
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      </div>

      {/* Mobile horizontal chapter bar */}
      <nav
        aria-label="Manual chapters"
        className="md:hidden shrink-0 flex gap-1.5 px-3 py-2 border-b border-white/[0.08] overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      >
        {MANUAL_CHAPTERS.map((ch) => (
          <button
            key={ch.id}
            type="button"
            onClick={() => jumpToChapter(ch.id)}
            className={`shrink-0 whitespace-nowrap px-2.5 py-1.5 rounded-md text-[12px] font-medium transition-colors cursor-pointer ${
              activeChapterId === ch.id
                ? "bg-white/[0.12] text-[#eef0f4]"
                : "text-[#9ca6b8] hover:text-[#eef0f4]"
            }`}
          >
            {ch.number} · {ch.title.split(" (")[0]}
          </button>
        ))}
      </nav>

      {/* Main two-column layout */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        {/* Desktop Chapter Sidebar */}
        <aside className="hidden md:flex flex-col w-64 shrink-0 border-r border-white/[0.08] bg-[#111317]/60 px-3 py-4 overflow-y-auto scrollbar-thin">
          <div className="px-2.5 pb-2 text-[11px] font-medium uppercase tracking-[0.06em] text-[#9ca6b8]">
            Chapters ({MANUAL_CHAPTERS.length})
          </div>
          <nav className="space-y-0.5" aria-label="Manual chapters">
            {MANUAL_CHAPTERS.map((ch) => (
              <button
                key={ch.id}
                type="button"
                onClick={() => jumpToChapter(ch.id)}
                className={`w-full text-left px-2.5 py-1.5 rounded-md text-[12px] leading-snug transition-colors cursor-pointer flex items-center gap-2 ${
                  activeChapterId === ch.id
                    ? "bg-white/[0.1] text-[#eef0f4] font-medium"
                    : "text-[#9ca6b8] hover:text-[#eef0f4] hover:bg-white/[0.04]"
                }`}
              >
                <span className="font-mono text-[11px] text-[#9ca6b8] shrink-0 tabular-nums">{ch.number}</span>
                <span className="truncate">{ch.title}</span>
              </button>
            ))}
          </nav>
          <div className="mt-auto pt-4 px-2.5 text-[11px] text-[#9ca6b8] leading-relaxed">
            {ALL_MANUAL_ENTRIES_COUNT} plain-English guides covering every tool, drawer, Lab workflow, and command.
          </div>
        </aside>

        {/* Scrollable Handbook Body */}
        <div
          ref={scrollContainerRef}
          className="flex-1 min-w-0 overflow-y-auto px-5 sm:px-8 py-6 scrollbar-thin"
        >
          <div className="max-w-3xl mx-auto space-y-10 pb-14">
            {/* Hero Intro */}
            <div className="border-b border-white/[0.1] pb-5">
              <div className="text-[11px] font-medium uppercase tracking-[0.06em] text-[#9ca6b8] mb-1.5">
                Plain-English Handbook · {MANUAL_META.version}
              </div>
              <h2 className="text-[22px] font-medium tracking-tight text-[#eef0f4] mb-1.5">
                {MANUAL_META.title}
              </h2>
              <p className="text-[14px] text-[#b4bcc9] leading-relaxed max-w-2xl">
                {MANUAL_META.subtitle}
              </p>
              {query.trim() && (
                <div className="mt-2.5 text-[12px] text-[#b4bcc9]">
                  Showing <span className="text-[#eef0f4] font-medium tabular-nums">{totalMatches}</span>{" "}
                  matching {totalMatches === 1 ? "guide" : "guides"} for &ldquo;{query.trim()}&rdquo;.
                </div>
              )}
            </div>

            {filteredChapters.length === 0 ? (
              <div className="rounded-xl border border-white/[0.1] p-8 text-center space-y-3 bg-[#14161a]/90">
                <p className="text-[14px] text-[#eef0f4]">No guides matched &ldquo;{query.trim()}&rdquo;.</p>
                <p className="text-[12px] text-[#9ca6b8]">
                  Try a simple word like &ldquo;summary&rdquo;, &ldquo;password&rdquo;, &ldquo;undo&rdquo;, &ldquo;price&rdquo;, or &ldquo;macro&rdquo;.
                </p>
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  className="px-3.5 py-1.5 border border-white/[0.15] rounded-md text-[12px] font-medium text-[#eef0f4] hover:bg-white/[0.08] cursor-pointer"
                >
                  Clear search
                </button>
              </div>
            ) : (
              filteredChapters.map((chapter) => (
                <section
                  key={chapter.id}
                  id={`manual-ch-${chapter.id}`}
                  className="scroll-mt-4 space-y-4"
                >
                  <div className="border-b border-white/[0.1] pb-3">
                    <div className="font-mono text-[11px] text-[#9ca6b8] mb-0.5">
                      CHAPTER {chapter.number}
                    </div>
                    <h3 className="text-[18px] font-medium text-[#eef0f4]">
                      {chapter.title}
                    </h3>
                    <p className="text-[13px] text-[#b4bcc9] mt-1 leading-relaxed">
                      {chapter.intro}
                    </p>
                  </div>

                  {/* Compact Entry Cards */}
                  <div className="space-y-3">
                    {chapter.entries.map((entry) => (
                      <article
                        key={entry.id}
                        className="rounded-xl bg-[#14161a]/90 border border-white/[0.1] p-4 space-y-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h4 className="text-[15px] font-medium text-[#eef0f4]">
                            {entry.title}
                          </h4>
                          {entry.badge && (
                            <span className="px-2 py-0.5 rounded bg-white/[0.05] border border-white/[0.1] text-[11px] text-[#b4bcc9] font-sans">
                              {entry.badge}
                            </span>
                          )}
                        </div>

                        <div className="grid sm:grid-cols-2 gap-4 text-[13px] leading-relaxed">
                          <div>
                            <div className="text-[11px] uppercase tracking-[0.05em] font-medium text-[#9ca6b8] mb-0.5">
                              What it is
                            </div>
                            <p className="text-[#eef0f4]/95">{entry.what}</p>
                          </div>
                          <div>
                            <div className="text-[11px] uppercase tracking-[0.05em] font-medium text-[#9ca6b8] mb-0.5">
                              Why it helps
                            </div>
                            <p className="text-[#b4bcc9]">{entry.why}</p>
                          </div>
                        </div>

                        <div>
                          <div className="text-[11px] uppercase tracking-[0.05em] font-medium text-[#9ca6b8] mb-1">
                            How to use it
                          </div>
                          <ol className="space-y-1 text-[13px] text-[#eef0f4]/90 list-decimal list-inside leading-relaxed">
                            {entry.how.map((step, i) => (
                              <li key={i}>{step}</li>
                            ))}
                          </ol>
                        </div>

                        {entry.example && (
                          <div className="rounded-md bg-white/[0.03] border border-white/[0.08] px-3 py-2 flex flex-wrap items-center justify-between gap-3">
                            <div className="min-w-0">
                              <span className="text-[11px] uppercase tracking-[0.05em] font-medium text-[#9ca6b8] mr-2">
                                Try this
                              </span>
                              <code className="font-mono text-[12px] text-[#eef0f4] break-all">
                                {entry.example}
                              </code>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleCopy(entry.id, entry.example!)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 border border-white/[0.14] rounded-md text-[11px] font-medium text-[#b4bcc9] hover:text-[#eef0f4] hover:bg-white/[0.06] shrink-0 cursor-pointer"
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
                          <div className="pt-2 border-t border-white/[0.08] text-[12px] text-[#b4bcc9] leading-relaxed">
                            <span className="text-[#eef0f4] font-medium">Good to know: </span>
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
