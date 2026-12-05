import React from 'react';
import { SYMBOL_MAP } from '../symbols/catalog';
import { SymbolGraphic } from '../symbols/renderer';
import { WorkspaceViewMode } from '../core/workspace/workspaceContext';

export interface ActiveDragSymbol {
  symbolId: string;
  clientX: number;
  clientY: number;
  properties?: Record<string, number | string | boolean>;
  label?: string;
  customName?: string;
  source?: 'library' | 'bom';
  bomRowKey?: string;
}

export interface DragCanvasBounds {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/**
 * Shared ghost visibility logic for both standard Library and BOM drag-and-drop:
 * - Floating ghost preview is visible whenever a drag is active outside the 2D/Split canvas
 *   (or while in 3D/PLC/Hardware views where canvas drop is unavailable).
 * - Once the cursor enters the 2D/Split canvas bounds, the floating preview hides cleanly
 *   and hands off to CircuitCanvas's grid-snapped SVG ghost preview.
 */
export function evaluateDragGhostVisibility(
  draggingSymbol: ActiveDragSymbol | null,
  viewMode: WorkspaceViewMode,
  canvasBounds?: DragCanvasBounds | null
): {
  visible: boolean;
  canDropOnCanvas: boolean;
  overCanvas: boolean;
} {
  if (!draggingSymbol) {
    return { visible: false, canDropOnCanvas: false, overCanvas: false };
  }
  const canDropOnCanvas = viewMode === '2d' || viewMode === 'split';
  const overCanvas = Boolean(
    canDropOnCanvas &&
      canvasBounds &&
      draggingSymbol.clientX >= canvasBounds.left &&
      draggingSymbol.clientX <= canvasBounds.right &&
      draggingSymbol.clientY >= canvasBounds.top &&
      draggingSymbol.clientY <= canvasBounds.bottom
  );
  return {
    visible: !overCanvas,
    canDropOnCanvas,
    overCanvas,
  };
}

export interface SymbolDragGhostPreviewProps {
  draggingSymbol: ActiveDragSymbol | null;
  viewMode: WorkspaceViewMode;
  canvasBounds?: DragCanvasBounds | null;
  templateDefaults?: Record<string, number | string | boolean>;
  resolvedBaseType?: string;
}

export const SymbolDragGhostPreview: React.FC<SymbolDragGhostPreviewProps> = ({
  draggingSymbol,
  viewMode,
  canvasBounds,
  templateDefaults,
  resolvedBaseType,
}) => {
  const { visible, canDropOnCanvas } = evaluateDragGhostVisibility(
    draggingSymbol,
    viewMode,
    canvasBounds
  );
  if (!visible || !draggingSymbol) return null;

  const lookupId = resolvedBaseType ?? draggingSymbol.symbolId;
  const dragDef = SYMBOL_MAP[lookupId];
  if (!dragDef) return null;

  const [tw, th] = dragDef.defaultSize ?? [80, 60];
  const pad = Math.max(6, Math.round(Math.max(tw, th) * 0.08));
  const effProps = {
    ...dragDef.defaults,
    ...(draggingSymbol.properties ?? templateDefaults ?? {}),
  };

  return (
    <div
      data-testid="symbol-drag-preview"
      data-drag-source={draggingSymbol.source ?? 'library'}
      style={{
        left: draggingSymbol.clientX + 14,
        top: draggingSymbol.clientY + 14,
      }}
      className="fixed z-50 pointer-events-none flex items-center gap-2.5 px-2.5 py-2 rounded-md bg-[var(--fs-surface)] border border-[var(--fs-accent)] shadow-2xl"
    >
      <div className="w-12 h-9 bg-[#F8FAFC] rounded border border-slate-300/80 flex items-center justify-center px-1 overflow-hidden shrink-0">
        <svg
          viewBox={`${-pad} ${-pad} ${tw + pad * 2} ${th + pad * 2}`}
          preserveAspectRatio="xMidYMid meet"
          className="w-full h-8"
        >
          <SymbolGraphic
            type={dragDef.id}
            width={tw}
            height={th}
            properties={effProps}
            thumbnail
          />
        </svg>
      </div>
      <div className="min-w-0">
        <div className="text-xs font-semibold text-[var(--fs-text-1)] whitespace-nowrap">
          {draggingSymbol.label ?? dragDef.shortName}
        </div>
        <div className="text-[10px] text-[var(--fs-accent-text)] whitespace-nowrap">
          {canDropOnCanvas ? 'Drop on canvas' : 'Switch to 2D or Split to drop'}
        </div>
      </div>
    </div>
  );
};
