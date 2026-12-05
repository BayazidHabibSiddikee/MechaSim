import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Check,
  Code2,
  Copy,
  Download,
  FileText,
  Keyboard,
  RotateCcw,
  Search,
  Sliders,
  Wrench,
  X,
} from 'lucide-react';
import {
  DEFAULT_KEYBINDINGS,
  KeybindingMap,
  SHORTCUT_CHEATSHEET_CATEGORIES,
  ShortcutCheatSheetCategory,
  buildCategorizedShortcutCheatSheet,
  filterCategorizedShortcutCheatSheet,
  matchesCategorizedShortcutSearch,
} from '../core/workspace/keyboardShortcuts';
import { triggerTextDownload } from '../utils/download';

export interface KeyboardShortcutsCheatSheetModalProps {
  open: boolean;
  onClose: () => void;
  keybindings: KeybindingMap;
  onResetKeybindings?: () => void;
  onOpenCustomizeModal?: () => void;
  onStatus?: (msg: string) => void;
  defaultShowObjectInspector?: boolean;
  initialSearchQuery?: string;
  initialCategory?: 'All' | ShortcutCheatSheetCategory;
}

const CATEGORY_META: Record<
  ShortcutCheatSheetCategory,
  {
    icon: React.ComponentType<{ className?: string }>;
    badgeClass: string;
    headerBorderClass: string;
    keycapAccentClass: string;
  }
> = {
  Simulation: {
    icon: Activity,
    badgeClass: 'bg-amber-500/15 text-amber-500 border-amber-500/40',
    headerBorderClass: 'border-l-4 border-l-amber-500',
    keycapAccentClass: 'border-amber-500/40',
  },
  Tools: {
    icon: Wrench,
    badgeClass: 'bg-sky-500/15 text-sky-500 border-sky-500/40',
    headerBorderClass: 'border-l-4 border-l-sky-500',
    keycapAccentClass: 'border-sky-500/40',
  },
  Files: {
    icon: FileText,
    badgeClass: 'bg-emerald-500/15 text-emerald-500 border-emerald-500/40',
    headerBorderClass: 'border-l-4 border-l-emerald-500',
    keycapAccentClass: 'border-emerald-500/40',
  },
};

export const KeyboardShortcutsCheatSheetModal: React.FC<
  KeyboardShortcutsCheatSheetModalProps
> = ({
  open,
  onClose,
  keybindings,
  onResetKeybindings,
  onOpenCustomizeModal,
  onStatus,
  defaultShowObjectInspector = true,
  initialSearchQuery = '',
  initialCategory = 'All',
}) => {
  const [selectedCategory, setSelectedCategory] = useState<'All' | ShortcutCheatSheetCategory>(
    initialCategory
  );
  const [searchQuery, setSearchQuery] = useState(initialSearchQuery);
  const [showObjectInspector, setShowObjectInspector] = useState<boolean>(
    defaultShowObjectInspector
  );
  const [inspectorViewMode, setInspectorViewMode] = useState<'json' | 'table'>('json');
  const [copiedJson, setCopiedJson] = useState(false);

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

  const cheatSheet = useMemo(
    () => buildCategorizedShortcutCheatSheet(keybindings),
    [keybindings]
  );

  const filteredSheet = useMemo(
    () =>
      filterCategorizedShortcutCheatSheet(cheatSheet, {
        searchQuery,
        category: selectedCategory,
      }),
    [cheatSheet, selectedCategory, searchQuery]
  );

  const filteredCategories = filteredSheet.categories;

  const categoryMatchCounts = useMemo(() => {
    const counts: Record<ShortcutCheatSheetCategory, number> = {
      Simulation: 0,
      Tools: 0,
      Files: 0,
    };
    for (const group of cheatSheet.categories) {
      counts[group.category] = group.items.filter((item) =>
        matchesCategorizedShortcutSearch(item, searchQuery)
      ).length;
    }
    return counts;
  }, [cheatSheet.categories, searchQuery]);

  const formattedKeybindingsJson = useMemo(
    () => JSON.stringify(cheatSheet.keybindingsObject, null, 2),
    [cheatSheet.keybindingsObject]
  );

  const scopedKeybindingsJson = useMemo(() => {
    if (selectedCategory === 'All' && !searchQuery.trim()) {
      return formattedKeybindingsJson;
    }
    const filteredRecord: Partial<KeybindingMap> = {};
    for (const group of filteredCategories) {
      for (const item of group.items) {
        filteredRecord[item.actionId] = item.rawBinding;
      }
    }
    return JSON.stringify(filteredRecord, null, 2);
  }, [selectedCategory, searchQuery, formattedKeybindingsJson, filteredCategories]);

  if (!open) return null;

  const handleCopyKeybindingsJson = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(formattedKeybindingsJson).catch(() => {});
    }
    setCopiedJson(true);
    onStatus?.('Copied settings.keybindings JSON object to clipboard');
    if (typeof window !== 'undefined') {
      window.setTimeout(() => setCopiedJson(false), 1800);
    }
  };

  const handleDownloadKeybindingsJson = () => {
    const payload = JSON.stringify(
      {
        schema: 'MechaSim-Keybindings-v1',
        exportedAt: new Date().toISOString(),
        'settings.keybindings': cheatSheet.keybindingsObject,
      },
      null,
      2
    );
    triggerTextDownload(payload, 'mechasim-keybindings.json', 'application/json;charset=utf-8');
    onStatus?.('Downloaded settings.keybindings object (mechasim-keybindings.json)');
  };

  return (
    <div
      data-testid="keyboard-cheatsheet-modal"
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Visual Keyboard Shortcuts Cheat Sheet"
        className="w-full max-w-[1280px] max-h-[92vh] bg-[var(--fs-surface)] border border-[var(--fs-border-strong)] rounded-xl shadow-2xl overflow-hidden flex flex-col text-[var(--fs-text-1)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Modal Header */}
        <div className="px-5 py-3.5 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[var(--fs-accent-soft)] border border-[var(--fs-accent-border)] flex items-center justify-center text-[var(--fs-accent-text)] shrink-0">
              <Keyboard className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-sm font-bold tracking-tight text-[var(--fs-text-1)]">
                  Keyboard Shortcuts Visual Cheat Sheet
                </h2>
                <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-[var(--fs-input)] border border-[var(--fs-border-strong)] text-[var(--fs-accent-text)]">
                  settings.keybindings ({cheatSheet.totalCount} bindings)
                </span>
                {cheatSheet.customCount > 0 && (
                  <span
                    data-testid="cheatsheet-custom-count-badge"
                    className="text-[11px] font-mono px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-amber-500"
                  >
                    {cheatSheet.customCount} Customized
                  </span>
                )}
              </div>
              <p className="text-[11px] text-[var(--fs-text-3)] truncate mt-0.5">
                Grouped by Simulation, Tools, and Files · Live inspection of the active{' '}
                <code className="font-mono text-[var(--fs-text-2)]">settings.keybindings</code>{' '}
                configuration object
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              data-testid="cheatsheet-toggle-inspector-btn"
              aria-pressed={showObjectInspector}
              onClick={() => setShowObjectInspector((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                showObjectInspector
                  ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent-border)] text-[var(--fs-accent-text)]'
                  : 'bg-[var(--fs-surface)] border-[var(--fs-border-strong)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)]'
              }`}
              title="Toggle settings.keybindings object inspector"
            >
              <Code2 className="w-3.5 h-3.5 shrink-0" />
              <span>settings.keybindings Object</span>
            </button>

            {onOpenCustomizeModal && (
              <button
                type="button"
                data-testid="cheatsheet-open-customize-btn"
                onClick={() => {
                  onClose();
                  onOpenCustomizeModal();
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] text-[var(--fs-text-1)] cursor-pointer transition-colors"
                title="Rebind or customize individual keyboard shortcuts"
              >
                <Sliders className="w-3.5 h-3.5 text-[var(--fs-accent-text)] shrink-0" />
                <span>Customize Keys</span>
              </button>
            )}

            {onResetKeybindings && (
              <button
                type="button"
                data-testid="cheatsheet-reset-defaults-btn"
                disabled={cheatSheet.customCount === 0}
                onClick={onResetKeybindings}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                  cheatSheet.customCount > 0
                    ? 'border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] text-[var(--fs-text-1)] cursor-pointer'
                    : 'border-[var(--fs-border)] bg-[var(--fs-surface-alt)] text-[var(--fs-text-4)] opacity-55 cursor-not-allowed'
                }`}
                title="Restore all settings.keybindings entries to factory defaults"
              >
                <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                <span>Reset Defaults</span>
              </button>
            )}

            <button
              type="button"
              data-testid="cheatsheet-close-btn"
              onClick={onClose}
              aria-label="Close Keyboard Shortcuts Cheat Sheet"
              className="p-1.5 rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Category Filter Tabs (All, Simulation, Tools, Files) & Search Bar */}
        <div className="px-5 py-2.5 bg-[var(--fs-surface-muted)] border-b border-[var(--fs-border)] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div
            role="tablist"
            aria-label="Shortcut Categories"
            className="flex flex-wrap items-center gap-1.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={selectedCategory === 'All'}
              data-testid="cheatsheet-filter-all"
              onClick={() => setSelectedCategory('All')}
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold border transition-colors cursor-pointer ${
                selectedCategory === 'All'
                  ? 'bg-[var(--fs-accent)] text-white border-[var(--fs-accent)]'
                  : 'bg-[var(--fs-surface)] text-[var(--fs-text-2)] border-[var(--fs-border)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)]'
              }`}
            >
              <span>All Categories</span>
              <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-black/15">
                {searchQuery.trim()
                  ? categoryMatchCounts.Simulation +
                    categoryMatchCounts.Tools +
                    categoryMatchCounts.Files
                  : cheatSheet.totalCount}
              </span>
            </button>

            {SHORTCUT_CHEATSHEET_CATEGORIES.map((category) => {
              const group = cheatSheet.categories.find((g) => g.category === category);
              const totalInGroup = group?.items.length ?? 0;
              const matchedInGroup = categoryMatchCounts[category];
              const count = searchQuery.trim() ? matchedInGroup : totalInGroup;
              const Icon = CATEGORY_META[category].icon;
              const isSelected = selectedCategory === category;
              return (
                <button
                  key={category}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  data-testid={`cheatsheet-filter-${category.toLowerCase()}`}
                  onClick={() => setSelectedCategory(category)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold border transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-[var(--fs-accent)] text-white border-[var(--fs-accent)]'
                      : 'bg-[var(--fs-surface)] text-[var(--fs-text-2)] border-[var(--fs-border)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{category}</span>
                  <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-black/15">
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 flex-1 min-w-[260px] max-w-md justify-end">
            <div className="relative flex-1 min-w-[220px]">
              <Search className="w-3.5 h-3.5 text-[var(--fs-text-4)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                data-testid="cheatsheet-search-input"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by action name or key combination (e.g. Rotate, Ctrl+Z, F5)..."
                aria-label="Filter shortcuts by action name or key combination"
                className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded-md pl-8 pr-7 py-1.5 text-xs text-[var(--fs-text-1)] placeholder:text-[var(--fs-text-4)] focus:outline-none focus:border-[var(--fs-accent)]"
              />
              {searchQuery.length > 0 && (
                <button
                  type="button"
                  data-testid="cheatsheet-search-clear-btn"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear shortcut search filter"
                  title="Clear search filter"
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded text-[var(--fs-text-4)] hover:text-[var(--fs-text-1)] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <span
              data-testid="cheatsheet-search-match-count"
              className="text-[11px] font-mono tabular-nums px-2 py-1 rounded bg-[var(--fs-surface)] border border-[var(--fs-border)] text-[var(--fs-text-2)] whitespace-nowrap shrink-0"
            >
              {filteredSheet.matchedCount} / {cheatSheet.totalCount}
            </span>
          </div>
        </div>

        {/* Main Body: Visual Categorized Cards + settings.keybindings Object Inspector */}
        <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
          {/* Left / Main Pane: Visual Cheat Sheet Grouped by Simulation, Tools, Files */}
          <div className="flex-1 min-w-0 p-5 overflow-y-auto space-y-6">
            {filteredCategories.length === 0 ? (
              <div
                data-testid="cheatsheet-empty-state"
                className="py-12 text-center text-xs text-[var(--fs-text-3)] space-y-2.5"
              >
                <p>No keyboard shortcuts match &ldquo;{searchQuery}&rdquo;.</p>
                {(searchQuery.trim().length > 0 || selectedCategory !== 'All') && (
                  <button
                    type="button"
                    data-testid="cheatsheet-empty-reset-btn"
                    onClick={() => {
                      setSearchQuery('');
                      setSelectedCategory('All');
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1 rounded-md text-xs font-semibold border border-[var(--fs-border-strong)] bg-[var(--fs-surface-alt)] hover:bg-[var(--fs-elevated)] text-[var(--fs-text-1)] cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Clear Search Filter</span>
                  </button>
                )}
              </div>
            ) : (
              filteredCategories.map((group) => {
                const meta = CATEGORY_META[group.category];
                const Icon = meta.icon;
                return (
                  <section
                    key={group.category}
                    data-testid={`cheatsheet-category-${group.category.toLowerCase()}`}
                    className="space-y-3"
                  >
                    <div
                      className={`px-3.5 py-2.5 rounded-lg bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] ${meta.headerBorderClass} flex flex-wrap items-center justify-between gap-2`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-md text-xs font-bold border ${meta.badgeClass}`}
                        >
                          <Icon className="w-3.5 h-3.5 shrink-0" />
                          <span>{group.category}</span>
                        </span>
                        <span className="text-xs text-[var(--fs-text-2)] truncate">
                          {group.description}
                        </span>
                      </div>
                      <span className="text-[11px] font-mono tabular-nums text-[var(--fs-text-3)] shrink-0">
                        {group.items.length} {group.items.length === 1 ? 'shortcut' : 'shortcuts'}
                      </span>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      {group.items.map((item) => (
                        <div
                          key={item.actionId}
                          data-testid={`cheatsheet-card-${item.actionId}`}
                          className={`p-3 rounded-lg border transition-colors flex items-start justify-between gap-3 ${
                            item.isCustom
                              ? 'bg-[var(--fs-accent-soft)]/40 border-[var(--fs-accent-border)]'
                              : 'bg-[var(--fs-surface-alt)]/60 border-[var(--fs-border)] hover:border-[var(--fs-border-strong)]'
                          }`}
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="text-xs font-semibold text-[var(--fs-text-1)]">
                                {item.label}
                              </span>
                              {item.isCustom && (
                                <span
                                  data-testid={`cheatsheet-custom-badge-${item.actionId}`}
                                  className="text-[10px] font-mono uppercase px-1.5 py-0.2 rounded bg-amber-500/15 border border-amber-500/40 text-amber-500"
                                >
                                  Custom
                                </span>
                              )}
                            </div>
                            <p className="text-[11px] text-[var(--fs-text-3)] leading-snug">
                              {item.description}
                            </p>
                            <div className="flex items-center gap-2 flex-wrap pt-0.5">
                              <code
                                data-testid={`cheatsheet-prop-${item.actionId}`}
                                className="text-[10px] font-mono text-[var(--fs-text-3)] bg-[var(--fs-input)] px-1.5 py-0.5 rounded border border-[var(--fs-border)]"
                              >
                                {item.propertyPath}: &quot;{item.rawBinding}&quot;
                              </code>
                              {item.isCustom && (
                                <span className="text-[10px] font-mono text-[var(--fs-text-4)]">
                                  (default: &quot;{DEFAULT_KEYBINDINGS[item.actionId]}&quot;)
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Visual Keycap Cluster */}
                          <div className="flex flex-col items-end gap-1 shrink-0">
                            <div
                              data-testid={`cheatsheet-keycaps-${item.actionId}`}
                              className="flex items-center gap-1"
                            >
                              {item.keycaps.map((cap, idx) => (
                                <React.Fragment key={`${item.actionId}-cap-${idx}`}>
                                  {idx > 0 && (
                                    <span className="text-[10px] font-mono text-[var(--fs-text-4)]">
                                      +
                                    </span>
                                  )}
                                  <kbd
                                    className={`inline-flex items-center justify-center min-w-[26px] px-2 py-1 rounded-md font-mono text-xs font-semibold shadow-xs border-b-2 ${
                                      item.isCustom
                                        ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent)] text-[var(--fs-accent-text)]'
                                        : `bg-[var(--fs-input)] border-[var(--fs-border-strong)] text-[var(--fs-text-1)] ${meta.keycapAccentClass}`
                                    }`}
                                  >
                                    {cap}
                                  </kbd>
                                </React.Fragment>
                              ))}
                            </div>
                            {item.secondaryAlias && (
                              <span className="text-[10px] font-mono text-[var(--fs-text-4)]">
                                also: {item.secondaryAlias}
                              </span>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                );
              })
            )}
          </div>

          {/* Right Pane: Live `settings.keybindings` Object Inspector */}
          {showObjectInspector && (
            <aside
              data-testid="cheatsheet-keybindings-inspector"
              aria-label="settings.keybindings Object Inspector"
              className="w-full lg:w-[410px] shrink-0 border-t lg:border-t-0 lg:border-l border-[var(--fs-border)] bg-[var(--fs-surface-alt)] flex flex-col max-h-[42vh] lg:max-h-none overflow-hidden"
            >
              <div className="px-4 py-2.5 border-b border-[var(--fs-border)] flex flex-wrap items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <Code2 className="w-4 h-4 text-[var(--fs-accent-text)] shrink-0" />
                  <span className="text-xs font-bold font-mono text-[var(--fs-text-1)] truncate">
                    settings.keybindings
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  <div className="inline-flex rounded-md border border-[var(--fs-border)] bg-[var(--fs-input)] p-0.5 text-[11px]">
                    <button
                      type="button"
                      data-testid="cheatsheet-inspector-mode-json"
                      onClick={() => setInspectorViewMode('json')}
                      className={`px-2 py-0.5 rounded font-mono cursor-pointer transition-colors ${
                        inspectorViewMode === 'json'
                          ? 'bg-[var(--fs-accent)] text-white font-semibold'
                          : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                      }`}
                    >
                      JSON Object
                    </button>
                    <button
                      type="button"
                      data-testid="cheatsheet-inspector-mode-table"
                      onClick={() => setInspectorViewMode('table')}
                      className={`px-2 py-0.5 rounded font-mono cursor-pointer transition-colors ${
                        inspectorViewMode === 'table'
                          ? 'bg-[var(--fs-accent)] text-white font-semibold'
                          : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                      }`}
                    >
                      Key Table
                    </button>
                  </div>

                  <button
                    type="button"
                    data-testid="cheatsheet-copy-json-btn"
                    onClick={handleCopyKeybindingsJson}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] text-[11px] font-medium text-[var(--fs-text-1)] cursor-pointer"
                    title="Copy settings.keybindings JSON object to clipboard"
                  >
                    {copiedJson ? (
                      <Check className="w-3 h-3 text-[var(--fs-ok-text)]" />
                    ) : (
                      <Copy className="w-3 h-3 text-[var(--fs-text-3)]" />
                    )}
                    <span>{copiedJson ? 'Copied' : 'Copy'}</span>
                  </button>

                  <button
                    type="button"
                    data-testid="cheatsheet-download-json-btn"
                    onClick={handleDownloadKeybindingsJson}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] text-[11px] font-medium text-[var(--fs-text-1)] cursor-pointer"
                    title="Download settings.keybindings as JSON file"
                  >
                    <Download className="w-3 h-3 text-[var(--fs-accent-text)]" />
                    <span>JSON</span>
                  </button>
                </div>
              </div>

              <div className="px-4 py-1.5 border-b border-[var(--fs-border)] bg-[var(--fs-surface)] text-[11px] font-mono text-[var(--fs-text-3)] flex items-center justify-between gap-2 shrink-0">
                <span>Type: KeybindingMap (Record&lt;ShortcutActionId, string&gt;)</span>
                <span>
                  {selectedCategory === 'All'
                    ? `All ${cheatSheet.totalCount} keys`
                    : `${selectedCategory} keys`}
                </span>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto p-3.5">
                {inspectorViewMode === 'json' ? (
                  <div className="space-y-2.5">
                    <pre
                      data-testid="cheatsheet-keybindings-json"
                      className="p-3 rounded-lg bg-[var(--fs-input)] border border-[var(--fs-border-strong)] font-mono text-xs text-[var(--fs-text-1)] overflow-x-auto leading-relaxed select-all"
                    >
                      {scopedKeybindingsJson}
                    </pre>
                  </div>
                ) : (
                  <div
                    data-testid="cheatsheet-keybindings-table"
                    className="rounded-lg border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] overflow-hidden"
                  >
                    <table className="w-full text-left border-collapse text-[11px] font-mono">
                      <thead>
                        <tr className="bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] text-[var(--fs-text-3)]">
                          <th className="py-1.5 px-2.5 font-semibold">Action Key</th>
                          <th className="py-1.5 px-2 font-semibold">Category</th>
                          <th className="py-1.5 px-2.5 font-semibold text-right">Binding</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--fs-border)]">
                        {filteredCategories.flatMap((g) =>
                          g.items.map((item) => (
                            <tr
                              key={`table-row-${item.actionId}`}
                              data-testid={`cheatsheet-table-row-${item.actionId}`}
                              className={
                                item.isCustom
                                  ? 'bg-[var(--fs-accent-soft)]/30'
                                  : 'hover:bg-[var(--fs-elevated)]'
                              }
                            >
                              <td className="py-1.5 px-2.5 text-[var(--fs-text-1)] font-semibold">
                                {item.actionId}
                              </td>
                              <td className="py-1.5 px-2 text-[var(--fs-text-3)]">
                                {item.category}
                              </td>
                              <td className="py-1.5 px-2.5 text-right">
                                <span className="px-1.5 py-0.5 rounded bg-[var(--fs-input)] border border-[var(--fs-border)] text-[var(--fs-accent-text)]">
                                  &quot;{item.rawBinding}&quot;
                                </span>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </aside>
          )}
        </div>
      </div>
    </div>
  );
};
