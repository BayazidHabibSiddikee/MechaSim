import React, { useMemo, useState } from 'react';
import {
  Code2,
  Cpu,
  Grid3X3,
  Move,
  Trash2,
  X,
} from 'lucide-react';
import {
  BREADBOARD_BOTTOM_ROWS,
  BREADBOARD_COLS,
  BREADBOARD_TOP_ROWS,
  BreadboardRow,
  PlacedBreadboardPart,
  clampBreadboardCol,
  getHardwarePartSpec,
} from '../data/hardwareComponentsCatalog';
import { McuBoardSpec } from '../engine/mcuEngine';

export interface HardwareBreadboardPanelProps {
  boardSpec: McuBoardSpec;
  placedParts: PlacedBreadboardPart[];
  selectedInstanceId: string | null;
  draggingPartId: string | null;
  onSelectInstance: (instanceId: string | null) => void;
  onDropNewPart: (partId: string, row: BreadboardRow, col: number) => void;
  onMovePlacedPart: (instanceId: string, row: BreadboardRow, col: number) => void;
  onRemovePlacedPart: (instanceId: string) => void;
  onClearBoard: () => void;
  onInsertCodeSnippet?: (snippet: string, partName: string) => void;
  onCollapse?: () => void;
}

interface HoverTarget {
  row: BreadboardRow;
  col: number;
}

const COL_NUMBERS = Array.from({ length: BREADBOARD_COLS }, (_, idx) => idx + 1);
const LABELED_COLS = new Set([1, 5, 10, 15, 20, 25, 30]);

export const HardwareBreadboardPanel: React.FC<HardwareBreadboardPanelProps> = ({
  boardSpec,
  placedParts,
  selectedInstanceId,
  draggingPartId,
  onSelectInstance,
  onDropNewPart,
  onMovePlacedPart,
  onRemovePlacedPart,
  onClearBoard,
  onInsertCodeSnippet,
  onCollapse,
}) => {
  const [hoverTarget, setHoverTarget] = useState<HoverTarget | null>(null);
  const [movingInstanceId, setMovingInstanceId] = useState<string | null>(null);

  const selectedPart = useMemo(
    () => placedParts.find((p) => p.instanceId === selectedInstanceId) ?? null,
    [placedParts, selectedInstanceId]
  );
  const selectedSpec = selectedPart ? getHardwarePartSpec(selectedPart.partId) : undefined;

  const activePreviewSpec = useMemo(() => {
    if (draggingPartId) return getHardwarePartSpec(draggingPartId);
    if (movingInstanceId) {
      const existing = placedParts.find((p) => p.instanceId === movingInstanceId);
      return existing ? getHardwarePartSpec(existing.partId) : undefined;
    }
    return undefined;
  }, [draggingPartId, movingInstanceId, placedParts]);

  const handleHoleDragOver = (
    e: React.DragEvent<HTMLDivElement>,
    row: BreadboardRow,
    col: number
  ) => {
    const types = Array.from(e.dataTransfer?.types ?? []);
    const hasHwPayload =
      types.includes('application/x-hw-part') ||
      types.includes('application/x-hw-placed-id') ||
      types.includes('text/plain') ||
      Boolean(draggingPartId) ||
      Boolean(movingInstanceId);

    if (!hasHwPayload) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = movingInstanceId ? 'move' : 'copy';

    if (!hoverTarget || hoverTarget.row !== row || hoverTarget.col !== col) {
      setHoverTarget({ row, col });
    }
  };

  const handleHoleDrop = (
    e: React.DragEvent<HTMLDivElement>,
    row: BreadboardRow,
    col: number
  ) => {
    e.preventDefault();
    const placedId =
      e.dataTransfer.getData('application/x-hw-placed-id') || movingInstanceId;
    const partId =
      e.dataTransfer.getData('application/x-hw-part') ||
      e.dataTransfer.getData('text/plain') ||
      draggingPartId;

    setHoverTarget(null);
    setMovingInstanceId(null);

    if (placedId) {
      onMovePlacedPart(placedId, row, col);
      return;
    }
    if (partId) {
      onDropNewPart(partId, row, col);
    }
  };

  const handleBoardDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setHoverTarget(null);
    }
  };

  const occupiedLookup = useMemo(() => {
    const map = new Map<string, { placed: PlacedBreadboardPart; pinName: string }>();
    for (const placed of placedParts) {
      for (const pin of placed.pinMappings) {
        map.set(`${pin.row}:${pin.col}`, { placed, pinName: pin.pinName });
      }
    }
    return map;
  }, [placedParts]);

  const previewRange = useMemo(() => {
    if (!hoverTarget || !activePreviewSpec) return null;
    const startCol = clampBreadboardCol(hoverTarget.col, activePreviewSpec.colSpan);
    const endCol = startCol + activePreviewSpec.colSpan - 1;
    return {
      row: activePreviewSpec.straddlesTrench ? ('E' as BreadboardRow) : hoverTarget.row,
      startCol,
      endCol,
      straddlesTrench: Boolean(activePreviewSpec.straddlesTrench),
    };
  }, [hoverTarget, activePreviewSpec]);

  const renderTieRow = (row: BreadboardRow) => (
    <div key={row} className="grid grid-cols-[18px_repeat(30,minmax(0,1fr))] items-center gap-[2px]">
      <span className="text-[9px] font-mono font-semibold text-slate-400 text-center select-none">
        {row}
      </span>
      {COL_NUMBERS.map((col) => {
        const occupied = occupiedLookup.get(`${row}:${col}`);
        const isPreview =
          previewRange &&
          col >= previewRange.startCol &&
          col <= previewRange.endCol &&
          (previewRange.straddlesTrench
            ? row === 'E' || row === 'F'
            : row === previewRange.row);

        const isSelectedHole = occupied && occupied.placed.instanceId === selectedInstanceId;

        return (
          <div
            key={`${row}-${col}`}
            data-testid={`bb-hole-${row}${col}`}
            onDragOver={(e) => handleHoleDragOver(e, row, col)}
            onDrop={(e) => handleHoleDrop(e, row, col)}
            onClick={() => {
              if (occupied) {
                onSelectInstance(occupied.placed.instanceId);
              }
            }}
            title={
              occupied
                ? `${row}${col} · ${occupied.placed.label} (${occupied.pinName})`
                : `Tie-point ${row}${col} — drag component here`
            }
            className={`h-3.5 flex items-center justify-center rounded-[2px] transition-colors ${
              isPreview
                ? 'bg-sky-500/40 ring-1 ring-sky-400'
                : isSelectedHole
                  ? 'bg-emerald-500/35 ring-1 ring-emerald-400'
                  : occupied
                    ? 'bg-amber-500/20 cursor-pointer'
                    : 'hover:bg-slate-600/40'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                occupied
                  ? 'bg-amber-300 ring-1 ring-amber-500/70'
                  : isPreview
                    ? 'bg-sky-200'
                    : 'bg-slate-900 border border-slate-500/70'
              }`}
            />
          </div>
        );
      })}
    </div>
  );

  const renderPowerRail = (label: '+' | '-', tone: 'red' | 'blue', keyPrefix: string) => (
    <div
      className={`grid grid-cols-[18px_repeat(30,minmax(0,1fr))] items-center gap-[2px] px-0.5 py-0.5 rounded border-l-2 ${
        tone === 'red'
          ? 'border-l-rose-500 bg-rose-950/15'
          : 'border-l-sky-500 bg-sky-950/15'
      }`}
    >
      <span
        className={`text-[10px] font-mono font-bold text-center select-none ${
          tone === 'red' ? 'text-rose-400' : 'text-sky-400'
        }`}
      >
        {label}
      </span>
      {COL_NUMBERS.map((col) => (
        <div
          key={`${keyPrefix}-${col}`}
          className="h-2.5 flex items-center justify-center"
          title={`${tone === 'red' ? '+5V / VCC' : 'GND'} Power Rail · Col ${col}`}
        >
          <span
            className={`w-1.5 h-1.5 rounded-full bg-slate-900 border ${
              tone === 'red' ? 'border-rose-500/45' : 'border-sky-500/45'
            }`}
          />
        </div>
      ))}
    </div>
  );

  return (
    <section
      data-testid="hardware-breadboard"
      aria-label="Interactive Breadboard"
      className="w-[42%] min-w-[340px] max-w-[560px] shrink-0 flex flex-col border-l border-[var(--fs-border)] bg-[var(--fs-surface)] overflow-hidden"
    >
      {/* Breadboard Header */}
      <div className="px-3 py-2 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <Grid3X3 className="w-3.5 h-3.5 text-[var(--fs-ok-text)] shrink-0" />
          <h2 className="text-xs font-semibold text-[var(--fs-text-1)] truncate">
            Solderless Breadboard
          </h2>
          <span className="px-1.5 py-0.5 rounded bg-[var(--fs-elevated)] font-mono text-[10px] tabular-nums text-[var(--fs-text-3)]">
            {placedParts.length} parts
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {placedParts.length > 0 && (
            <button
              type="button"
              onClick={onClearBoard}
              title="Clear all parts from breadboard"
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[var(--fs-border)] bg-[var(--fs-elevated)] hover:border-[var(--fs-err-border)] hover:text-[var(--fs-err-text)] text-[10.5px] text-[var(--fs-text-2)] cursor-pointer"
            >
              <Trash2 className="w-3 h-3" />
              <span>Clear</span>
            </button>
          )}
          {onCollapse && (
            <button
              type="button"
              onClick={onCollapse}
              title="Hide Breadboard"
              aria-label="Hide Breadboard"
              className="p-0.5 rounded text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Active MCU Power & Logic Rail Header */}
      <div className="px-3 py-1.5 border-b border-[var(--fs-border)] bg-[var(--fs-bg)] flex items-center justify-between gap-2 text-[10.5px] font-mono text-[var(--fs-text-3)] shrink-0">
        <span className="inline-flex items-center gap-1.5 text-[var(--fs-text-2)] truncate">
          <Cpu className="w-3 h-3 text-[var(--fs-accent-text)] shrink-0" />
          <span className="truncate">{boardSpec.modelName}</span>
        </span>
        <span className="shrink-0 text-[var(--fs-ok-text)]">
          Rail: {boardSpec.logicVoltage}V · GND
        </span>
      </div>

      {/* Main Scrollable Breadboard Surface */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3 bg-[#090f19]">
        {/* Drop Status Indicator */}
        <div className="flex items-center justify-between text-[10.5px] font-mono text-slate-400">
          <span>
            {previewRange && activePreviewSpec
              ? `Drop ${activePreviewSpec.partNumber} → ${previewRange.row}${previewRange.startCol}..${previewRange.endCol}`
              : '830-Tie Matrix · Drop parts onto any tie-point'}
          </span>
          <span className="text-slate-500">30 cols × A–J</span>
        </div>

        {/* Physical Breadboard Canvas */}
        <div
          data-testid="breadboard-drop-surface"
          onDragLeave={handleBoardDragLeave}
          onDragOver={(e) => {
            if (draggingPartId || movingInstanceId) {
              e.preventDefault();
            }
          }}
          onDrop={(e) => {
            // Fallback drop if released over board gutter instead of an individual hole
            const partId =
              e.dataTransfer.getData('application/x-hw-part') ||
              e.dataTransfer.getData('text/plain') ||
              draggingPartId;
            const placedId =
              e.dataTransfer.getData('application/x-hw-placed-id') || movingInstanceId;
            if (!hoverTarget && (partId || placedId)) {
              e.preventDefault();
              if (placedId) {
                onMovePlacedPart(placedId, 'C', 6);
              } else if (partId) {
                onDropNewPart(partId, 'C', 6);
              }
              setMovingInstanceId(null);
            }
          }}
          className="relative rounded-lg border border-slate-700/80 bg-[#171e2b] p-2.5 shadow-inner space-y-1.5 select-none overflow-x-auto"
        >
          <div className="min-w-[440px] space-y-1.5">
            {/* Top Power Rails */}
            {renderPowerRail('+', 'red', 'top-vcc')}
            {renderPowerRail('-', 'blue', 'top-gnd')}

            {/* Column Numbers Top */}
            <div className="grid grid-cols-[18px_repeat(30,minmax(0,1fr))] items-center gap-[2px] pt-0.5">
              <span />
              {COL_NUMBERS.map((c) => (
                <span
                  key={`col-top-${c}`}
                  className="text-[8px] font-mono text-slate-500 text-center"
                >
                  {LABELED_COLS.has(c) ? c : ''}
                </span>
              ))}
            </div>

            {/* Top Bank E..A */}
            <div className="space-y-[2px]">
              {[...BREADBOARD_TOP_ROWS].reverse().map((row) => renderTieRow(row))}
            </div>

            {/* Center DIP IC Trench */}
            <div className="h-3 rounded bg-[#0c111a] border-y border-slate-700/60 flex items-center px-5 justify-between">
              <span className="text-[8px] font-mono uppercase tracking-wider text-slate-500">
                DIP IC Trench
              </span>
              <span className="text-[8px] font-mono text-slate-600">E ↔ F Isolated</span>
            </div>

            {/* Bottom Bank F..J */}
            <div className="space-y-[2px]">
              {BREADBOARD_BOTTOM_ROWS.map((row) => renderTieRow(row))}
            </div>

            {/* Column Numbers Bottom */}
            <div className="grid grid-cols-[18px_repeat(30,minmax(0,1fr))] items-center gap-[2px] pb-0.5">
              <span />
              {COL_NUMBERS.map((c) => (
                <span
                  key={`col-bot-${c}`}
                  className="text-[8px] font-mono text-slate-500 text-center"
                >
                  {LABELED_COLS.has(c) ? c : ''}
                </span>
              ))}
            </div>

            {/* Bottom Power Rails */}
            {renderPowerRail('+', 'red', 'bot-vcc')}
            {renderPowerRail('-', 'blue', 'bot-gnd')}
          </div>
        </div>

        {/* Placed Parts Mounted Chips List (Draggable to Reposition) */}
        <div className="space-y-1.5">
          <div className="text-[10.5px] font-semibold text-slate-300 flex items-center justify-between">
            <span>Mounted Parts on Breadboard</span>
            {placedParts.length > 0 && (
              <span className="text-[10px] font-normal text-slate-400">
                Click to inspect pins · Drag chip to move
              </span>
            )}
          </div>

          {placedParts.length === 0 ? (
            <div
              data-testid="breadboard-empty-hint"
              className="rounded-md border border-dashed border-slate-700 bg-slate-900/50 px-3 py-4 text-center text-xs text-slate-400"
            >
              Drag sensors, actuators, ICs, or power modules from the{' '}
              <strong className="text-slate-200">Hardware Component Library</strong> onto any breadboard tie-point.
            </div>
          ) : (
            <div className="space-y-1.5">
              {placedParts.map((placed) => {
                const spec = getHardwarePartSpec(placed.partId);
                if (!spec) return null;
                const isSelected = placed.instanceId === selectedInstanceId;
                const coordStart = placed.pinMappings[0]?.coord ?? `${placed.row}${placed.col}`;
                const coordEnd =
                  placed.pinMappings[placed.pinMappings.length - 1]?.coord ?? coordStart;

                return (
                  <div
                    key={placed.instanceId}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.effectAllowed = 'move';
                      e.dataTransfer.setData('application/x-hw-placed-id', placed.instanceId);
                      setMovingInstanceId(placed.instanceId);
                    }}
                    onDragEnd={() => setMovingInstanceId(null)}
                    onClick={() => onSelectInstance(placed.instanceId)}
                    data-testid={`bb-placed-${placed.instanceId}`}
                    className={`rounded-md border px-2.5 py-2 flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                      isSelected
                        ? 'border-emerald-500/60 bg-emerald-950/25'
                        : 'border-slate-700/80 bg-[#121926] hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Move className="w-3 h-3 text-slate-500 shrink-0 cursor-grab" />
                      <span
                        className="w-2.5 h-2.5 rounded-sm shrink-0 border border-white/20"
                        style={{ backgroundColor: spec.accentColor }}
                      />
                      <div className="min-w-0">
                        <div className="text-[11.5px] font-semibold text-slate-100 truncate">
                          {spec.name}{' '}
                          <span className="font-mono text-[10px] text-sky-300">
                            ({spec.partNumber})
                          </span>
                        </div>
                        <div className="text-[10px] font-mono text-slate-400 truncate">
                          Tie-points: {coordStart}–{coordEnd} · {spec.category}
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemovePlacedPart(placed.instanceId);
                      }}
                      aria-label={`Remove ${spec.name} from breadboard`}
                      title="Remove from breadboard"
                      className="p-1 rounded text-slate-400 hover:text-rose-400 hover:bg-rose-950/30 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Selected Part Pinout & Sketch Helper Footer */}
      {selectedPart && selectedSpec && (
        <div
          data-testid="breadboard-selected-inspector"
          className="px-3 py-2 border-t border-[var(--fs-border)] bg-[var(--fs-surface-alt)] space-y-1.5 shrink-0"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-[var(--fs-text-1)] truncate">
              {selectedSpec.name} Pinout
            </span>
            {selectedSpec.codeSnippet && onInsertCodeSnippet && (
              <button
                type="button"
                onClick={() =>
                  onInsertCodeSnippet(selectedSpec.codeSnippet!, selectedSpec.name)
                }
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[var(--fs-accent-border)] bg-[var(--fs-accent-soft)] text-[10.5px] font-medium text-[var(--fs-accent-text)] hover:opacity-90 cursor-pointer shrink-0"
              >
                <Code2 className="w-3 h-3" />
                <span>Insert Pin Defines</span>
              </button>
            )}
          </div>
          <div className="flex flex-wrap gap-1">
            {selectedPart.pinMappings.map((pm, idx) => (
              <span
                key={`${pm.coord}-${idx}`}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--fs-bg)] border border-[var(--fs-border)] font-mono text-[10px] text-[var(--fs-text-2)]"
              >
                <span className="text-[var(--fs-accent-text)]">{pm.coord}</span>
                <span>{pm.pinName}</span>
              </span>
            ))}
          </div>
        </div>
      )}
    </section>
  );
};
