import React, { useMemo, useState } from 'react';
import {
  MousePointer2,
  GitBranch,
  PlusSquare,
  Trash2,
  Zap,
  Search,
  X,
  Radio,
  Pencil,
  RotateCcw,
  Check,
  Layers,
} from 'lucide-react';
import { DomainMode, ToolId } from '../types/circuit';
import {
  INDUSTRIAL_SENSOR_TYPES,
  SENSOR_TYPES,
  SYMBOL_LIST,
  SYMBOL_MAP,
  SymbolDefinition,
} from '../symbols/catalog';
import { SymbolGraphic } from '../symbols/renderer';

export interface SensorTemplateOverride {
  shortName?: string;
  meta?: {
    spec: string;
    wiring: string;
    sensing: string;
  };
  defaults?: Record<string, number | string | boolean>;
}

interface SymbolLibraryPanelProps {
  activeTool: ToolId;
  onSelectTool: (tool: ToolId) => void;
  activeSymbolId: string | null;
  onSelectSymbol: (symbolId: string) => void;
  activeDomain: DomainMode;
  onSelectDomain: (domain: DomainMode) => void;
  sensorTemplates?: Record<string, SensorTemplateOverride>;
  onUpdateSensorTemplate?: (symbolId: string, override: SensorTemplateOverride | null) => void;
  onOpenRoadmap?: () => void;
}

const TOOLS: Array<{
  id: ToolId;
  label: string;
  shortcut: string;
  tip: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'select', label: 'Select', shortcut: 'V', tip: 'Select, move, or resize components', Icon: MousePointer2 },
  { id: 'wire', label: 'Wire', shortcut: 'W', tip: 'Click two ports to route a wire', Icon: GitBranch },
  { id: 'place', label: 'Place', shortcut: 'P', tip: 'Click canvas to place chosen symbol', Icon: PlusSquare },
  { id: 'delete', label: 'Delete', shortcut: 'X', tip: 'Click any component or wire to remove', Icon: Trash2 },
  { id: 'toggle', label: 'Actuate', shortcut: 'A', tip: 'Click a directional valve, switch, or sensor to toggle', Icon: Zap },
];

const DOMAINS: Array<{ id: DomainMode; label: string; categoryOverride?: string }> = [
  { id: 'all', label: 'All' },
  { id: 'hydraulic', label: 'Hydro' },
  { id: 'pneumatic', label: 'Pneu' },
  { id: 'electrical', label: 'Elec' },
  { id: 'electrical', label: 'Sensors', categoryOverride: 'Sensors' },
  { id: 'digital', label: 'PLC / MCU' },
];

export const SymbolLibraryPanel: React.FC<SymbolLibraryPanelProps> = ({
  activeTool,
  onSelectTool,
  activeSymbolId,
  onSelectSymbol,
  activeDomain,
  onSelectDomain,
  sensorTemplates,
  onUpdateSensorTemplate,
  onOpenRoadmap,
}) => {
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [localTemplates, setLocalTemplates] = useState<Record<string, SensorTemplateOverride>>({});
  const [editingSensorId, setEditingSensorId] = useState<string | null>(null);

  const effectiveTemplates = sensorTemplates ?? localTemplates;

  const setTemplateOverride = (symbolId: string, next: SensorTemplateOverride | null) => {
    if (onUpdateSensorTemplate) {
      onUpdateSensorTemplate(symbolId, next);
    } else {
      setLocalTemplates((prev) => {
        const copy = { ...prev };
        if (!next) delete copy[symbolId];
        else copy[symbolId] = next;
        return copy;
      });
    }
  };

  const getEffectiveSymbol = (sym: SymbolDefinition): SymbolDefinition => {
    const ov = effectiveTemplates[sym.id];
    if (!ov) return sym;
    return {
      ...sym,
      shortName: ov.shortName ?? sym.shortName,
      meta: ov.meta ? { ...ov.meta } : sym.meta,
      defaults: { ...sym.defaults, ...(ov.defaults ?? {}) },
    };
  };

  const domainSymbols = useMemo(
    () =>
      activeDomain === 'all'
        ? SYMBOL_LIST
        : SYMBOL_LIST.filter((s) => s.domain === activeDomain),
    [activeDomain]
  );

  const categories = useMemo(() => {
    const cats = Array.from(new Set(domainSymbols.map((s) => s.category)));
    return ['All', ...cats];
  }, [domainSymbols]);

  const effectiveCategory = categories.includes(selectedCategory) ? selectedCategory : 'All';

  const filteredSymbols = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (q) {
      return SYMBOL_LIST.filter(
        (s) =>
          s.id.toLowerCase().includes(q) ||
          s.name.toLowerCase().includes(q) ||
          s.shortName.toLowerCase().includes(q) ||
          s.category.toLowerCase().includes(q) ||
          s.domain.toLowerCase().includes(q) ||
          (s.meta?.spec?.toLowerCase().includes(q) ?? false) ||
          (s.meta?.wiring?.toLowerCase().includes(q) ?? false) ||
          (s.meta?.sensing?.toLowerCase().includes(q) ?? false)
      );
    }
    if (effectiveCategory === 'All') return domainSymbols;
    return domainSymbols.filter((s) => s.category === effectiveCategory);
  }, [search, domainSymbols, effectiveCategory]);

  const { sensorSymbols, otherSymbols } = useMemo(() => {
    const sensors: SymbolDefinition[] = [];
    const others: SymbolDefinition[] = [];
    for (const sym of filteredSymbols) {
      if (SENSOR_TYPES.has(sym.id) || sym.category === 'Sensors') {
        sensors.push(sym);
      } else {
        others.push(sym);
      }
    }
    return { sensorSymbols: sensors, otherSymbols: others };
  }, [filteredSymbols]);

  const handleDragStart = (e: React.DragEvent, sym: SymbolDefinition) => {
    e.dataTransfer.setData('application/x-fluidsim-symbol', sym.id);
    e.dataTransfer.setData('text/plain', sym.id);
    e.dataTransfer.effectAllowed = 'copy';
    onSelectSymbol(sym.id);
  };

  const renderSymbolCard = (rawSym: SymbolDefinition, detailedMeta = false) => {
    const sym = getEffectiveSymbol(rawSym);
    const isSelected = activeSymbolId === sym.id && activeTool === 'place';
    const isCustom = Boolean(effectiveTemplates[sym.id]);
    const isSensorCard = SENSOR_TYPES.has(sym.id);
    const [tw, th] = sym.defaultSize ?? [80, 60];
    const pad = Math.max(6, Math.round(Math.max(tw, th) * 0.08));
    const tooltip = sym.meta
      ? `${sym.name} (${sym.meta.wiring} · ${sym.meta.spec} · ${sym.meta.sensing}) — Click to place or drag onto canvas`
      : `${sym.name} — Click to place or drag onto canvas`;

    return (
      <div key={sym.id} className="relative group">
        <button
          type="button"
          draggable
          onDragStart={(e) => handleDragStart(e, sym)}
          onClick={() => {
            onSelectSymbol(sym.id);
            onSelectTool('place');
          }}
          title={tooltip}
          className={`w-full flex flex-col items-center p-2 rounded-md border text-left transition-colors cursor-grab active:cursor-grabbing focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--fs-accent)] ${
            isSelected
              ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent)]'
              : 'bg-[var(--fs-elevated)] border-[var(--fs-border)] hover:border-[var(--fs-border-strong)] hover:bg-[var(--fs-elevated-hover)]'
          }`}
        >
          <div className="w-full h-11 bg-[#F8FAFC] rounded border border-slate-300/70 flex items-center justify-center mb-1.5 px-1 overflow-hidden">
            <svg
              viewBox={`${-pad} ${-pad} ${tw + pad * 2} ${th + pad * 2}`}
              preserveAspectRatio="xMidYMid meet"
              className="w-full h-10"
            >
              <SymbolGraphic
                type={sym.id}
                width={tw}
                height={th}
                properties={sym.defaults}
                thumbnail
              />
            </svg>
          </div>
          <span className="text-[11px] text-[var(--fs-text-1)] font-medium leading-tight text-center line-clamp-1 w-full">
            {sym.shortName}
          </span>
          {detailedMeta && sym.meta && (
            <div className="mt-1 w-full text-center space-y-0.5">
              <div className="text-[9.5px] font-mono leading-tight truncate" style={{ color: 'var(--fs-accent-text)' }}>
                {sym.meta.spec}
              </div>
              <div className="text-[9px] font-mono text-[var(--fs-text-3)] leading-tight truncate">
                {sym.meta.wiring}
              </div>
            </div>
          )}
        </button>
        {isSensorCard && (
          <button
            type="button"
            title={`Edit ${sym.shortName} template data`}
            aria-label={`Edit ${sym.shortName} data`}
            onClick={(e) => {
              e.stopPropagation();
              setEditingSensorId((cur) => (cur === sym.id ? null : sym.id));
            }}
            className={`absolute top-1.5 right-1.5 p-1 rounded border transition-opacity cursor-pointer ${
              editingSensorId === sym.id || isCustom
                ? 'opacity-100 bg-[var(--fs-accent)] border-[var(--fs-accent-border)] text-white'
                : 'opacity-0 group-hover:opacity-100 bg-[var(--fs-surface)] border-[var(--fs-border-strong)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)]'
            }`}
          >
            <Pencil className="w-2.5 h-2.5" />
          </button>
        )}
      </div>
    );
  };

  return (
    <aside className="w-full bg-[var(--fs-surface)] flex flex-col h-full select-none">
      {/* Tool Palette — mutually exclusive */}
      <div className="p-3 border-b border-[var(--fs-border)]">
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-semibold text-[var(--fs-text-2)]">Tools</span>
          <span className="text-[11px] text-[var(--fs-text-4)] font-mono">
            {TOOLS.find((t) => t.id === activeTool)?.shortcut}
          </span>
        </div>
        <div className="grid grid-cols-5 gap-1">
          {TOOLS.map(({ id, label, shortcut, tip, Icon }) => {
            const active = activeTool === id;
            return (
              <button
                key={id}
                type="button"
                title={`${tip} (${shortcut})`}
                onClick={() => onSelectTool(id)}
                className={`flex flex-col items-center justify-center py-2 px-1 rounded-md border text-[11px] font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--fs-accent)] ${
                  active
                    ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent)] text-[var(--fs-accent-text)]'
                    : 'bg-[var(--fs-elevated)] border-transparent text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated-hover)]'
                }`}
              >
                <Icon className="w-4 h-4 mb-1 shrink-0" />
                <span className="leading-none whitespace-nowrap">{label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Symbol Library Header + Search */}
      <div className="p-3 border-b border-[var(--fs-border)] space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-[var(--fs-text-2)]">Symbol Library</span>
          <div className="flex items-center gap-1.5">
            {onOpenRoadmap && (
              <button
                type="button"
                onClick={onOpenRoadmap}
                title="View Level-5 Automation integration list & roadmap"
                className="flex items-center gap-1 px-1.5 py-0.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[10px] font-medium text-[var(--fs-accent-text)] transition-colors cursor-pointer"
              >
                <Layers className="w-2.5 h-2.5" />
                <span>L5 List</span>
              </button>
            )}
            <span className="text-[11px] text-[var(--fs-text-4)] font-mono tabular-nums">
              {filteredSymbols.length} parts
            </span>
          </div>
        </div>

        {/* Search input */}
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[var(--fs-text-4)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search AC/DC, diodes, SSR, R/L/C..."
            aria-label="Search symbols"
            className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded-md pl-8 pr-7 py-1.5 text-xs text-[var(--fs-text-1)] placeholder:text-[var(--fs-text-4)] focus:outline-none focus:border-[var(--fs-accent)]"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--fs-text-4)] hover:text-[var(--fs-text-1)]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Domain & Dedicated Sensors Switcher (All / Hydro / Pneu / Elec / Sensors / PLC) */}
        <div className="grid grid-cols-3 gap-1 p-0.5 bg-[var(--fs-input)] rounded-md border border-[var(--fs-border)]">
          {DOMAINS.map((d) => {
            const isSensorsTab = d.categoryOverride === 'Sensors';
            const active =
              !search &&
              activeDomain === d.id &&
              (isSensorsTab
                ? effectiveCategory === 'Sensors'
                : d.id !== 'electrical' || effectiveCategory !== 'Sensors');

            return (
              <button
                key={d.label}
                type="button"
                onClick={() => {
                  setSearch('');
                  onSelectDomain(d.id);
                  setSelectedCategory(d.categoryOverride ?? 'All');
                }}
                className={`py-1 px-1.5 text-[11px] font-medium rounded transition-colors truncate cursor-pointer ${
                  active
                    ? 'bg-[var(--fs-accent)] text-white'
                    : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                }`}
              >
                {d.label}
              </button>
            );
          })}
        </div>

        {/* Category filter row */}
        {!search && (
          <div className="flex flex-wrap gap-1">
            {categories.map((cat) => {
              const active = effectiveCategory === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-2 py-0.5 text-[11px] rounded transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] font-medium'
                      : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)]'
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Scrollable Symbol Sections & Dedicated Industrial Sensors Section */}
      <div className="flex-1 overflow-y-auto p-2.5 space-y-3">
        {filteredSymbols.length === 0 ? (
          <div className="text-center py-8 text-xs text-[var(--fs-text-4)]">
            No matching symbols found.
          </div>
        ) : (
          <>
            {sensorSymbols.length > 0 && (
              <section aria-label="Sensors">
                <div className="flex items-center justify-between px-1 mb-1.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--fs-accent-text)' }}>
                    <Radio className="w-3 h-3" />
                    <span>Sensors</span>
                  </div>
                  <span className="text-[10px] font-mono tabular-nums text-[var(--fs-text-4)]">
                    10–30 VDC
                  </span>
                </div>
                {editingSensorId && SYMBOL_MAP[editingSensorId] && SENSOR_TYPES.has(editingSensorId) && (() => {
                  const baseSym = SYMBOL_MAP[editingSensorId];
                  const effSym = getEffectiveSymbol(baseSym);
                  const isInd = INDUSTRIAL_SENSOR_TYPES.has(editingSensorId);
                  const patchTemplate = (patch: Partial<SensorTemplateOverride>) => {
                    const prev = effectiveTemplates[editingSensorId] ?? {};
                    setTemplateOverride(editingSensorId, {
                      shortName: patch.shortName ?? prev.shortName ?? effSym.shortName,
                      meta: patch.meta
                        ? { ...patch.meta }
                        : prev.meta ?? (effSym.meta ? { ...effSym.meta } : undefined),
                      defaults: patch.defaults
                        ? { ...(prev.defaults ?? {}), ...patch.defaults }
                        : prev.defaults,
                    });
                  };
                  return (
                    <div className="mb-2.5 p-2 rounded-md bg-[var(--fs-surface-alt)] border border-[var(--fs-accent-border)] space-y-2 text-[11px]">
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-semibold truncate" style={{ color: 'var(--fs-accent-text)' }}>
                          Edit {effSym.shortName} Data
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            title="Reset template to factory defaults"
                            onClick={() => setTemplateOverride(editingSensorId, null)}
                            className="p-1 rounded text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            title="Close editor"
                            onClick={() => setEditingSensorId(null)}
                            className="p-1 rounded hover:bg-emerald-500/15 cursor-pointer"
                            style={{ color: 'var(--fs-ok-text)' }}
                          >
                            <Check className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-1.5">
                        <label className="space-y-0.5">
                          <span className="text-[10px] text-[var(--fs-text-3)]">Label</span>
                          <input
                            type="text"
                            value={effSym.shortName}
                            onChange={(e) => patchTemplate({ shortName: e.target.value })}
                            className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-1.5 py-0.5 text-[11px] text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                          />
                        </label>
                        <label className="space-y-0.5">
                          <span className="text-[10px] text-[var(--fs-text-3)]">Tag</span>
                          <input
                            type="text"
                            value={String(effSym.defaults.tag ?? '')}
                            onChange={(e) =>
                              patchTemplate({ defaults: { tag: e.target.value } })
                            }
                            className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-1.5 py-0.5 text-[11px] font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                          />
                        </label>
                      </div>
                      {effSym.meta && (
                        <div className="grid grid-cols-2 gap-1.5">
                          <label className="space-y-0.5">
                            <span className="text-[10px] text-[var(--fs-text-3)]">Spec</span>
                            <input
                              type="text"
                              value={effSym.meta.spec}
                              onChange={(e) =>
                                patchTemplate({
                                  meta: { ...effSym.meta!, spec: e.target.value },
                                  defaults: { spec_note: e.target.value },
                                })
                              }
                              className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-1.5 py-0.5 text-[10.5px] font-mono text-[var(--fs-accent-text)] focus:outline-none focus:border-[var(--fs-accent)]"
                            />
                          </label>
                          <label className="space-y-0.5">
                            <span className="text-[10px] text-[var(--fs-text-3)]">Wiring</span>
                            <input
                              type="text"
                              value={effSym.meta.wiring}
                              onChange={(e) =>
                                patchTemplate({
                                  meta: { ...effSym.meta!, wiring: e.target.value },
                                })
                              }
                              className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-1.5 py-0.5 text-[10.5px] font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                            />
                          </label>
                        </div>
                      )}
                      {isInd ? (
                        <div className="grid grid-cols-3 gap-1.5">
                          <label className="space-y-0.5">
                            <span className="text-[10px] text-[var(--fs-text-3)]">Output</span>
                            <select
                              value={String(effSym.defaults.output_type ?? 'PNP')}
                              onChange={(e) =>
                                patchTemplate({ defaults: { output_type: e.target.value } })
                              }
                              className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-1 py-0.5 text-[10.5px] font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                            >
                              <option value="PNP">PNP</option>
                              <option value="NPN">NPN</option>
                            </select>
                          </label>
                          <label className="space-y-0.5">
                            <span className="text-[10px] text-[var(--fs-text-3)]">Logic</span>
                            <select
                              value={String(effSym.defaults.contact_mode ?? 'NO')}
                              onChange={(e) =>
                                patchTemplate({ defaults: { contact_mode: e.target.value } })
                              }
                              className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-1 py-0.5 text-[10.5px] font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                            >
                              <option value="NO">NO</option>
                              <option value="NC">NC</option>
                            </select>
                          </label>
                          <label className="space-y-0.5">
                            <span className="text-[10px] text-[var(--fs-text-3)]">Sn (mm)</span>
                            <input
                              type="number"
                              min={1}
                              max={10000}
                              value={Number(effSym.defaults.sensing_range_mm ?? 8)}
                              onChange={(e) => {
                                const v = Math.max(0.5, Number(e.target.value) || 1);
                                patchTemplate({ defaults: { sensing_range_mm: v } });
                              }}
                              className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-1 py-0.5 text-[10.5px] font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                            />
                          </label>
                        </div>
                      ) : (
                        <div className="grid grid-cols-2 gap-1.5">
                          <label className="space-y-0.5">
                            <span className="text-[10px] text-[var(--fs-text-3)]">Cylinder Tag</span>
                            <input
                              type="text"
                              value={String(effSym.defaults.cylinder_tag ?? '1A1')}
                              onChange={(e) =>
                                patchTemplate({ defaults: { cylinder_tag: e.target.value } })
                              }
                              className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-1.5 py-0.5 text-[10.5px] font-mono uppercase text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                            />
                          </label>
                          <label className="space-y-0.5">
                            <span className="text-[10px] text-[var(--fs-text-3)]">Trigger (%)</span>
                            <input
                              type="number"
                              min={0}
                              max={100}
                              step={5}
                              value={Math.round(Number(effSym.defaults.trigger_pos ?? 0.96) * 100)}
                              onChange={(e) => {
                                const pct = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                                patchTemplate({ defaults: { trigger_pos: pct / 100 } });
                              }}
                              className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-1.5 py-0.5 text-[10.5px] font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                            />
                          </label>
                        </div>
                      )}
                    </div>
                  );
                })()}
                <div className="grid grid-cols-2 gap-2">
                  {sensorSymbols.map((sym) => renderSymbolCard(sym, true))}
                </div>
              </section>
            )}

            {otherSymbols.length > 0 && (
              <section aria-label="Components">
                {sensorSymbols.length > 0 && (
                  <div className="flex items-center justify-between px-1 mb-1.5 pt-1 border-t border-[var(--fs-border)]">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--fs-text-3)]">
                      Components
                    </span>
                    <span className="text-[10px] font-mono tabular-nums text-[var(--fs-text-4)]">
                      {otherSymbols.length}
                    </span>
                  </div>
                )}
                <div className="grid grid-cols-2 gap-2">
                  {otherSymbols.map((sym) =>
                    renderSymbolCard(
                      sym,
                      sym.category === 'Power' ||
                        sym.category === 'Passives' ||
                        sym.category === 'Semiconductors' ||
                        sym.category === 'Instruments' ||
                        sym.category === 'Automation L5'
                    )
                  )}
                </div>
              </section>
            )}
          </>
        )}
      </div>
    </aside>
  );
};
