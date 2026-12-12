import React, { useMemo, useState } from 'react';
import {
  Activity,
  BatteryCharging,
  Cpu,
  GripVertical,
  Layers,
  Plus,
  Search,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import {
  HARDWARE_COMPONENTS_CATALOG,
  HARDWARE_COMPONENT_CATEGORIES,
  HardwareComponentCategory,
  HardwarePartSpec,
  filterHardwareParts,
} from '../data/hardwareComponentsCatalog';

export interface HardwareComponentLibraryPanelProps {
  onQuickPlacePart: (partId: string) => void;
  onDragPartStart?: (partId: string | null) => void;
  onCollapse?: () => void;
  placedCountsByPartId?: Record<string, number>;
}

const CATEGORY_ICONS: Record<'All' | HardwareComponentCategory, React.FC<{ className?: string }>> = {
  All: Layers,
  Sensors: Activity,
  Actuators: Zap,
  ICs: Cpu,
  Power: BatteryCharging,
};

export const HardwareComponentLibraryPanel: React.FC<HardwareComponentLibraryPanelProps> = ({
  onQuickPlacePart,
  onDragPartStart,
  onCollapse,
  placedCountsByPartId = {},
}) => {
  const [activeCategory, setActiveCategory] = useState<'All' | HardwareComponentCategory>('All');
  const [searchQuery, setSearchQuery] = useState('');

  const categoryCounts = useMemo(() => {
    const counts: Record<'All' | HardwareComponentCategory, number> = {
      All: HARDWARE_COMPONENTS_CATALOG.length,
      Sensors: 0,
      Actuators: 0,
      ICs: 0,
      Power: 0,
    };
    for (const part of HARDWARE_COMPONENTS_CATALOG) {
      counts[part.category] += 1;
    }
    return counts;
  }, []);

  const filteredParts = useMemo(
    () => filterHardwareParts(HARDWARE_COMPONENTS_CATALOG, activeCategory, searchQuery),
    [activeCategory, searchQuery]
  );

  const handleDragStart = (e: React.DragEvent<HTMLDivElement>, part: HardwarePartSpec) => {
    e.dataTransfer.effectAllowed = 'copy';
    e.dataTransfer.setData('application/x-hw-part', part.id);
    e.dataTransfer.setData('text/plain', part.id);
    onDragPartStart?.(part.id);
  };

  const handleDragEnd = () => {
    onDragPartStart?.(null);
  };

  return (
    <aside
      data-testid="hardware-component-library"
      aria-label="Hardware Component Library"
      className="w-64 lg:w-72 shrink-0 flex flex-col border-r border-[var(--fs-border)] bg-[var(--fs-surface)] overflow-hidden"
    >
      {/* Header */}
      <div className="px-3 py-2 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <Sparkles className="w-3.5 h-3.5 text-[var(--fs-accent-text)] shrink-0" />
          <h2 className="text-xs font-semibold text-[var(--fs-text-1)] truncate">
            Hardware Component Library
          </h2>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <span className="px-1.5 py-0.5 rounded bg-[var(--fs-elevated)] font-mono text-[10px] tabular-nums text-[var(--fs-text-3)]">
            {filteredParts.length}
          </span>
          {onCollapse && (
            <button
              type="button"
              onClick={onCollapse}
              title="Collapse Hardware Component Library"
              aria-label="Collapse Hardware Component Library"
              className="p-0.5 rounded text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Search */}
      <div className="p-2 border-b border-[var(--fs-border)] bg-[var(--fs-bg)] shrink-0">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[var(--fs-text-4)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            aria-label="Search hardware components"
            data-testid="hardware-library-search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search sensors, actuators, ICs, power..."
            className="w-full pl-8 pr-7 py-1.5 rounded-md bg-[var(--fs-input)] border border-[var(--fs-border-strong)] text-xs text-[var(--fs-text-1)] placeholder:text-[var(--fs-text-4)] focus:outline-none focus:border-[var(--fs-accent)]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear hardware component search"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--fs-text-4)] hover:text-[var(--fs-text-1)] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Category Filter Tabs */}
        <div
          role="tablist"
          aria-label="Hardware component categories"
          className="mt-2 flex flex-wrap gap-1"
        >
          {(['All', ...HARDWARE_COMPONENT_CATEGORIES] as const).map((cat) => {
            const Icon = CATEGORY_ICONS[cat];
            const active = activeCategory === cat;
            return (
              <button
                key={cat}
                type="button"
                role="tab"
                aria-selected={active}
                data-testid={`hw-lib-cat-${cat.toLowerCase()}`}
                onClick={() => setActiveCategory(cat)}
                className={`inline-flex items-center gap-1 px-2 py-1 rounded border text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent-border)] text-[var(--fs-accent-text)] font-semibold'
                    : 'border-[var(--fs-border)] bg-[var(--fs-surface)] text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)]'
                }`}
              >
                <Icon className="w-3 h-3 shrink-0" />
                <span>{cat}</span>
                <span className="font-mono text-[9.5px] opacity-75">{categoryCounts[cat]}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Draggable Component List */}
      <div className="flex-1 min-h-0 overflow-y-auto p-2 space-y-1.5">
        {filteredParts.length === 0 ? (
          <div className="py-8 px-3 text-center text-xs text-[var(--fs-text-3)] space-y-1.5">
            <div>No hardware parts match &ldquo;{searchQuery}&rdquo;.</div>
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setActiveCategory('All');
              }}
              className="text-[var(--fs-accent-text)] hover:underline cursor-pointer"
            >
              Show all components
            </button>
          </div>
        ) : (
          filteredParts.map((part) => {
            const placedCount = placedCountsByPartId[part.id] ?? 0;
            return (
              <div
                key={part.id}
                draggable
                onDragStart={(e) => handleDragStart(e, part)}
                onDragEnd={handleDragEnd}
                data-testid={`hw-lib-item-${part.id}`}
                data-hw-category={part.category}
                title={`Drag ${part.name} (${part.partNumber}) onto the breadboard, or click + to place`}
                className="group rounded-md border border-[var(--fs-border)] bg-[var(--fs-bg)] hover:border-[var(--fs-accent-border)] hover:bg-[var(--fs-elevated)] p-2 transition-colors cursor-grab active:cursor-grabbing select-none"
              >
                <div className="flex items-start justify-between gap-1.5">
                  <div className="flex items-start gap-1.5 min-w-0">
                    <GripVertical className="w-3.5 h-3.5 text-[var(--fs-text-4)] group-hover:text-[var(--fs-text-2)] shrink-0 mt-0.5" />
                    <span
                      className="w-2.5 h-2.5 rounded-sm shrink-0 mt-1 border border-white/15"
                      style={{ backgroundColor: part.accentColor }}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <div className="text-[11.5px] font-semibold text-[var(--fs-text-1)] leading-tight truncate">
                        {part.name}
                      </div>
                      <div className="text-[10px] font-mono text-[var(--fs-accent-text)] truncate">
                        {part.partNumber} · {part.pinCount}P · {part.voltageRating}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onQuickPlacePart(part.id)}
                    aria-label={`Place ${part.name} on breadboard`}
                    title={`Place ${part.name} on breadboard`}
                    className="shrink-0 inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:border-[var(--fs-accent-border)] hover:bg-[var(--fs-accent-soft)] hover:text-[var(--fs-accent-text)] text-[10px] font-medium text-[var(--fs-text-2)] cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    {placedCount > 0 && <span className="font-mono">{placedCount}</span>}
                  </button>
                </div>

                <p className="mt-1 pl-5 text-[10.5px] text-[var(--fs-text-3)] leading-snug line-clamp-2">
                  {part.description}
                </p>
              </div>
            );
          })
        )}
      </div>

      {/* Footer Hint */}
      <div className="px-3 py-1.5 border-t border-[var(--fs-border)] bg-[var(--fs-surface-alt)] text-[10px] text-[var(--fs-text-3)] shrink-0">
        Drag any part onto the breadboard or click <strong className="text-[var(--fs-text-1)]">+</strong> to auto-place.
      </div>
    </aside>
  );
};
