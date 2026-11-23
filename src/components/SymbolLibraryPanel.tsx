import React, { useMemo, useState } from 'react';
import {
  MousePointer2,
  GitBranch,
  PlusSquare,
  Trash2,
  Zap,
  Search,
  X,
} from 'lucide-react';
import { DomainMode, ToolId } from '../types/circuit';
import { SYMBOL_LIST, SymbolDefinition } from '../symbols/catalog';
import { SymbolGraphic } from '../symbols/renderer';

interface SymbolLibraryPanelProps {
  activeTool: ToolId;
  onSelectTool: (tool: ToolId) => void;
  activeSymbolId: string | null;
  onSelectSymbol: (symbolId: string) => void;
  activeDomain: DomainMode;
  onSelectDomain: (domain: DomainMode) => void;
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
  { id: 'toggle', label: 'Actuate', shortcut: 'A', tip: 'Click a directional valve or switch to toggle', Icon: Zap },
];

const DOMAINS: Array<{ id: DomainMode; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'hydraulic', label: 'Hydro' },
  { id: 'pneumatic', label: 'Pneu' },
  { id: 'electrical', label: 'Elec' },
  { id: 'digital', label: 'PLC' },
];

export const SymbolLibraryPanel: React.FC<SymbolLibraryPanelProps> = ({
  activeTool,
  onSelectTool,
  activeSymbolId,
  onSelectSymbol,
  activeDomain,
  onSelectDomain,
}) => {
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');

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
      // Global search across ALL 4 domains
      return SYMBOL_LIST.filter(
        (s) =>
          s.name.toLowerCase().includes(q) ||
          s.shortName.toLowerCase().includes(q) ||
          s.category.toLowerCase().includes(q) ||
          s.domain.toLowerCase().includes(q)
      );
    }
    if (effectiveCategory === 'All') return domainSymbols;
    return domainSymbols.filter((s) => s.category === effectiveCategory);
  }, [search, domainSymbols, effectiveCategory]);

  const handleDragStart = (e: React.DragEvent, sym: SymbolDefinition) => {
    e.dataTransfer.setData('application/x-fluidsim-symbol', sym.id);
    e.dataTransfer.setData('text/plain', sym.id);
    e.dataTransfer.effectAllowed = 'copy';
    onSelectSymbol(sym.id);
  };

  return (
    <aside className="w-full bg-[#1B1F26] flex flex-col h-full select-none">
      {/* Tool Palette — mutually exclusive */}
      <div className="p-3 border-b border-[#2B313C]">
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-semibold text-slate-300">Tools</span>
          <span className="text-[11px] text-slate-500 font-mono">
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
                className={`flex flex-col items-center justify-center py-2 px-1 rounded-md border text-[11px] font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-500 ${
                  active
                    ? 'bg-sky-600/20 border-sky-500 text-sky-300'
                    : 'bg-[#222730] border-transparent text-slate-400 hover:text-slate-200 hover:bg-[#29303B]'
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
      <div className="p-3 border-b border-[#2B313C] space-y-2.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-slate-300">Symbol Library</span>
          <span className="text-[11px] text-slate-500 tabular-nums">
            {filteredSymbols.length} parts
          </span>
        </div>

        {/* Search input */}
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search all domains..."
            aria-label="Search symbols"
            className="w-full bg-[#13161C] border border-[#2E3542] rounded-md pl-8 pr-7 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-sky-500"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-300"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* 5-Domain segmented tabs (All / Hydro / Pneu / Elec / PLC) */}
        <div className="grid grid-cols-5 gap-1 p-0.5 bg-[#13161C] rounded-md border border-[#2B313C]">
          {DOMAINS.map((d) => {
            const active = !search && activeDomain === d.id;
            return (
              <button
                key={d.id}
                type="button"
                onClick={() => {
                  setSearch('');
                  onSelectDomain(d.id);
                  setSelectedCategory('All');
                }}
                className={`py-1 px-1 text-[11px] font-medium rounded transition-colors truncate cursor-pointer ${
                  active
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-400 hover:text-slate-200'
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
                      ? 'bg-[#2E3847] text-sky-300 font-medium'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-[#232832]'
                  }`}
                >
                  {cat}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Scrollable Symbol Grid with live ISO SVG thumbnails */}
      <div className="flex-1 overflow-y-auto p-2.5">
        {filteredSymbols.length === 0 ? (
          <div className="text-center py-8 text-xs text-slate-500">
            No matching symbols found.
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2">
            {filteredSymbols.map((sym) => {
              const isSelected = activeSymbolId === sym.id && activeTool === 'place';
              const [tw, th] = sym.defaultSize ?? [80, 60];
              const pad = Math.max(6, Math.round(Math.max(tw, th) * 0.08));
              return (
                <button
                  key={sym.id}
                  type="button"
                  draggable
                  onDragStart={(e) => handleDragStart(e, sym)}
                  onClick={() => {
                    onSelectSymbol(sym.id);
                    onSelectTool('place');
                  }}
                  title={`${sym.name} — Click to place or drag onto canvas`}
                  className={`group flex flex-col items-center p-2 rounded-md border text-left transition-colors cursor-grab active:cursor-grabbing focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-500 ${
                    isSelected
                      ? 'bg-sky-500/15 border-sky-500'
                      : 'bg-[#222730] border-[#2C3340] hover:border-slate-500'
                  }`}
                >
                  <div className="w-full h-11 bg-[#F8FAFC] rounded border border-slate-300/60 flex items-center justify-center mb-1.5 px-1 overflow-hidden">
                    <svg
                      viewBox={`${-pad} ${-pad} ${tw + pad * 2} ${th + pad * 2}`}
                      preserveAspectRatio="xMidYMid meet"
                      className="w-full h-10"
                    >
                      <SymbolGraphic type={sym.id} width={tw} height={th} thumbnail />
                    </svg>
                  </div>
                  <span className="text-[11px] text-slate-200 font-medium leading-tight text-center line-clamp-1 w-full">
                    {sym.shortName}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
};
