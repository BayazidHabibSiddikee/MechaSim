import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  FilePlus2,
  GitBranch,
  Layers,
  Plus,
  Search,
  ShieldCheck,
  X,
  Zap,
} from 'lucide-react';
import { PLC_TEMPLATES } from '../plc/editorUtils';
import { PLC_LADDER_MACROS, filterPlcMacros } from '../plc/macros';

export type PlcLibraryElementKind =
  | 'NO'
  | 'NC'
  | 'R_TRIG'
  | 'F_TRIG'
  | 'OR_BRANCH'
  | 'TON'
  | 'TOF'
  | 'CTU'
  | 'CTU_RESET'
  | 'COIL'
  | 'SET'
  | 'RESET';

export interface PlcLibraryItem {
  kind: PlcLibraryElementKind;
  name: string;
  notation: string;
  description: string;
  category: 'contacts' | 'branching' | 'timers_counters' | 'coils';
  defaultAddress: string;
}

export const PLC_LIBRARY_ITEMS: PlcLibraryItem[] = [
  {
    kind: 'NO',
    name: 'NO Contact',
    notation: '─| |─',
    description: 'Passes power when input or bit is ON (1)',
    category: 'contacts',
    defaultAddress: 'I0.0',
  },
  {
    kind: 'NC',
    name: 'NC Contact',
    notation: '─|/|─',
    description: 'Passes power when input or bit is OFF (0)',
    category: 'contacts',
    defaultAddress: 'I0.1',
  },
  {
    kind: 'R_TRIG',
    name: 'Rising Edge',
    notation: '─|P|─',
    description: 'Pulses ON for 1 scan on 0 → 1 transition',
    category: 'contacts',
    defaultAddress: 'I0.0',
  },
  {
    kind: 'F_TRIG',
    name: 'Falling Edge',
    notation: '─|N|─',
    description: 'Pulses ON for 1 scan on 1 → 0 transition',
    category: 'contacts',
    defaultAddress: 'I0.0',
  },
  {
    kind: 'OR_BRANCH',
    name: 'OR Parallel Branch',
    notation: '├─| |─┤',
    description: 'Adds parallel self-holding or OR branch',
    category: 'branching',
    defaultAddress: 'M0.0',
  },
  {
    kind: 'TON',
    name: 'On-Delay Timer',
    notation: 'TON',
    description: 'Energizes output Q after preset time (ms)',
    category: 'timers_counters',
    defaultAddress: 'T1',
  },
  {
    kind: 'TOF',
    name: 'Off-Delay Timer',
    notation: 'TOF',
    description: 'Keeps output Q ON for preset time after off',
    category: 'timers_counters',
    defaultAddress: 'T2',
  },
  {
    kind: 'CTU',
    name: 'Up Counter',
    notation: 'CTU',
    description: 'Counts rising pulses up to preset count',
    category: 'timers_counters',
    defaultAddress: 'C1',
  },
  {
    kind: 'CTU_RESET',
    name: 'Counter Reset',
    notation: '(RES)',
    description: 'Resets a counter CV back to 0',
    category: 'timers_counters',
    defaultAddress: 'C1',
  },
  {
    kind: 'COIL',
    name: 'Output Coil',
    notation: '─( )─',
    description: 'Drives output Q or memory bit M continuously',
    category: 'coils',
    defaultAddress: 'Q0.0',
  },
  {
    kind: 'SET',
    name: 'Set (Latch) Coil',
    notation: '─(S)─',
    description: 'Latches output Q or bit M ON until reset',
    category: 'coils',
    defaultAddress: 'M0.0',
  },
  {
    kind: 'RESET',
    name: 'Reset (Unlatch)',
    notation: '─(R)─',
    description: 'Clears a latched output Q or memory bit M',
    category: 'coils',
    defaultAddress: 'M0.0',
  },
];

const CATEGORY_META: Array<{
  id: PlcLibraryItem['category'];
  label: string;
}> = [
  { id: 'contacts', label: 'Contacts & Edges' },
  { id: 'branching', label: 'Logic Branching' },
  { id: 'timers_counters', label: 'Timers & Counters' },
  { id: 'coils', label: 'Output Coils' },
];

/** Crisp IEC 61131-3 mini vector preview for each PLC instruction */
const PlcElementGlyph: React.FC<{ kind: PlcLibraryElementKind }> = ({ kind }) => {
  const stroke = 'currentColor';
  if (kind === 'NO' || kind === 'NC' || kind === 'R_TRIG' || kind === 'F_TRIG') {
    return (
      <svg viewBox="0 0 44 24" className="w-10 h-6 shrink-0" aria-hidden="true">
        <line x1="2" y1="12" x2="15" y2="12" stroke={stroke} strokeWidth="1.8" />
        <line x1="15" y1="5" x2="15" y2="19" stroke={stroke} strokeWidth="2" />
        <line x1="29" y1="5" x2="29" y2="19" stroke={stroke} strokeWidth="2" />
        <line x1="29" y1="12" x2="42" y2="12" stroke={stroke} strokeWidth="1.8" />
        {kind === 'NC' && (
          <line x1="17" y1="18" x2="27" y2="6" stroke={stroke} strokeWidth="1.8" />
        )}
        {kind === 'R_TRIG' && (
          <text x="22" y="15.5" textAnchor="middle" fill={stroke} fontSize="10" fontWeight="700" fontFamily="IBM Plex Mono, monospace">
            P
          </text>
        )}
        {kind === 'F_TRIG' && (
          <text x="22" y="15.5" textAnchor="middle" fill={stroke} fontSize="10" fontWeight="700" fontFamily="IBM Plex Mono, monospace">
            N
          </text>
        )}
      </svg>
    );
  }

  if (kind === 'OR_BRANCH') {
    return (
      <svg viewBox="0 0 44 24" className="w-10 h-6 shrink-0" aria-hidden="true">
        <line x1="2" y1="12" x2="9" y2="12" stroke={stroke} strokeWidth="1.7" />
        <line x1="9" y1="6" x2="9" y2="18" stroke={stroke} strokeWidth="1.7" />
        <line x1="9" y1="6" x2="17" y2="6" stroke={stroke} strokeWidth="1.5" />
        <line x1="17" y1="3" x2="17" y2="9" stroke={stroke} strokeWidth="1.7" />
        <line x1="27" y1="3" x2="27" y2="9" stroke={stroke} strokeWidth="1.7" />
        <line x1="27" y1="6" x2="35" y2="6" stroke={stroke} strokeWidth="1.5" />
        <line x1="9" y1="18" x2="17" y2="18" stroke={stroke} strokeWidth="1.5" />
        <line x1="17" y1="15" x2="17" y2="21" stroke={stroke} strokeWidth="1.7" />
        <line x1="27" y1="15" x2="27" y2="21" stroke={stroke} strokeWidth="1.7" />
        <line x1="27" y1="18" x2="35" y2="18" stroke={stroke} strokeWidth="1.5" />
        <line x1="35" y1="6" x2="35" y2="18" stroke={stroke} strokeWidth="1.7" />
        <line x1="35" y1="12" x2="42" y2="12" stroke={stroke} strokeWidth="1.7" />
      </svg>
    );
  }

  if (kind === 'COIL' || kind === 'SET' || kind === 'RESET' || kind === 'CTU_RESET') {
    const inner = kind === 'SET' ? 'S' : kind === 'RESET' ? 'R' : kind === 'CTU_RESET' ? 'C' : '';
    return (
      <svg viewBox="0 0 44 24" className="w-10 h-6 shrink-0" aria-hidden="true">
        <line x1="2" y1="12" x2="13" y2="12" stroke={stroke} strokeWidth="1.8" />
        <path d="M 16 5 A 8 8 0 0 0 16 19" fill="none" stroke={stroke} strokeWidth="2" />
        <path d="M 28 5 A 8 8 0 0 1 28 19" fill="none" stroke={stroke} strokeWidth="2" />
        <line x1="31" y1="12" x2="42" y2="12" stroke={stroke} strokeWidth="1.8" />
        {inner && (
          <text x="22" y="15.5" textAnchor="middle" fill={stroke} fontSize="10" fontWeight="700" fontFamily="IBM Plex Mono, monospace">
            {inner}
          </text>
        )}
      </svg>
    );
  }

  // Function block (TON, TOF, CTU)
  return (
    <svg viewBox="0 0 44 24" className="w-10 h-6 shrink-0" aria-hidden="true">
      <line x1="2" y1="12" x2="8" y2="12" stroke={stroke} strokeWidth="1.7" />
      <rect x="8" y="3" width="28" height="18" rx="2.5" fill="none" stroke={stroke} strokeWidth="1.8" />
      <line x1="36" y1="12" x2="42" y2="12" stroke={stroke} strokeWidth="1.7" />
      <text x="22" y="15" textAnchor="middle" fill={stroke} fontSize="8.5" fontWeight="700" fontFamily="IBM Plex Mono, monospace">
        {kind}
      </text>
    </svg>
  );
};

export interface PlcLibraryPanelProps {
  selectedNodeLabel?: string | null;
  activeTemplateName?: string;
  onInsertElement: (kind: PlcLibraryElementKind) => void;
  onInsertMacro?: (macroId: string) => void;
  onAddNewRung: () => void;
  onNewBlankPlc?: () => void;
  onLoadTemplate: (templateId: string) => void;
}

export const PlcLibraryPanel: React.FC<PlcLibraryPanelProps> = ({
  selectedNodeLabel,
  activeTemplateName,
  onInsertElement,
  onInsertMacro,
  onAddNewRung,
  onNewBlankPlc,
  onLoadTemplate,
}) => {
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});

  const normalizedQuery = query.trim().toLowerCase();

  const grouped = useMemo(() => {
    return CATEGORY_META.map((cat) => ({
      ...cat,
      items: PLC_LIBRARY_ITEMS.filter((item) => {
        if (item.category !== cat.id) return false;
        if (!normalizedQuery) return true;
        return (
          item.name.toLowerCase().includes(normalizedQuery) ||
          item.kind.toLowerCase().includes(normalizedQuery) ||
          item.description.toLowerCase().includes(normalizedQuery)
        );
      }),
    })).filter((g) => g.items.length > 0);
  }, [normalizedQuery]);

  const filteredMacros = useMemo(
    () => filterPlcMacros(PLC_LADDER_MACROS, query),
    [query]
  );

  const toggleGroup = (id: string) => {
    setCollapsed((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div
      data-testid="plc-library-panel"
      className="h-full flex flex-col min-h-0 bg-[var(--fs-surface)] text-[var(--fs-text-1)] select-none"
    >
      {/* Top Search & Quick Add Rung */}
      <div className="p-2.5 border-b border-[var(--fs-border)] space-y-2 shrink-0 bg-[var(--fs-surface-alt)]">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[var(--fs-text-4)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            aria-label="Search PLC instructions"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search contacts, timers, macros..."
            className="w-full pl-8 pr-7 py-1.5 text-xs bg-[var(--fs-input)] border border-[var(--fs-border)] rounded text-[var(--fs-text-1)] placeholder:text-[var(--fs-text-4)] focus:outline-none focus:border-[var(--fs-accent)]"
          />
          {query && (
            <button
              type="button"
              aria-label="Clear PLC library search"
              onClick={() => setQuery('')}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--fs-text-4)] hover:text-[var(--fs-text-1)] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onAddNewRung}
            className="flex-1 flex items-center justify-center gap-1.5 py-1.5 px-2.5 text-xs font-medium rounded bg-[var(--fs-accent)] hover:bg-[var(--fs-accent-hover)] text-white transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 shrink-0" />
            <span>Add New Rung</span>
          </button>
          {onNewBlankPlc && (
            <button
              type="button"
              onClick={onNewBlankPlc}
              title="Start a blank 1-rung custom PLC program"
              className="flex items-center justify-center gap-1 py-1.5 px-2.5 text-xs font-medium rounded border border-[var(--fs-border)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] transition-colors cursor-pointer shrink-0"
            >
              <FilePlus2 className="w-3.5 h-3.5 shrink-0" />
              <span>Blank</span>
            </button>
          )}
        </div>

        <div className="text-[11px] text-[var(--fs-text-3)] leading-snug">
          {selectedNodeLabel ? (
            <span>
              Click any block to insert next to{' '}
              <span className="font-mono font-semibold text-[var(--fs-accent-text)]">
                {selectedNodeLabel}
              </span>
            </span>
          ) : (
            <span>Click or drag any IEC 61131-3 block into a ladder rung.</span>
          )}
        </div>
      </div>

      {/* Scrollable PLC Components, Ladder Macros & Templates */}
      <div className="flex-1 overflow-y-auto p-2 space-y-2.5">
        {grouped.length === 0 && filteredMacros.length === 0 ? (
          <div className="px-3 py-6 text-center text-xs text-[var(--fs-text-4)]">
            No PLC blocks or macros match &ldquo;{query}&rdquo;.
          </div>
        ) : (
          <>
            {grouped.map((group) => {
            const isCollapsed = Boolean(collapsed[group.id]) && !normalizedQuery;
            return (
              <section key={group.id} className="space-y-1">
                <button
                  type="button"
                  onClick={() => toggleGroup(group.id)}
                  className="w-full flex items-center justify-between px-1.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] rounded hover:bg-[var(--fs-elevated)] transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-1">
                    {isCollapsed ? (
                      <ChevronRight className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                    <span>{group.label}</span>
                  </span>
                  <span className="font-mono text-[10px] text-[var(--fs-text-4)]">
                    {group.items.length}
                  </span>
                </button>

                {!isCollapsed && (
                  <div className="space-y-1">
                    {group.items.map((item) => (
                      <button
                        key={item.kind}
                        type="button"
                        draggable
                        data-plc-library-item={item.kind}
                        onDragStart={(e) => {
                          e.dataTransfer.setData('application/x-plc-kind', item.kind);
                          e.dataTransfer.effectAllowed = 'copy';
                        }}
                        onClick={() => onInsertElement(item.kind)}
                        title={`Insert ${item.name} (${item.description})`}
                        className="w-full flex items-center gap-2.5 px-2 py-2 rounded-md border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] hover:bg-[var(--fs-elevated)] hover:border-[var(--fs-accent-border)] text-left transition-colors cursor-pointer group"
                      >
                        <div className="w-11 h-8 rounded bg-[var(--fs-input)] border border-[var(--fs-border)] flex items-center justify-center text-[var(--fs-accent-text)] group-hover:border-[var(--fs-accent-border)] shrink-0">
                          <PlcElementGlyph kind={item.kind} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-xs font-medium text-[var(--fs-text-1)] truncate">
                              {item.name}
                            </span>
                            <span className="text-[10px] font-mono text-[var(--fs-text-4)] shrink-0">
                              {item.defaultAddress}
                            </span>
                          </div>
                          <div className="text-[10.5px] text-[var(--fs-text-3)] truncate mt-0.5">
                            {item.description}
                          </div>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            );
          })}

            {filteredMacros.length > 0 && (
              <section
                data-testid="plc-macros-section"
                className="pt-2 border-t border-[var(--fs-border)] space-y-1.5"
              >
                <button
                  type="button"
                  onClick={() => toggleGroup('macros')}
                  className="w-full flex items-center justify-between px-1.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] rounded hover:bg-[var(--fs-elevated)] transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-1">
                    {Boolean(collapsed.macros) && !normalizedQuery ? (
                      <ChevronRight className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                    <Layers className="w-3 h-3 text-[var(--fs-accent-text)]" />
                    <span>Ladder Macros</span>
                  </span>
                  <span className="font-mono text-[10px] text-[var(--fs-text-4)]">
                    {filteredMacros.length}
                  </span>
                </button>

                {(!Boolean(collapsed.macros) || Boolean(normalizedQuery)) && (
                  <div className="space-y-1.5">
                    {filteredMacros.map((macro) => {
                      const isSafety = macro.category === 'safety';
                      return (
                        <button
                          key={macro.id}
                          type="button"
                          draggable
                          data-plc-macro-item={macro.id}
                          onDragStart={(e) => {
                            e.dataTransfer.setData('application/x-plc-macro', macro.id);
                            e.dataTransfer.setData('text/plain', macro.id);
                            e.dataTransfer.effectAllowed = 'copy';
                          }}
                          onClick={() => onInsertMacro?.(macro.id)}
                          title={`Drag onto Ladder Editor or click to insert "${macro.name}"`}
                          className="w-full px-2.5 py-2 rounded-md border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] hover:bg-[var(--fs-elevated)] hover:border-[var(--fs-accent-border)] text-left transition-colors cursor-grab active:cursor-grabbing group space-y-1"
                        >
                          <div className="flex items-center justify-between gap-1.5">
                            <span className="flex items-center gap-1.5 min-w-0">
                              {isSafety ? (
                                <ShieldCheck className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                              ) : (
                                <Zap className="w-3.5 h-3.5 text-[var(--fs-accent-text)] shrink-0" />
                              )}
                              <span className="text-xs font-semibold text-[var(--fs-text-1)] truncate">
                                {macro.name}
                              </span>
                            </span>
                            <span className="text-[9.5px] font-mono px-1.5 py-0.5 rounded bg-[var(--fs-input)] border border-[var(--fs-border)] text-[var(--fs-text-3)] shrink-0">
                              {macro.badge}
                            </span>
                          </div>
                          <div className="text-[10px] font-mono text-[var(--fs-accent-text)] truncate bg-[var(--fs-input)] border border-[var(--fs-border)] rounded px-1.5 py-0.5">
                            {macro.rungsPreview}
                          </div>
                          <p className="text-[10.5px] text-[var(--fs-text-3)] line-clamp-2 leading-snug">
                            {macro.description}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>
            )}
          </>
        )}

        {/* Starter PLC Programs */}
        {!normalizedQuery && (
          <section className="pt-2 border-t border-[var(--fs-border)] space-y-1.5">
            <button
              type="button"
              onClick={() => toggleGroup('templates')}
              className="w-full flex items-center justify-between px-1.5 py-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] rounded hover:bg-[var(--fs-elevated)] transition-colors cursor-pointer"
            >
              <span className="flex items-center gap-1">
                {collapsed.templates ? (
                  <ChevronRight className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
                <BookOpen className="w-3 h-3" />
                <span>PLC Templates</span>
              </span>
              <span className="font-mono text-[10px] text-[var(--fs-text-4)]">
                {PLC_TEMPLATES.length}
              </span>
            </button>

            {!collapsed.templates && (
              <div className="space-y-1">
                {PLC_TEMPLATES.map((tpl) => {
                  const isActive = activeTemplateName && activeTemplateName === tpl.program.name;
                  return (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => onLoadTemplate(tpl.id)}
                      className={`w-full px-2.5 py-2 rounded-md border text-left transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent-border)]'
                          : 'bg-[var(--fs-surface-alt)] border-[var(--fs-border)] hover:bg-[var(--fs-elevated)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1.5">
                        <span className="text-xs font-medium text-[var(--fs-text-1)] truncate">
                          {tpl.title}
                        </span>
                        <GitBranch className="w-3 h-3 text-[var(--fs-text-4)] shrink-0" />
                      </div>
                      <p className="text-[10.5px] text-[var(--fs-text-3)] line-clamp-2 mt-0.5 leading-snug">
                        {tpl.subtitle}
                      </p>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
};
