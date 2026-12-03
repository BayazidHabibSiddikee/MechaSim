import React, { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Clock,
  Play,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import { LEARN_BOOK_CHAPTERS, LearnChapter } from '../data/learnBookChapters';

interface LearnBookModalProps {
  open: boolean;
  onClose: () => void;
  onLoadPreset: (presetId: string) => void;
}

export const LearnBookModal: React.FC<LearnBookModalProps> = ({
  open,
  onClose,
  onLoadPreset,
}) => {
  const [activeIndex, setActiveIndex] = useState(0);
  const [searchQuery, setSearchQuery] = useState('');

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const filteredChapters = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return LEARN_BOOK_CHAPTERS;
    return LEARN_BOOK_CHAPTERS.filter(
      (ch) =>
        ch.title.toLowerCase().includes(q) ||
        ch.subtitle.toLowerCase().includes(q) ||
        ch.summary.toLowerCase().includes(q) ||
        ch.sections.some(
          (sec) =>
            sec.heading.toLowerCase().includes(q) ||
            sec.paragraphs.some((p) => p.toLowerCase().includes(q)) ||
            sec.steps?.some((s) => s.toLowerCase().includes(q)) ||
            sec.table?.rows.some(
              (r) => r.term.toLowerCase().includes(q) || r.detail.toLowerCase().includes(q)
            )
        )
    );
  }, [searchQuery]);

  const currentChapter: LearnChapter =
    LEARN_BOOK_CHAPTERS[activeIndex] ?? LEARN_BOOK_CHAPTERS[0];

  if (!open) return null;

  const hasPrev = activeIndex > 0;
  const hasNext = activeIndex < LEARN_BOOK_CHAPTERS.length - 1;

  return (
    <div role="button" tabIndex={0}
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="MechaSim Handbook"
        className="w-full max-w-5xl h-[88vh] flex flex-col bg-[var(--fs-surface)] border border-[var(--fs-border-strong)] rounded-lg shadow-2xl overflow-hidden text-[var(--fs-text-1)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Book Header */}
        <header className="shrink-0 flex items-center justify-between px-5 py-3.5 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)]">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-8 h-8 rounded-md bg-[var(--fs-accent-soft)] border border-[var(--fs-accent-border)] flex items-center justify-center shrink-0">
              <BookOpen className="w-4 h-4 text-[var(--fs-accent-text)]" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-[var(--fs-text-1)] truncate">
                MechaSim Handbook — From Simulation To Creation
              </h2>
              <p className="text-[11px] text-[var(--fs-text-3)] truncate">
                A structured manual covering every solver, instrument, controller, and workflow inside the platform
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <a
              href="/docs/MechaSim_Complete_Manual.pdf"
              target="_blank"
              rel="noopener noreferrer"
              className="px-2.5 py-1 rounded text-[11px] font-medium bg-[var(--fs-accent)] text-white hover:opacity-90 transition-opacity"
            >
              153-Page Manual (PDF)
            </a>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close handbook"
              className="text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] p-1.5 rounded cursor-pointer shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Book Body: Left TOC + Right Reading Page */}
        <div className="flex-1 min-h-0 flex flex-col md:flex-row">
          {/* Left Chapter Index Sidebar */}
          <aside className="w-full md:w-72 shrink-0 bg-[var(--fs-surface-alt)] border-b md:border-b-0 md:border-r border-[var(--fs-border)] flex flex-col min-h-0 max-h-48 md:max-h-none">
            <div className="p-3 border-b border-[var(--fs-border)]">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-[var(--fs-text-4)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input aria-label="Input"
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search handbook topics..."
                  className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded pl-8 pr-2.5 py-1.5 text-xs text-[var(--fs-text-1)] placeholder:text-[var(--fs-text-4)] focus:outline-none focus:border-[var(--fs-accent)]"
                />
              </div>
            </div>

            <nav
              aria-label="Handbook Table of Contents"
              className="flex-1 overflow-y-auto p-2 space-y-1"
            >
              {filteredChapters.length === 0 ? (
                <p className="text-xs text-[var(--fs-text-4)] px-2.5 py-4">
                  No chapters matched "{searchQuery}".
                </p>
              ) : (
                filteredChapters.map((ch) => {
                  const idx = LEARN_BOOK_CHAPTERS.findIndex((c) => c.id === ch.id);
                  const isActive = idx === activeIndex;
                  return (
                    <button
                      key={ch.id}
                      type="button"
                      onClick={() => setActiveIndex(idx)}
                      className={`w-full text-left px-3 py-2 rounded-md border transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent-border)] text-[var(--fs-text-1)]'
                          : 'bg-transparent border-transparent hover:bg-[var(--fs-elevated)] text-[var(--fs-text-2)]'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-wide text-[var(--fs-text-4)] mb-0.5">
                        <span>Chapter {String(ch.chapterNumber).padStart(2, '0')}</span>
                        <span>{ch.readingTime}</span>
                      </div>
                      <div
                        className={`text-xs font-semibold leading-snug ${
                          isActive ? 'text-[var(--fs-accent-text)]' : 'text-[var(--fs-text-1)]'
                        }`}
                      >
                        {ch.title}
                      </div>
                    </button>
                  );
                })
              )}
            </nav>
          </aside>

          {/* Right Chapter Reading Surface */}
          <main className="flex-1 min-w-0 overflow-y-auto bg-[var(--fs-surface)] px-6 sm:px-10 py-7">
            <article className="max-w-3xl mx-auto space-y-7">
              {/* Chapter Title Block */}
              <div className="pb-5 border-b border-[var(--fs-border)] space-y-2.5">
                <div className="flex items-center gap-3 text-[11px] font-mono uppercase tracking-wider text-[var(--fs-accent-text)]">
                  <span>
                    Chapter {String(currentChapter.chapterNumber).padStart(2, '0')} of{' '}
                    {String(LEARN_BOOK_CHAPTERS.length).padStart(2, '0')}
                  </span>
                  <span className="text-[var(--fs-text-4)]">·</span>
                  <span className="inline-flex items-center gap-1 text-[var(--fs-text-3)]">
                    <Clock className="w-3 h-3" />
                    {currentChapter.readingTime} read
                  </span>
                </div>
                <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--fs-text-1)]">
                  {currentChapter.title}
                </h1>
                <p className="text-sm text-[var(--fs-text-3)]">{currentChapter.subtitle}</p>
                <p className="text-[13px] leading-relaxed text-[var(--fs-text-2)] bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] rounded-md p-3.5 mt-3">
                  {currentChapter.summary}
                </p>
              </div>

              {/* Chapter Sections */}
              <div className="space-y-7">
                {currentChapter.sections.map((section) => (
                  <section key={section.heading} className="space-y-3">
                    <h3 className="text-base font-semibold text-[var(--fs-text-1)]">
                      {section.heading}
                    </h3>

                    {section.paragraphs.map((p, idx) => (
                      <p
                        key={idx}
                        className="text-[13.5px] leading-relaxed text-[var(--fs-text-2)]"
                      >
                        {p}
                      </p>
                    ))}

                    {section.steps && section.steps.length > 0 && (
                      <ol className="space-y-2 pl-1">
                        {section.steps.map((step, sIdx) => (
                          <li
                            key={sIdx}
                            className="flex items-start gap-2.5 text-[13px] leading-relaxed text-[var(--fs-text-2)]"
                          >
                            <span className="w-5 h-5 rounded bg-[var(--fs-elevated)] border border-[var(--fs-border-strong)] font-mono text-[11px] font-semibold text-[var(--fs-accent-text)] flex items-center justify-center shrink-0 mt-0.5">
                              {sIdx + 1}
                            </span>
                            <span>{step}</span>
                          </li>
                        ))}
                      </ol>
                    )}

                    {section.table && (
                      <div className="border border-[var(--fs-border)] rounded-md overflow-hidden">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead className="bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] text-[var(--fs-text-3)]">
                            <tr>
                              <th className="py-2 px-3.5 font-semibold w-48">
                                {section.table.columns[0]}
                              </th>
                              <th className="py-2 px-3.5 font-semibold">
                                {section.table.columns[1]}
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-[var(--fs-border)]">
                            {section.table.rows.map((row) => (
                              <tr key={row.term} className="align-top">
                                <td className="py-2.5 px-3.5 font-semibold text-[var(--fs-text-1)]">
                                  {row.term}
                                </td>
                                <td className="py-2.5 px-3.5 text-[var(--fs-text-2)] leading-relaxed">
                                  {row.detail}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {section.tip && (
                      <div className="flex items-start gap-2.5 p-3 rounded-md bg-[var(--fs-accent-soft)] border border-[var(--fs-accent-border)] text-xs text-[var(--fs-text-1)] leading-relaxed">
                        <Sparkles className="w-4 h-4 text-[var(--fs-accent-text)] shrink-0 mt-0.5" />
                        <div>
                          <span className="font-semibold text-[var(--fs-accent-text)]">
                            Engineering Tip:{' '}
                          </span>
                          {section.tip}
                        </div>
                      </div>
                    )}
                  </section>
                ))}
              </div>

              {/* Interactive Example Launchers */}
              {currentChapter.examples && currentChapter.examples.length > 0 && (
                <div className="pt-4 border-t border-[var(--fs-border)] space-y-2.5">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--fs-text-3)]">
                    Interactive Workbench Labs
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {currentChapter.examples.map((ex) => (
                      <div
                        key={ex.presetId}
                        className="p-3.5 rounded-md bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] flex flex-col justify-between gap-3"
                      >
                        <div className="space-y-1">
                          <div className="text-xs font-semibold text-[var(--fs-text-1)]">
                            {ex.label}
                          </div>
                          <p className="text-[11.5px] text-[var(--fs-text-3)] leading-snug">
                            {ex.description}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            onLoadPreset(ex.presetId);
                            onClose();
                          }}
                          className="self-start inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[var(--fs-accent)] hover:opacity-90 text-white text-xs font-medium cursor-pointer transition-opacity"
                        >
                          <Play className="w-3 h-3" />
                          Load Live Example
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </article>
          </main>
        </div>

        {/* Bottom Book Pagination Footer */}
        <footer className="shrink-0 flex items-center justify-between px-5 py-3 bg-[var(--fs-surface-alt)] border-t border-[var(--fs-border)] text-xs">
          <button
            type="button"
            disabled={!hasPrev}
            onClick={() => hasPrev && setActiveIndex((i) => i - 1)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] disabled:opacity-40 disabled:cursor-not-allowed text-[var(--fs-text-1)] font-medium cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            Previous Chapter
          </button>

          <span className="font-mono text-[11px] text-[var(--fs-text-3)] hidden sm:inline">
            {currentChapter.chapterNumber} / {LEARN_BOOK_CHAPTERS.length} · {currentChapter.title}
          </span>

          <button
            type="button"
            disabled={!hasNext}
            onClick={() => hasNext && setActiveIndex((i) => i + 1)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] disabled:opacity-40 disabled:cursor-not-allowed text-[var(--fs-text-1)] font-medium cursor-pointer"
          >
            Next Chapter
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </footer>
      </div>
    </div>
  );
};
