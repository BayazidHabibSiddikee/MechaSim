import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CircuitCanvas } from '../components/CircuitCanvas';
import { validateCircuitData } from '../core/validation/circuitSchema';
import { DEFAULT_KEYBINDINGS, resolveTriggeredShortcut } from '../core/workspace/keyboardShortcuts';
import {
  applyDeleteSelection,
  applyDuplicateSelection,
  commitHistoryState,
  createHistoryState,
  redoHistoryState,
  undoHistoryState,
} from '../hooks/useHistoryManager';
import { CircuitComponent } from '../types/circuit';
import {
  GROUP_CONTAINER_PADDING,
  GROUP_HEADER_HEIGHT,
  applyGroupComponents,
  applyRenameComponentGroup,
  applyUngroupComponents,
  canGroupSelection,
  collectComponentGroups,
  expandGroupMemberIds,
  getGroupMembersForComponent,
  hasGroupedSelection,
  pruneSingletonGroups,
} from '../utils/componentGroups';

function makeComp(
  id: string,
  type: string,
  x: number,
  y: number,
  width = 80,
  height = 60,
  rotation = 0,
  extra?: Partial<CircuitComponent>
): CircuitComponent {
  return {
    id,
    type,
    name: id.toUpperCase(),
    x,
    y,
    width,
    height,
    rotation,
    properties: {},
    ...extra,
  };
}

describe('Group Components (Movable Bound Containers)', () => {
  it('binds multiple selected components into a single movable container and computes container bounds', () => {
    const comps = [
      makeComp('c1', 'gear_pump', 100, 140, 80, 60),
      makeComp('c2', 'valve_4_2', 260, 120, 80, 60, 90),
      makeComp('c3', 'tank', 440, 160, 80, 60),
    ];

    expect(canGroupSelection(comps, ['c1'])).toBe(false);
    expect(canGroupSelection(comps, ['c1', 'c2'])).toBe(true);
    expect(hasGroupedSelection(comps, ['c1', 'c2'])).toBe(false);

    const grouped = applyGroupComponents(comps, ['c1', 'c2'], 'Power Pack', 'grp_power');
    expect(grouped.groupId).toBe('grp_power');
    expect(grouped.groupName).toBe('Power Pack');
    expect(grouped.memberCount).toBe(2);

    expect(canGroupSelection(grouped.components, ['c1', 'c2'])).toBe(false);
    expect(canGroupSelection(grouped.components, ['c1', 'c2', 'c3'])).toBe(true);
    expect(hasGroupedSelection(grouped.components, ['c1'])).toBe(true);
    expect(hasGroupedSelection(grouped.components, ['c3'])).toBe(false);

    const containers = collectComponentGroups(grouped.components);
    expect(containers).toHaveLength(1);
    const box = containers[0];
    expect(box.id).toBe('grp_power');
    expect(box.name).toBe('Power Pack');
    expect(box.compIds).toEqual(['c1', 'c2']);
    // c2 is 80x60 rotated 90 deg -> world bounds [270, 110] to [330, 190]
    expect(box.contentBounds).toEqual({ minX: 100, minY: 110, maxX: 330, maxY: 200 });
    expect(box.x).toBe(100 - GROUP_CONTAINER_PADDING);
    expect(box.y).toBe(110 - GROUP_CONTAINER_PADDING - GROUP_HEADER_HEIGHT);
    expect(box.width).toBe(230 + GROUP_CONTAINER_PADDING * 2);
    expect(box.height).toBe(90 + GROUP_CONTAINER_PADDING * 2 + GROUP_HEADER_HEIGHT);

    // Clicking or selecting one member expands cleanly to the whole bound entity
    expect(getGroupMembersForComponent(grouped.components, 'c1')).toEqual(['c1', 'c2']);
    expect(getGroupMembersForComponent(grouped.components, 'c3')).toEqual(['c3']);
    expect(expandGroupMemberIds(grouped.components, ['c2'])).toEqual(['c2', 'c1']);
  });

  it('updates container position and all bound members as a single entity when translated', () => {
    const comps = [
      makeComp('c1', 'gear_pump', 100, 100, 80, 60),
      makeComp('c2', 'relief_valve', 220, 120, 80, 60),
    ];
    const { components: grouped } = applyGroupComponents(comps, ['c1', 'c2'], 'HPU', 'grp_1');
    const before = collectComponentGroups(grouped)[0];

    const dx = 120;
    const dy = 80;
    const moved = grouped.map((c) =>
      c.groupId === 'grp_1' ? { ...c, x: c.x + dx, y: c.y + dy } : c
    );
    const after = collectComponentGroups(moved)[0];

    expect(after.x).toBe(before.x + dx);
    expect(after.y).toBe(before.y + dy);
    expect(after.width).toBe(before.width);
    expect(after.height).toBe(before.height);
    expect(after.contentBounds).toEqual({
      minX: before.contentBounds.minX + dx,
      minY: before.contentBounds.minY + dy,
      maxX: before.contentBounds.maxX + dx,
      maxY: before.contentBounds.maxY + dy,
    });
  });

  it('supports ungrouping, renaming, singleton auto-pruning, and undo/redo history', () => {
    const initial = {
      components: [
        makeComp('c1', 'gear_pump', 80, 80),
        makeComp('c2', 'valve_4_2', 220, 80),
        makeComp('c3', 'tank', 360, 80),
      ],
      connections: [],
    };

    const g1 = applyGroupComponents(initial.components, ['c1', 'c2'], 'Manifold A', 'grp_a');
    let hist = createHistoryState(initial);
    hist = commitHistoryState(hist, { components: g1.components, connections: [] });
    expect(collectComponentGroups(hist.present.components)).toHaveLength(1);

    // Renaming updates all members cleanly
    const renamed = applyRenameComponentGroup(hist.present.components, 'grp_a', 'Main Drive');
    hist = commitHistoryState(hist, { components: renamed, connections: [] });
    expect(collectComponentGroups(hist.present.components)[0].name).toBe('Main Drive');

    // Ungroup clears metadata
    const ungrouped = applyUngroupComponents(hist.present.components, ['c1']);
    expect(ungrouped.ungroupedCount).toBe(2);
    expect(ungrouped.groupNames).toEqual(['Main Drive']);
    hist = commitHistoryState(hist, { components: ungrouped.components, connections: [] });
    expect(collectComponentGroups(hist.present.components)).toHaveLength(0);

    // Undo restores group container
    hist = undoHistoryState(hist);
    expect(collectComponentGroups(hist.present.components)).toHaveLength(1);

    // Redo dissolves it again
    hist = redoHistoryState(hist);
    expect(collectComponentGroups(hist.present.components)).toHaveLength(0);

    // Deleting one member of a 2-part group auto-prunes lone survivor
    const deleted = applyDeleteSelection(
      { components: g1.components, connections: [] },
      ['c1'],
      []
    );
    expect(deleted.next.components.find((c) => c.id === 'c2')?.groupId).toBeUndefined();
    expect(pruneSingletonGroups(g1.components)).toHaveLength(3);
  });

  it('assigns a fresh independent groupId when duplicating a whole bound group', () => {
    const base = [
      makeComp('c1', 'gear_pump', 100, 100),
      makeComp('c2', 'valve_4_2', 240, 100),
    ];
    const { components: grouped } = applyGroupComponents(base, ['c1', 'c2'], 'Pump Set', 'grp_src');
    const dupAll = applyDuplicateSelection({ components: grouped, connections: [] }, ['c1', 'c2']);
    const groups = collectComponentGroups(dupAll.next.components);

    expect(groups).toHaveLength(2);
    const copiedGroup = groups.find((g) => g.id !== 'grp_src')!;
    expect(copiedGroup).toBeDefined();
    expect(copiedGroup.name).toBe('Pump Set (Copy)');
    expect(copiedGroup.compIds).toEqual(dupAll.newCompIds);

    // Duplicating only one member strips stale groupId from the copy
    const dupSingle = applyDuplicateSelection({ components: grouped, connections: [] }, ['c1']);
    const singleCopy = dupSingle.next.components.find((c) => c.id === dupSingle.newCompIds[0])!;
    expect(singleCopy.groupId).toBeUndefined();
  });

  it('validates optional groupId and groupName fields in circuit JSON schema', () => {
    const valid = validateCircuitData({
      name: 'Grouped Circuit',
      mode: 'hydraulic',
      components: [
        makeComp('c1', 'gear_pump', 100, 100, 80, 60, 0, {
          groupId: 'grp_main',
          groupName: 'Supply Group',
        }),
        makeComp('c2', 'tank', 240, 100, 80, 60, 0, {
          groupId: 'grp_main',
          groupName: 'Supply Group',
        }),
      ],
      connections: [],
    });
    expect(valid.valid).toBe(true);
    expect(valid.data?.components[0].groupId).toBe('grp_main');
    expect(valid.data?.components[0].groupName).toBe('Supply Group');

    const invalid = validateCircuitData({
      components: [
        makeComp('c1', 'gear_pump', 100, 100, 80, 60, 0, { groupId: '   ' }),
      ],
      connections: [],
    });
    expect(invalid.valid).toBe(false);
    expect(invalid.errors.some((e) => e.includes('groupId'))).toBe(true);
  });

  it('resolves Ctrl+G and Ctrl+Shift+G shortcuts to group_comps and ungroup_comps', () => {
    expect(
      resolveTriggeredShortcut(
        { key: 'g', ctrlKey: true, shiftKey: false, altKey: false },
        DEFAULT_KEYBINDINGS
      )
    ).toEqual({ actionId: 'group_comps' });

    expect(
      resolveTriggeredShortcut(
        { key: 'G', ctrlKey: true, shiftKey: true, altKey: false },
        DEFAULT_KEYBINDINGS
      )
    ).toEqual({ actionId: 'ungroup_comps' });
  });

  it('renders bound group container SVG and bulk Group/Ungroup controls in CircuitCanvas', () => {
    const ungrouped = [
      makeComp('c1', 'gear_pump', 100, 100),
      makeComp('c2', 'valve_4_2', 260, 100),
    ];
    const noop = () => {};

    const ungroupedHtml = renderToStaticMarkup(
      React.createElement(CircuitCanvas, {
        components: ungrouped,
        connections: [],
        selectedCompId: 'c1',
        selectedCompIds: ['c1', 'c2'],
        selectedConnId: null,
        activeTool: 'select',
        activeSymbolId: null,
        simSnapshot: null,
        simRunning: false,
        zoom: 1,
        pan: { x: 0, y: 0 },
        svgRef: { current: null },
        onZoomChange: noop,
        onPanChange: noop,
        onCursorMove: noop,
        onSelectComp: noop,
        onSelectConn: noop,
        onPlaceSymbol: noop,
        onMoveCompLive: noop,
        onCommitMove: noop,
        onResizeCompLive: noop,
        onCommitResize: noop,
        onCreateWire: noop,
        onDeleteComp: noop,
        onDeleteConn: noop,
        onToggleActuation: noop,
        onGroupComps: noop,
        onUngroupComps: noop,
      })
    );
    expect(ungroupedHtml).toContain('data-testid="bulk-group-btn"');
    expect(ungroupedHtml).not.toContain('data-testid="bulk-ungroup-btn"');

    const { components: grouped } = applyGroupComponents(
      ungrouped,
      ['c1', 'c2'],
      'Hydraulic Unit',
      'grp_unit'
    );
    const groupedHtml = renderToStaticMarkup(
      React.createElement(CircuitCanvas, {
        components: grouped,
        connections: [],
        selectedCompId: 'c1',
        selectedCompIds: ['c1', 'c2'],
        selectedConnId: null,
        activeTool: 'select',
        activeSymbolId: null,
        simSnapshot: null,
        simRunning: false,
        zoom: 1,
        pan: { x: 0, y: 0 },
        svgRef: { current: null },
        onZoomChange: noop,
        onPanChange: noop,
        onCursorMove: noop,
        onSelectComp: noop,
        onSelectConn: noop,
        onPlaceSymbol: noop,
        onMoveCompLive: noop,
        onCommitMove: noop,
        onResizeCompLive: noop,
        onCommitResize: noop,
        onCreateWire: noop,
        onDeleteComp: noop,
        onDeleteConn: noop,
        onToggleActuation: noop,
        onGroupComps: noop,
        onUngroupComps: noop,
      })
    );
    expect(groupedHtml).toContain('data-testid="component-group-grp_unit"');
    expect(groupedHtml).toContain('Hydraulic Unit');
    expect(groupedHtml).toContain('2 parts');
    expect(groupedHtml).toContain('data-testid="component-group-ungroup-grp_unit"');
    expect(groupedHtml).toContain('data-testid="bulk-ungroup-btn"');
    expect(groupedHtml).not.toContain('data-testid="bulk-group-btn"');
  });
});
