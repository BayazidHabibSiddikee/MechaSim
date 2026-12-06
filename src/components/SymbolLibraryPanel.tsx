import React, { useMemo, useRef, useState } from 'react';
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
  ChevronDown,
  ChevronRight,
  Tag,
  Heart,
  Type,
  Bookmark,
} from 'lucide-react';
import { CircuitComponent, DomainMode, ToolId } from '../types/circuit';
import {
  INDUSTRIAL_SENSOR_TYPES,
  SENSOR_TYPES,
  SYMBOL_LIST,
  SYMBOL_MAP,
  SymbolDefinition,
  matchesSymbolDomain,
} from '../symbols/catalog';
import { SymbolGraphic } from '../symbols/renderer';
import {
  collectAllCustomTags,
  collectMatchingSymbolTypesByTag,
  findComponentsByTag,
  getComponentCustomNotes,
  getComponentCustomTags,
  parseComponentTags,
} from '../utils/componentTags';
import {
  PartSnapshotTemplate,
  buildSnapshotThumbnailDataUri,
  encodeSnapshotSymbolId,
} from '../utils/partSnapshots';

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
  onStartSymbolDrag?: (symbolId: string, clientX: number, clientY: number) => void;
  draggingSymbolId?: string | null;
  activeDomain: DomainMode;
  onSelectDomain?: (domain: DomainMode) => void;
  sensorTemplates?: Record<string, SensorTemplateOverride>;
  onUpdateSensorTemplate?: (symbolId: string, override: SensorTemplateOverride | null) => void;
  onOpenRoadmap?: () => void;
  circuitComponents?: CircuitComponent[];
  selectedComponentId?: string | null;
  onSelectComponent?: (compId: string) => void;
  favoriteSymbolIds?: string[];
  onToggleFavoriteSymbol?: (symbolId: string) => void;
  partSnapshots?: PartSnapshotTemplate[];
  onDeletePartSnapshot?: (snapshotId: string) => void;
  simRunning?: boolean;
  initialTagFilter?: string;
}

type MasterSubsystem =
  | 'all'
  | 'instruments'
  | 'electrical'
  | 'sensors'
  | 'digital'
  | 'pneumatic'
  | 'hydraulic'
  | 'annotations';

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
  { id: 'annotate', label: 'Text Box', shortcut: 'T', tip: 'Click canvas to insert and edit a text box', Icon: Type },
  { id: 'delete', label: 'Delete', shortcut: 'X', tip: 'Click any component or wire to remove', Icon: Trash2 },
  { id: 'toggle', label: 'Actuate', shortcut: 'A', tip: 'Click a valve, switch, or source to toggle', Icon: Zap },
];

const MASTER_SUBSYSTEM_TABS: Array<{ id: MasterSubsystem; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'instruments', label: 'Instruments' },
  { id: 'electrical', label: 'Elec' },
  { id: 'sensors', label: 'Sensors' },
  { id: 'digital', label: 'PLC / MCU' },
  { id: 'pneumatic', label: 'Pneu' },
  { id: 'hydraulic', label: 'Hydro' },
  { id: 'annotations', label: 'Text' },
];

const DOMAIN_TITLES: Record<DomainMode, string> = {
  hydraulic: 'Hydraulic System',
  pneumatic: 'Pneumatic System',
  electrical: 'Electronics',
  digital: 'PLC, MCU & Digital Logic',
  all: 'All Systems',
};

const MASTER_GROUPS: Array<{
  id: Exclude<MasterSubsystem, 'all'>;
  title: string;
  match: (s: SymbolDefinition) => boolean;
}> = [
  {
    id: 'instruments',
    title: 'Virtual Instruments',
    match: (s) => s.category === 'Instruments',
  },
  {
    id: 'electrical',
    title: 'Electrical & Analog ICs',
    match: (s) =>
      s.domain === 'electrical' && s.category !== 'Sensors' && s.category !== 'Instruments',
  },
  {
    id: 'sensors',
    title: 'Sensors (3.3–30 VDC)',
    match: (s) => s.category === 'Sensors',
  },
  {
    id: 'digital',
    title: 'PLC, MCU & Logic',
    match: (s) => s.domain === 'digital',
  },
  {
    id: 'pneumatic',
    title: 'Pneumatic System',
    match: (s) =>
      matchesSymbolDomain(s, 'pneumatic') &&
      s.category !== 'Sensors' &&
      s.category !== 'Annotations',
  },
  {
    id: 'hydraulic',
    title: 'Hydraulic System',
    match: (s) =>
      s.domain === 'hydraulic' && s.category !== 'Sensors' && s.category !== 'Annotations',
  },
  {
    id: 'annotations',
    title: 'Annotations & Text Boxes',
    match: (s) => s.category === 'Annotations',
  },
];

export const SymbolLibraryPanel: React.FC<SymbolLibraryPanelProps> = ({
  activeTool,
  onSelectTool,
  activeSymbolId,
  onSelectSymbol,
  onStartSymbolDrag,
  draggingSymbolId = null,
  activeDomain,
  sensorTemplates,
  onUpdateSensorTemplate,
  onOpenRoadmap,
  circuitComponents = [],
  selectedComponentId = null,
  onSelectComponent,
  favoriteSymbolIds,
  onToggleFavoriteSymbol,
  partSnapshots = [],
  onDeletePartSnapshot,
  simRunning = false,
  initialTagFilter = '',
}) => {
  const [search, setSearch] = useState('');
  const [tagFilter, setTagFilter] = useState(initialTagFilter);
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [masterSubsystem, setMasterSubsystem] = useState<MasterSubsystem>('all');
  const [snapshotsExpanded, setSnapshotsExpanded] = useState(true);
  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({
    instruments: true,
    electrical: true,
    sensors: false,
    digital: false,
    pneumatic: false,
    hydraulic: false,
    annotations: true,
  });
  const [collapsedCategories, setCollapsedCategories] = useState<Record<string, boolean>>({});
  const [localTemplates, setLocalTemplates] = useState<Record<string, SensorTemplateOverride>>({});
  const [localFavorites, setLocalFavorites] = useState<string[]>([]);
  const [editingSensorId, setEditingSensorId] = useState<string | null>(null);
  const pointerDownPosRef = useRef<{ x: number; y: number } | null>(null);

  const isMasterMode = activeDomain === 'all';
  const effectiveTemplates = sensorTemplates ?? localTemplates;
  const effectiveFavorites = favoriteSymbolIds ?? localFavorites;
  const favoriteSet = useMemo(() => new Set(effectiveFavorites), [effectiveFavorites]);

  const handleToggleFavorite = (symbolId: string) => {
    if (onToggleFavoriteSymbol) {
      onToggleFavoriteSymbol(symbolId);
    } else {
      setLocalFavorites((prev) =>
        prev.includes(symbolId) ? prev.filter((id) => id !== symbolId) : [...prev, symbolId]
      );
    }
  };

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

  // Strictly scope symbol library to the active system mode (and optional local subsystem filter inside Master mode)
  const scopedSymbols = useMemo(() => {
    const base = SYMBOL_LIST.filter((s) => matchesSymbolDomain(s, activeDomain));
    if (!isMasterMode || masterSubsystem === 'all') return base;
    const grp = MASTER_GROUPS.find((g) => g.id === masterSubsystem);
    if (!grp) return base;
    if (masterSubsystem === 'pneumatic') {
      return SYMBOL_LIST.filter((s) => matchesSymbolDomain(s, 'pneumatic'));
    }
    if (masterSubsystem === 'hydraulic') {
      return SYMBOL_LIST.filter((s) => matchesSymbolDomain(s, 'hydraulic'));
    }
    return base.filter(grp.match);
  }, [activeDomain, isMasterMode, masterSubsystem]);

  const categories = useMemo(() => {
    const cats = Array.from(new Set(scopedSymbols.map((s) => s.category)));
    return ['All', ...cats];
  }, [scopedSymbols]);

  const effectiveCategory = categories.includes(selectedCategory) ? selectedCategory : 'All';

  const availableCustomTags = useMemo(
    () => collectAllCustomTags(circuitComponents),
    [circuitComponents]
  );

  const activeTagQuery = tagFilter.trim();
  const hasTagFilter = activeTagQuery.length > 0;

  const matchingTaggedComponents = useMemo(
    () => findComponentsByTag(circuitComponents, activeTagQuery),
    [circuitComponents, activeTagQuery]
  );

  const taggedSymbolTypes = useMemo(
    () => collectMatchingSymbolTypesByTag(circuitComponents, activeTagQuery),
    [circuitComponents, activeTagQuery]
  );

  const tagsBySymbolType = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const comp of circuitComponents) {
      const tags = getComponentCustomTags(comp);
      if (tags.length === 0) continue;
      const prev = map.get(comp.type) ?? [];
      for (const tag of tags) {
        if (!prev.some((t) => t.toLowerCase() === tag.toLowerCase())) {
          prev.push(tag);
        }
      }
      map.set(comp.type, prev);
    }
    return map;
  }, [circuitComponents]);

  const notesBySymbolType = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const comp of circuitComponents) {
      const note = getComponentCustomNotes(comp).trim();
      if (!note) continue;
      const prev = map.get(comp.type) ?? [];
      prev.push(note);
      map.set(comp.type, prev);
    }
    return map;
  }, [circuitComponents]);

  const scopedFavoriteCount = useMemo(
    () => scopedSymbols.filter((s) => favoriteSet.has(s.id)).length,
    [scopedSymbols, favoriteSet]
  );

  // Search strictly inside the active mode's scoped symbols — honors favoritesOnly & custom tag filter
  const filteredSymbols = useMemo(() => {
    const q = search.trim().toLowerCase();
    let pool = scopedSymbols;

    if (favoritesOnly) {
      pool = pool.filter((s) => favoriteSet.has(s.id));
    }

    if (hasTagFilter) {
      pool = pool.filter((s) => taggedSymbolTypes.has(s.id));
    }

    if (q) {
      return pool.filter((s) => {
        const assignedTags = tagsBySymbolType.get(s.id) ?? [];
        const assignedNotes = notesBySymbolType.get(s.id) ?? [];
        const matchesAssignedTag = assignedTags.some((t) => t.toLowerCase().includes(q));
        const matchesAssignedNote = assignedNotes.some((n) => n.toLowerCase().includes(q));
        return (
          matchesAssignedTag ||
          matchesAssignedNote ||
          s.id.toLowerCase().includes(q) ||
          s.name.toLowerCase().includes(q) ||
          s.shortName.toLowerCase().includes(q) ||
          s.category.toLowerCase().includes(q) ||
          s.domain.toLowerCase().includes(q) ||
          (s.meta?.spec?.toLowerCase().includes(q) ?? false) ||
          (s.meta?.wiring?.toLowerCase().includes(q) ?? false) ||
          (s.meta?.sensing?.toLowerCase().includes(q) ?? false)
        );
      });
    }
    if (effectiveCategory === 'All' || hasTagFilter) return pool;
    return pool.filter((s) => s.category === effectiveCategory);
  }, [
    search,
    scopedSymbols,
    favoritesOnly,
    favoriteSet,
    effectiveCategory,
    hasTagFilter,
    taggedSymbolTypes,
    tagsBySymbolType,
    notesBySymbolType,
  ]);

  const scopedTypeSet = useMemo(
    () => new Set(scopedSymbols.map((s) => s.id)),
    [scopedSymbols]
  );

  const filteredPartSnapshots = useMemo(() => {
    if (partSnapshots.length === 0) return [];
    const q = search.trim().toLowerCase();
    const tagQ = activeTagQuery.toLowerCase();

    return partSnapshots.filter((snap) => {
      const baseDef = SYMBOL_MAP[snap.baseType];
      if (!baseDef || !scopedTypeSet.has(snap.baseType)) return false;

      if (favoritesOnly) {
        const snapVirtualId = encodeSnapshotSymbolId(snap.id);
        if (!favoriteSet.has(snap.baseType) && !favoriteSet.has(snapVirtualId)) {
          return false;
        }
      }

      if (hasTagFilter) {
        const snapTags = parseComponentTags(snap.properties.custom_tags);
        if (!snapTags.some((t) => t.toLowerCase().includes(tagQ))) {
          return false;
        }
      }

      if (q) {
        const snapTags = parseComponentTags(snap.properties.custom_tags);
        const snapCustomNotes =
          typeof snap.properties.custom_notes === 'string'
            ? snap.properties.custom_notes.toLowerCase()
            : '';
        return (
          snapTags.some((t) => t.toLowerCase().includes(q)) ||
          snapCustomNotes.includes(q) ||
          snap.name.toLowerCase().includes(q) ||
          snap.specSummary.toLowerCase().includes(q) ||
          (snap.notes?.toLowerCase().includes(q) ?? false) ||
          snap.baseType.toLowerCase().includes(q) ||
          baseDef.name.toLowerCase().includes(q) ||
          baseDef.shortName.toLowerCase().includes(q) ||
          baseDef.category.toLowerCase().includes(q)
        );
      }

      if (effectiveCategory !== 'All' && !hasTagFilter && baseDef.category !== effectiveCategory) {
        return false;
      }

      return true;
    });
  }, [
    partSnapshots,
    scopedTypeSet,
    favoritesOnly,
    favoriteSet,
    hasTagFilter,
    activeTagQuery,
    search,
    effectiveCategory,
  ]);

  // Group filtered symbols cleanly by Category (for single-domain or subsystem view)
  const categoryGroups = useMemo(() => {
    const byCat = new Map<string, SymbolDefinition[]>();
    for (const sym of filteredSymbols) {
      const list = byCat.get(sym.category) ?? [];
      list.push(sym);
      byCat.set(sym.category, list);
    }
    return Array.from(byCat.entries()).map(([category, items]) => ({ category, items }));
  }, [filteredSymbols]);

  // Group symbols by Domain Drawer when viewing Master ("Grouped")
  const masterDrawers = useMemo(() => {
    if (!isMasterMode || masterSubsystem !== 'all') return [];
    const seen = new Set<string>();
    return MASTER_GROUPS.map((grp) => {
      const items = filteredSymbols.filter((sym) => {
        if (!grp.match(sym)) return false;
        if (seen.has(sym.id)) return false;
        seen.add(sym.id);
        return true;
      });
      return { id: grp.id, title: grp.title, items };
    }).filter((d) => d.items.length > 0);
  }, [isMasterMode, masterSubsystem, filteredSymbols]);

  const renderSensorEditor = () => {
    if (!editingSensorId || !SYMBOL_MAP[editingSensorId] || !SENSOR_TYPES.has(editingSensorId)) {
      return null;
    }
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
              onChange={(e) => patchTemplate({ defaults: { tag: e.target.value } })}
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
                onChange={(e) => patchTemplate({ defaults: { output_type: e.target.value } })}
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
                onChange={(e) => patchTemplate({ defaults: { contact_mode: e.target.value } })}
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
                onChange={(e) => patchTemplate({ defaults: { cylinder_tag: e.target.value } })}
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
  };

  const renderSymbolCard = (rawSym: SymbolDefinition, detailedMeta = false) => {
    const sym = getEffectiveSymbol(rawSym);
    const isSelected = activeSymbolId === sym.id;
    const isBeingDragged = draggingSymbolId === sym.id;
    const isCustom = Boolean(effectiveTemplates[sym.id]);
    const isSensorCard = SENSOR_TYPES.has(sym.id);
    const isFavorite = favoriteSet.has(sym.id);
    const [tw, th] = sym.defaultSize ?? [80, 60];
    const pad = Math.max(6, Math.round(Math.max(tw, th) * 0.08));
    const tooltip = sym.meta
      ? `${sym.name} (${sym.meta.wiring} · ${sym.meta.spec} · ${sym.meta.sensing}) — Drag onto canvas to place`
      : `${sym.name} — Drag onto canvas to place`;

    return (
      <div key={sym.id} className="relative group">
        <button
          type="button"
          data-symbol-id={sym.id}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            pointerDownPosRef.current = { x: e.clientX, y: e.clientY };
            onStartSymbolDrag?.(sym.id, e.clientX, e.clientY);
          }}
          onClick={(e) => {
            const down = pointerDownPosRef.current;
            pointerDownPosRef.current = null;
            if (
              e.detail > 0 &&
              down &&
              Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5
            ) {
              return;
            }
            onSelectSymbol(sym.id);
          }}
          title={simRunning ? undefined : tooltip}
          className={`w-full flex flex-col items-center p-2 rounded-md border text-left transition-colors cursor-grab active:cursor-grabbing focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--fs-accent)] ${
            isBeingDragged
              ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent)] opacity-60'
              : isSelected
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
          {!simRunning && (tagsBySymbolType.get(sym.id)?.length ?? 0) > 0 && (
            <div
              data-testid={`symbol-card-tags-${sym.id}`}
              className="mt-1 w-full flex items-center justify-center gap-1 flex-wrap"
            >
              {(tagsBySymbolType.get(sym.id) ?? []).slice(0, 2).map((tag) => (
                <span
                  key={tag}
                  className="px-1 py-0.25 rounded bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] text-[9px] font-mono leading-tight truncate max-w-full"
                >
                  #{tag}
                </span>
              ))}
            </div>
          )}
          {!simRunning && detailedMeta && sym.meta && (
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
        <button
          type="button"
          data-favorite-btn={sym.id}
          aria-pressed={isFavorite}
          aria-label={isFavorite ? `Remove ${sym.shortName} from favorites` : `Add ${sym.shortName} to favorites`}
          title={isFavorite ? `Remove ${sym.shortName} from favorites` : `Star ${sym.shortName} as favorite`}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            handleToggleFavorite(sym.id);
          }}
          className={`absolute top-1.5 left-1.5 p-1 rounded border transition-opacity cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--fs-accent)] ${
            isFavorite
              ? 'opacity-100 bg-rose-500/15 border-rose-500/45 text-rose-500'
              : 'opacity-0 group-hover:opacity-100 focus-visible:opacity-100 bg-[var(--fs-surface)] border-[var(--fs-border-strong)] text-[var(--fs-text-3)] hover:text-rose-500'
          }`}
        >
          <Heart className={`w-2.5 h-2.5 ${isFavorite ? 'fill-rose-500 text-rose-500' : ''}`} />
        </button>
        {isSensorCard && (
          <button
            type="button"
            title={`Edit ${sym.shortName} template data`}
            aria-label={`Edit ${sym.shortName} data`}
            onPointerDown={(e) => e.stopPropagation()}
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

  const renderPartSnapshotCard = (snap: PartSnapshotTemplate) => {
    const baseDef = SYMBOL_MAP[snap.baseType];
    if (!baseDef) return null;
    const virtualSymbolId = encodeSnapshotSymbolId(snap.id);
    const isSelected = activeSymbolId === virtualSymbolId;
    const isBeingDragged = draggingSymbolId === virtualSymbolId;
    const [tw, th] = baseDef.defaultSize ?? [80, 60];
    const pad = Math.max(6, Math.round(Math.max(tw, th) * 0.08));
    const previewProps = { ...baseDef.defaults, ...snap.properties };
    const storedThumbnailUri = buildSnapshotThumbnailDataUri(snap.thumbnailSvg);
    const subtitle = snap.notes || snap.specSummary || baseDef.shortName;
    const tooltip = `${snap.name} (${baseDef.shortName} · ${snap.specSummary}) — Drag onto canvas to place`;

    return (
      <div key={snap.id} className="relative group">
        <button
          type="button"
          data-testid={`part-snapshot-card-${snap.id}`}
          data-symbol-id={virtualSymbolId}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            pointerDownPosRef.current = { x: e.clientX, y: e.clientY };
            onStartSymbolDrag?.(virtualSymbolId, e.clientX, e.clientY);
          }}
          onClick={(e) => {
            const down = pointerDownPosRef.current;
            pointerDownPosRef.current = null;
            if (
              e.detail > 0 &&
              down &&
              Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5
            ) {
              return;
            }
            onSelectSymbol(virtualSymbolId);
          }}
          title={simRunning ? undefined : tooltip}
          className={`w-full flex flex-col items-center p-2 rounded-md border text-left transition-colors cursor-grab active:cursor-grabbing focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--fs-accent)] ${
            isBeingDragged
              ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent)] opacity-60'
              : isSelected
                ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent)]'
                : 'bg-[var(--fs-elevated)] border-[var(--fs-border)] hover:border-[var(--fs-accent-border)] hover:bg-[var(--fs-elevated-hover)]'
          }`}
        >
          <div className="w-full h-11 bg-[#F8FAFC] rounded border border-slate-300/70 flex items-center justify-center mb-1.5 px-1 overflow-hidden">
            {storedThumbnailUri ? (
              <img
                src={storedThumbnailUri}
                alt={`${snap.name} SVG thumbnail`}
                data-testid={`part-snapshot-thumbnail-${snap.id}`}
                draggable={false}
                className="w-full h-10 object-contain pointer-events-none select-none"
              />
            ) : (
              <svg
                data-testid={`part-snapshot-fallback-svg-${snap.id}`}
                viewBox={`${-pad} ${-pad} ${tw + pad * 2} ${th + pad * 2}`}
                preserveAspectRatio="xMidYMid meet"
                className="w-full h-10"
              >
                <SymbolGraphic
                  type={snap.baseType}
                  width={tw}
                  height={th}
                  properties={previewProps}
                  thumbnail
                />
              </svg>
            )}
          </div>
          <span className="text-[11px] text-[var(--fs-text-1)] font-medium leading-tight text-center line-clamp-1 w-full">
            {snap.name}
          </span>
          {!simRunning && (
            <div className="mt-0.5 w-full text-center">
              <div
                className="text-[9.5px] font-mono leading-tight truncate"
                style={{ color: 'var(--fs-accent-text)' }}
              >
                {subtitle}
              </div>
            </div>
          )}
        </button>
        {onDeletePartSnapshot && (
          <button
            type="button"
            data-testid={`delete-part-snapshot-${snap.id}`}
            aria-label={`Delete snapshot ${snap.name}`}
            title={`Remove ${snap.name} snapshot`}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onDeletePartSnapshot(snap.id);
            }}
            className="absolute top-1.5 right-1.5 p-1 rounded border opacity-0 group-hover:opacity-100 focus-visible:opacity-100 bg-[var(--fs-surface)] border-[var(--fs-border-strong)] text-[var(--fs-text-3)] hover:text-[var(--fs-err-text)] hover:border-rose-500/40 transition-opacity cursor-pointer"
          >
            <Trash2 className="w-2.5 h-2.5" />
          </button>
        )}
      </div>
    );
  };

  const hasDetailedMeta = (sym: SymbolDefinition) =>
    SENSOR_TYPES.has(sym.id) ||
    sym.category === 'Power' ||
    sym.category === 'Passives' ||
    sym.category === 'Semiconductors' ||
    sym.category === 'Instruments' ||
    sym.category === 'Automation L5';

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
        <div className="grid grid-cols-3 gap-1">
          {TOOLS.map(({ id, label, shortcut, tip, Icon }) => {
            const active = activeTool === id;
            return (
              <button
                key={id}
                type="button"
                data-testid={`tool-btn-${id}`}
                title={`${tip} (${shortcut})`}
                onClick={() => onSelectTool(id)}
                className={`flex flex-col items-center justify-center py-1.5 px-1 rounded-md border text-[11px] font-medium transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--fs-accent)] ${
                  active
                    ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent)] text-[var(--fs-accent-text)]'
                    : 'bg-[var(--fs-elevated)] border-transparent text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated-hover)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5 mb-0.5 shrink-0" />
                <span className="leading-none whitespace-nowrap">{label}</span>
              </button>
            );
          })}
        </div>
        <p className="mt-2 text-[11px] text-[var(--fs-text-4)] truncate">
          {TOOLS.find((t) => t.id === activeTool)?.tip}
        </p>
      </div>

      {/* Mode-Scoped Symbol Library Header + Search */}
      <div className="p-3 border-b border-[var(--fs-border)] space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-[var(--fs-text-1)] truncate">
              {DOMAIN_TITLES[activeDomain]}
            </div>
            <div className="text-[10.5px] text-[var(--fs-text-4)] font-mono tabular-nums">
              {filteredSymbols.length} {filteredSymbols.length === 1 ? 'part' : 'parts'} · Drag to canvas
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              data-testid="favorites-filter-btn"
              aria-pressed={favoritesOnly}
              onClick={() => setFavoritesOnly((prev) => !prev)}
              title={favoritesOnly ? 'Show all components in library' : 'Show only starred favorite components'}
              className={`flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                favoritesOnly
                  ? 'bg-rose-500/15 border-rose-500/50 text-rose-500'
                  : 'bg-[var(--fs-elevated)] border-[var(--fs-border-strong)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated-hover)]'
              }`}
            >
              <Heart
                className={`w-2.5 h-2.5 ${
                  favoritesOnly || scopedFavoriteCount > 0 ? 'fill-rose-500 text-rose-500' : ''
                }`}
              />
              <span>Starred</span>
              <span className="font-mono tabular-nums text-[9.5px] opacity-80">
                {scopedFavoriteCount}
              </span>
            </button>
            {onOpenRoadmap && (
              <button
                type="button"
                onClick={onOpenRoadmap}
                title="View Level-5 Automation integration list & roadmap"
                className="flex items-center gap-1 px-1.5 py-0.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[10px] font-medium text-[var(--fs-accent-text)] transition-colors cursor-pointer shrink-0 whitespace-nowrap"
              >
                <Layers className="w-2.5 h-2.5" />
                <span>L5 List</span>
              </button>
            )}
          </div>
        </div>

        {/* Search input — strictly scoped to active simulation mode */}
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[var(--fs-text-4)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            data-testid="symbol-library-search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by name or type..."
            aria-label="Search symbols"
            className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded-md pl-8 pr-7 py-1.5 text-xs text-[var(--fs-text-1)] placeholder:text-[var(--fs-text-4)] focus:outline-none focus:border-[var(--fs-accent)]"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--fs-text-4)] hover:text-[var(--fs-text-1)] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {/* Custom Tag Filter Bar — always accessible so users can search/filter components by custom tags */}
        <div className="space-y-1.5">
          <div className="relative">
            <Tag className="w-3.5 h-3.5 text-[var(--fs-text-4)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              data-testid="symbol-library-tag-filter"
              value={tagFilter}
              onChange={(e) => setTagFilter(e.target.value)}
              placeholder="Filter by custom tag..."
              aria-label="Filter components by tag"
              className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded-md pl-8 pr-7 py-1.5 text-xs text-[var(--fs-text-1)] placeholder:text-[var(--fs-text-4)] focus:outline-none focus:border-[var(--fs-accent)]"
            />
            {tagFilter && (
              <button
                type="button"
                data-testid="clear-symbol-tag-filter-btn"
                onClick={() => setTagFilter('')}
                aria-label="Clear tag filter"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-[var(--fs-text-4)] hover:text-[var(--fs-text-1)] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          {availableCustomTags.length > 0 && (
            <div
              role="group"
              data-testid="symbol-library-tag-chips"
              aria-label="Custom tag filters"
              className="flex flex-wrap gap-1"
            >
              {availableCustomTags.map(({ tag, count }) => {
                const active = activeTagQuery.toLowerCase() === tag.toLowerCase();
                return (
                  <button
                    key={tag}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setTagFilter(active ? '' : tag)}
                    className={`px-2 py-0.5 text-[10.5px] font-mono rounded transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-[var(--fs-accent)] text-white font-medium'
                        : 'bg-[var(--fs-elevated)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated-hover)]'
                    }`}
                  >
                    #{tag} ({count})
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Subsystem Filter Bar — ONLY shown in Master (All Systems) mode so single-domain modes stay clean */}
        {isMasterMode && (
          <div
            role="group"
            aria-label="Master subsystem filter"
            className="flex flex-wrap gap-1 p-1 bg-[var(--fs-input)] rounded-md border border-[var(--fs-border)]"
          >
            {MASTER_SUBSYSTEM_TABS.map((tab) => {
              const active = masterSubsystem === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setMasterSubsystem(tab.id);
                    setSelectedCategory('All');
                  }}
                  className={`py-0.5 px-2 text-[11px] font-medium rounded transition-colors truncate cursor-pointer ${
                    active
                      ? 'bg-[var(--fs-accent)] text-white'
                      : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        )}

        {/* Category Filter Row — shown in single-domain modes OR when inspecting a specific subsystem in Master */}
        {!search && !hasTagFilter && (!isMasterMode || masterSubsystem !== 'all') && categories.length > 2 && (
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

      {/* Scrollable Category-Grouped Symbol Catalog */}
      <div className="flex-1 overflow-y-auto p-2.5 space-y-2.5">
        {hasTagFilter && (
          <section
            data-testid="tagged-components-section"
            aria-label="Tagged components in circuit"
            className="rounded-md border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-2 space-y-1.5"
          >
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="font-semibold text-[var(--fs-accent-text)]">
                Tagged Components
              </span>
              <span className="font-mono tabular-nums text-[var(--fs-text-4)]">
                {matchingTaggedComponents.length}
              </span>
            </div>
            {matchingTaggedComponents.length === 0 ? (
              <div className="text-[11px] text-[var(--fs-text-4)] py-1">
                No placed components match tag &ldquo;{activeTagQuery}&rdquo;.
              </div>
            ) : (
              <div className="space-y-1 max-h-40 overflow-y-auto">
                {matchingTaggedComponents.map((comp) => {
                  const symDef = SYMBOL_MAP[comp.type];
                  const tags = getComponentCustomTags(comp);
                  const note = getComponentCustomNotes(comp).trim();
                  const selected = selectedComponentId === comp.id;
                  return (
                    <button
                      key={comp.id}
                      type="button"
                      data-testid={`tagged-component-item-${comp.id}`}
                      onClick={() => onSelectComponent?.(comp.id)}
                      className={`w-full text-left px-2 py-1.5 rounded border transition-colors cursor-pointer ${
                        selected
                          ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent)]'
                          : 'bg-[var(--fs-input)] border-[var(--fs-border)] hover:bg-[var(--fs-elevated)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-medium text-[var(--fs-text-1)] truncate">
                          {comp.name}
                        </span>
                        <span className="text-[10px] text-[var(--fs-text-4)] shrink-0">
                          {symDef?.shortName ?? comp.type}
                        </span>
                      </div>
                      {tags.length > 0 && (
                        <div className="text-[10px] font-mono text-[var(--fs-text-3)] truncate mt-0.5">
                          {tags.map((t) => `#${t}`).join(' · ')}
                        </div>
                      )}
                      {note && (
                        <div
                          data-testid={`tagged-component-note-${comp.id}`}
                          className="text-[10px] text-[var(--fs-text-4)] truncate mt-0.5"
                        >
                          {note}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {filteredPartSnapshots.length > 0 && (
          <section
            data-testid="saved-part-snapshots-section"
            aria-label="Saved Part Snapshots"
            className="rounded-md border border-[var(--fs-accent-border)] bg-[var(--fs-surface-alt)]/70 overflow-hidden"
          >
            <button
              type="button"
              aria-expanded={snapshotsExpanded}
              onClick={() => setSnapshotsExpanded((v) => !v)}
              className="w-full px-2.5 py-2 flex items-center justify-between text-left hover:bg-[var(--fs-elevated)] transition-colors cursor-pointer"
            >
              <div className="flex items-center gap-1.5 min-w-0">
                {snapshotsExpanded ? (
                  <ChevronDown className="w-3.5 h-3.5 text-[var(--fs-accent-text)] shrink-0" />
                ) : (
                  <ChevronRight className="w-3.5 h-3.5 text-[var(--fs-accent-text)] shrink-0" />
                )}
                <Bookmark className="w-3 h-3 text-[var(--fs-accent-text)] shrink-0" />
                <span className="text-[11px] font-semibold text-[var(--fs-text-1)] truncate">
                  Saved Part Snapshots
                </span>
              </div>
              <span className="text-[10.5px] font-mono tabular-nums text-[var(--fs-accent-text)] shrink-0">
                {filteredPartSnapshots.length}
              </span>
            </button>

            {(snapshotsExpanded || Boolean(search.trim()) || hasTagFilter) && (
              <div className="p-2 pt-1.5 border-t border-[var(--fs-border)]">
                <div className="grid grid-cols-2 gap-2">
                  {filteredPartSnapshots.map((snap) => renderPartSnapshotCard(snap))}
                </div>
              </div>
            )}
          </section>
        )}

        {filteredSymbols.length === 0 && filteredPartSnapshots.length === 0 ? (
          <div className="text-center py-8 px-3 text-xs text-[var(--fs-text-4)] space-y-2">
            <div>
              {favoritesOnly
                ? scopedFavoriteCount === 0
                  ? `No starred parts in ${DOMAIN_TITLES[activeDomain]} yet. Click the heart icon on any component card to star it.`
                  : `No starred parts match your current filters in ${DOMAIN_TITLES[activeDomain]}.`
                : hasTagFilter
                  ? `No matching symbols tagged "${activeTagQuery}" in ${DOMAIN_TITLES[activeDomain]}.`
                  : `No matching parts in ${DOMAIN_TITLES[activeDomain]}.`}
            </div>
            <div className="flex items-center justify-center gap-2">
              {favoritesOnly && (
                <button
                  type="button"
                  onClick={() => setFavoritesOnly(false)}
                  className="px-2.5 py-1 rounded border border-[var(--fs-border-strong)] text-[11px] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer"
                >
                  Show all parts
                </button>
              )}
              {hasTagFilter && (
                <button
                  type="button"
                  onClick={() => setTagFilter('')}
                  className="px-2.5 py-1 rounded border border-[var(--fs-border-strong)] text-[11px] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer"
                >
                  Clear tag filter
                </button>
              )}
            </div>
          </div>
        ) : isMasterMode && masterSubsystem === 'all' ? (
          /* Master Mode "Grouped" View: 5 Clean Collapsible System Drawers */
          <div className="space-y-2">
            {masterDrawers.map((drawer) => {
              const isOpen =
                Boolean(search.trim()) ||
                hasTagFilter ||
                favoritesOnly ||
                Boolean(expandedSections[drawer.id]);
              return (
                <section
                  key={drawer.id}
                  aria-label={drawer.title}
                  className="rounded-md border border-[var(--fs-border)] bg-[var(--fs-surface-alt)]/55 overflow-hidden"
                >
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() =>
                      setExpandedSections((prev) => ({
                        ...prev,
                        [drawer.id]: !isOpen,
                      }))
                    }
                    className="w-full px-2.5 py-2 flex items-center justify-between text-left hover:bg-[var(--fs-elevated)] transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      {isOpen ? (
                        <ChevronDown className="w-3.5 h-3.5 text-[var(--fs-text-3)] shrink-0" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5 text-[var(--fs-text-3)] shrink-0" />
                      )}
                      <span className="text-[11px] font-semibold text-[var(--fs-text-1)] truncate">
                        {drawer.title}
                      </span>
                    </div>
                    <span className="text-[10.5px] font-mono tabular-nums text-[var(--fs-text-4)] shrink-0">
                      {drawer.items.length}
                    </span>
                  </button>

                  {isOpen && (
                    <div className="p-2 pt-1.5 border-t border-[var(--fs-border)] space-y-2">
                      {drawer.id === 'sensors' && renderSensorEditor()}
                      <div className="grid grid-cols-2 gap-2">
                        {drawer.items.map((sym) => renderSymbolCard(sym, hasDetailedMeta(sym)))}
                      </div>
                    </div>
                  )}
                </section>
              );
            })}
          </div>
        ) : (
          /* Single-Domain Mode (Hydraulic / Pneumatic / Electrical) OR Focused Master Subsystem: Clean Category Sections */
          <div className="space-y-3">
            {categoryGroups.map(({ category, items }) => {
              const isSensorGroup = category === 'Sensors';
              const isCollapsed =
                !search.trim() &&
                !hasTagFilter &&
                !favoritesOnly &&
                effectiveCategory === 'All' &&
                Boolean(collapsedCategories[category]);
              return (
                <section key={category} aria-label={category}>
                  <button
                    type="button"
                    onClick={() => {
                      if (effectiveCategory !== 'All' || search.trim() || hasTagFilter || favoritesOnly) return;
                      setCollapsedCategories((prev) => ({ ...prev, [category]: !prev[category] }));
                    }}
                    className={`w-full flex items-center justify-between px-1 mb-1.5 text-left ${
                      effectiveCategory === 'All' && !search.trim() && !hasTagFilter && !favoritesOnly
                        ? 'cursor-pointer hover:opacity-90'
                        : 'cursor-default'
                    }`}
                  >
                    <div
                      className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider"
                      style={{ color: isSensorGroup ? 'var(--fs-accent-text)' : 'var(--fs-text-3)' }}
                    >
                      {effectiveCategory === 'All' && !search.trim() && !hasTagFilter && !favoritesOnly && (
                        isCollapsed ? <ChevronRight className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />
                      )}
                      {isSensorGroup && <Radio className="w-3 h-3" />}
                      <span>{category}</span>
                    </div>
                    <span className="text-[10px] font-mono tabular-nums text-[var(--fs-text-4)]">
                      {isSensorGroup ? `3.3–30 VDC · ${items.length}` : items.length}
                    </span>
                  </button>

                  {!isCollapsed && (
                    <>
                      {isSensorGroup && renderSensorEditor()}
                      <div className="grid grid-cols-2 gap-2">
                        {items.map((sym) => renderSymbolCard(sym, hasDetailedMeta(sym)))}
                      </div>
                    </>
                  )}
                </section>
              );
            })}
          </div>
        )}
      </div>
    </aside>
  );
};
