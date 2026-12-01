import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  clearHistoryStacks,
  commitHistoryState,
  createHistoryState,
  getHistoryTimeline,
  inferHistoryEntryMeta,
  jumpToHistoryIndex,
  redoHistoryState,
  undoHistoryState,
} from '../hooks/useHistory';
import { createDefaultFluidSimProject } from '../core/filesystem/projectStore';
import { ProjectExplorerPanel, formatHistoryTime } from '../components/ProjectExplorerPanel';
import { CircuitComponent, CircuitConnection } from '../types/circuit';

function makeComp(id: string, name: string, type: string, x: number, y: number): CircuitComponent {
  return {
    id,
    type,
    name,
    x,
    y,
    width: 80,
    height: 60,
    rotation: 0,
    properties: {},
  };
}

describe('Edit History Management & Project Explorer History Panel', () => {
  it('tracks placing, moving, wiring, and deleting components with descriptive labels and timeline state', () => {
    const c1 = makeComp('c1', 'DC Source 1', 'dc_supply', 100, 100);
    const c2 = makeComp('c2', 'Lamp 1', 'lamp', 300, 100);
    const w1: CircuitConnection = {
      id: 'w1',
      from_component: 'c1',
      from_port: '+',
      to_component: 'c2',
      to_port: 'A',
      points: [
        { x: 140, y: 100 },
        { x: 300, y: 120 },
      ],
    };

    let hist = createHistoryState({ components: [], connections: [] }, { action: 'initial', label: 'Empty canvas' });
    // Step 1: Place c1
    hist = commitHistoryState(hist, { components: [c1], connections: [] });
    // Step 2: Place c2
    hist = commitHistoryState(hist, { components: [c1, c2], connections: [] });
    // Step 3: Move c2
    hist = commitHistoryState(hist, { components: [c1, { ...c2, x: 360, y: 180 }], connections: [] });
    // Step 4: Wire c1 -> c2
    hist = commitHistoryState(hist, { components: [c1, { ...c2, x: 360, y: 180 }], connections: [w1] });
    // Step 5: Delete c2 (and attached wire)
    hist = commitHistoryState(hist, { components: [c1], connections: [] });

    const timeline = getHistoryTimeline(hist);
    expect(timeline).toHaveLength(6);
    expect(timeline.map((e) => e.meta.label)).toEqual([
      'Empty canvas',
      'Place DC Source 1',
      'Place Lamp 1',
      'Move Lamp 1',
      'Wire + → A',
      'Delete Lamp 1',
    ]);
    expect(timeline[5].isCurrent).toBe(true);
    expect(timeline[5].componentCount).toBe(1);
    expect(timeline[4].componentCount).toBe(2);
    expect(timeline[4].connectionCount).toBe(1);

    // Direct inference helper also handles multi-delete and rotate cleanly
    expect(
      inferHistoryEntryMeta(
        { components: [c1, c2], connections: [] },
        { components: [{ ...c1, rotation: 90 }, c2], connections: [] }
      ).action
    ).toBe('rotate');
    expect(
      inferHistoryEntryMeta({ components: [c1, c2], connections: [] }, { components: [], connections: [] })
    ).toEqual({ action: 'delete', label: 'Delete 2 components' });
  });

  it('jumps directly to past or future edit history checkpoints and preserves undo/redo continuity', () => {
    const c1 = makeComp('c1', 'Pump 1', 'gear_pump', 100, 100);
    const c2 = makeComp('c2', 'Tank 1', 'tank', 260, 100);

    let hist = createHistoryState({ components: [], connections: [] });
    hist = commitHistoryState(
      hist,
      { components: [c1], connections: [] },
      undefined,
      { action: 'place', label: 'Place Pump 1' }
    );
    hist = commitHistoryState(
      hist,
      { components: [c1, c2], connections: [] },
      undefined,
      { action: 'place', label: 'Place Tank 1' }
    );
    hist = commitHistoryState(
      hist,
      { components: [{ ...c1, x: 180, y: 220 }, c2], connections: [] },
      undefined,
      { action: 'move', label: 'Move Pump 1' }
    );
    hist = commitHistoryState(
      hist,
      { components: [{ ...c1, x: 180, y: 220 }], connections: [] },
      undefined,
      { action: 'delete', label: 'Delete Tank 1' }
    );

    // Jump directly back to step 1 ("Place Pump 1")
    hist = jumpToHistoryIndex(hist, 1);
    expect(hist.present.components).toHaveLength(1);
    expect(hist.present.components[0].x).toBe(100);
    expect(hist.past).toHaveLength(1);
    expect(hist.future).toHaveLength(3);

    let timeline = getHistoryTimeline(hist);
    expect(timeline[0].isPast).toBe(true);
    expect(timeline[1].isCurrent).toBe(true);
    expect(timeline[2].isFuture).toBe(true);
    expect(timeline[4].isFuture).toBe(true);

    // Redo after jump steps cleanly to index 2 ("Place Tank 1")
    hist = redoHistoryState(hist);
    expect(hist.present.components).toHaveLength(2);
    expect(hist.presentMeta?.label).toBe('Place Tank 1');

    // Jump directly forward to index 4 ("Delete Tank 1")
    hist = jumpToHistoryIndex(hist, 4);
    expect(hist.present.components).toHaveLength(1);
    expect(hist.present.components[0].x).toBe(180);
    expect(hist.future).toHaveLength(0);
    expect(hist.past).toHaveLength(4);

    // Undo from index 4 restores moved Pump + Tank at index 3
    hist = undoHistoryState(hist);
    expect(hist.present.components).toHaveLength(2);
    expect(hist.presentMeta?.label).toBe('Move Pump 1');

    // Out-of-bounds or same-index jumps are safe no-ops
    expect(jumpToHistoryIndex(hist, -1)).toBe(hist);
    expect(jumpToHistoryIndex(hist, 99)).toBe(hist);
    expect(jumpToHistoryIndex(hist, 3)).toBe(hist);

    // Clear history keeps present intact and clears past/future stacks
    const cleared = clearHistoryStacks(hist);
    expect(cleared.present.components).toHaveLength(2);
    expect(cleared.past).toHaveLength(0);
    expect(cleared.future).toHaveLength(0);
    timeline = getHistoryTimeline(cleared);
    expect(timeline).toHaveLength(1);
    expect(timeline[0].isCurrent).toBe(true);
  });

  it('renders Edit History panel in ProjectExplorerPanel with past, current, and future checkpoints', () => {
    const project = createDefaultFluidSimProject();
    const c1 = makeComp('c1', 'DC Source 1', 'dc_supply', 100, 100);
    let hist = createHistoryState({ components: [], connections: [] });
    hist = commitHistoryState(
      hist,
      { components: [c1], connections: [] },
      undefined,
      { action: 'place', label: 'Place DC Source 1' }
    );
    hist = commitHistoryState(
      hist,
      { components: [{ ...c1, x: 200, y: 140 }], connections: [] },
      undefined,
      { action: 'move', label: 'Move DC Source 1' }
    );
    hist = undoHistoryState(hist); // Active at index 1 ("Place DC Source 1"), index 2 is future

    const timeline = getHistoryTimeline(hist);
    const noop = () => {};

    const html = renderToStaticMarkup(
      React.createElement(ProjectExplorerPanel, {
        project,
        dirtyTabIds: new Set<string>(),
        selectedCadId: null,
        historyEntries: timeline,
        historyIndex: hist.past.length,
        canUndo: hist.past.length > 0,
        canRedo: hist.future.length > 0,
        onOpenCircuit: noop,
        onSelectCad: noop,
        onToggleCadVisibility: noop,
        onCreateCircuit: noop,
        onCreateFolder: noop,
        onRenameNode: noop,
        onDuplicateNode: noop,
        onDeleteNode: noop,
        onOpenCadModal: noop,
        onImportFiles: noop,
        onExportPrj: noop,
        onRenameProject: noop,
        onResetWorkspace: noop,
        onJumpToHistory: noop,
        onUndo: noop,
        onRedo: noop,
        onClearHistory: noop,
      })
    );

    expect(html).toContain('data-testid="project-history-panel"');
    expect(html).toContain('Edit History');
    expect(html).toContain('data-testid="history-step-counter"');
    expect(html).toContain('2/3');
    expect(html).toContain('data-testid="history-undo-btn"');
    expect(html).toContain('data-testid="history-redo-btn"');
    expect(html).toContain('data-testid="history-clear-btn"');
    expect(html).toContain('data-testid="history-entry-0"');
    expect(html).toContain('data-testid="history-entry-1"');
    expect(html).toContain('data-testid="history-entry-2"');
    expect(html).toContain('data-history-state="past"');
    expect(html).toContain('data-history-state="current"');
    expect(html).toContain('data-history-state="future"');
    expect(html).toContain('aria-current="step"');
    expect(html).toContain('Place DC Source 1');
    expect(html).toContain('Move DC Source 1');
    expect(formatHistoryTime(timeline[1].meta.timestamp)).toMatch(/^\d{2}:\d{2}:\d{2}$/);
  });
});
