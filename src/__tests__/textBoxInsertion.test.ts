import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { App } from '../App';
import { SymbolLibraryPanel } from '../components/SymbolLibraryPanel';
import { CircuitCanvas } from '../components/CircuitCanvas';
import { PropertiesPanel } from '../components/PropertiesPanel';
import { SymbolGraphic } from '../symbols/renderer';
import { SYMBOL_MAP } from '../symbols/catalog';
import {
  DEFAULT_KEYBINDINGS,
  SHORTCUT_CHEATSHEET_ENTRIES,
  findConflictingShortcutAction,
  resolveTriggeredShortcut,
} from '../core/workspace/keyboardShortcuts';
import { CircuitComponent } from '../types/circuit';

const noop = () => {};

function makeTextBoxComp(overrides: Partial<CircuitComponent> = {}): CircuitComponent {
  return {
    id: 'tb_1',
    type: 'text_label',
    name: 'Text Box 1',
    x: 120,
    y: 80,
    width: 160,
    height: 44,
    rotation: 0,
    properties: {
      text: 'Power Stage\n24 VDC Supply',
      font_size: 14,
      text_color: '#E2E8F0',
      bg_style: 'dark',
      text_align: 'left',
    },
    ...overrides,
  };
}

function installMockWindow() {
  const store = new Map<string, string>();
  (globalThis as unknown as { window?: unknown }).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
      clear: () => store.clear(),
    },
    addEventListener: () => {},
    removeEventListener: () => {},
  };
}

describe('Text Box Insertion & Editing', () => {
  afterEach(() => {
    delete (globalThis as { window?: unknown }).window;
  });

  it('keeps Text Box insertion in the left panel and removes it from the top header bar', () => {
    installMockWindow();
    const appHtml = renderToStaticMarkup(React.createElement(App));
    expect(appHtml).not.toContain('data-testid="header-insert-textbox-btn"');
    expect(appHtml).toContain('data-testid="tool-btn-annotate"');
  });

  it('registers tool_annotate (T) shortcut without conflicts and exposes it in cheatsheet', () => {
    expect(DEFAULT_KEYBINDINGS.tool_annotate).toBe('t');
    expect(findConflictingShortcutAction(DEFAULT_KEYBINDINGS, 'tool_annotate', 't')).toBeNull();
    expect(resolveTriggeredShortcut({ key: 't' }, DEFAULT_KEYBINDINGS)).toEqual({
      actionId: 'tool_annotate',
    });
    expect(
      SHORTCUT_CHEATSHEET_ENTRIES.some((entry) => entry.actionId === 'tool_annotate')
    ).toBe(true);
  });

  it('exposes the Text (annotate) tool and Annotations drawer in SymbolLibraryPanel across domains', () => {
    expect(SYMBOL_MAP.text_label.shortName).toBe('Text Box');

    const masterHtml = renderToStaticMarkup(
      React.createElement(SymbolLibraryPanel, {
        activeTool: 'annotate',
        onSelectTool: noop,
        activeSymbolId: 'pump',
        onSelectSymbol: noop,
        activeDomain: 'all',
      })
    );
    expect(masterHtml).toContain('data-testid="tool-btn-annotate"');
    expect(masterHtml).toContain('Annotations &amp; Text Boxes');
    expect(masterHtml).toContain('Text Box');
    expect(masterHtml).toContain('Sticky Note');

    const elecHtml = renderToStaticMarkup(
      React.createElement(SymbolLibraryPanel, {
        activeTool: 'select',
        onSelectTool: noop,
        activeSymbolId: 'resistor',
        onSelectSymbol: noop,
        activeDomain: 'electrical',
      })
    );
    expect(elecHtml).toContain('Annotations');
    expect(elecHtml).toContain('Text Box');
  });

  it('renders annotate cursor/hint and floating Edit Text action when a text box is selected on CircuitCanvas', () => {
    const tb = makeTextBoxComp();
    const annotateHtml = renderToStaticMarkup(
      React.createElement(CircuitCanvas, {
        components: [tb],
        connections: [],
        selectedCompId: tb.id,
        selectedConnId: null,
        activeTool: 'annotate',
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
        onUpdateProperty: noop,
      })
    );

    expect(annotateHtml).toContain('cursor-text');
    expect(annotateHtml).toContain('Click anywhere on the grid to insert a Text Box');
    expect(annotateHtml).toContain('data-testid="floating-edit-text-btn"');
    expect(annotateHtml).toContain('Edit Text');
  });

  it('renders multi-line text_label with box style and alignment options in SymbolGraphic', () => {
    const lightCentered = renderToStaticMarkup(
      React.createElement(
        'svg',
        null,
        React.createElement(SymbolGraphic, {
          type: 'text_label',
          width: 180,
          height: 60,
          properties: {
            text: 'Line 1\nLine 2',
            font_size: 16,
            text_color: '#0F172A',
            bg_style: 'light',
            text_align: 'center',
          },
        })
      )
    );
    expect(lightCentered).toContain('Line 1\nLine 2');
    expect(lightCentered).toContain('rgba(248, 250, 252, 0.94)');
    expect(lightCentered).toContain('text-align:center');
    expect(lightCentered).toContain('white-space:pre-wrap');

    const transparentBox = renderToStaticMarkup(
      React.createElement(
        'svg',
        null,
        React.createElement(SymbolGraphic, {
          type: 'text_label',
          width: 160,
          height: 44,
          selected: true,
          properties: {
            text: 'Transparent Title',
            bg_style: 'transparent',
            text_align: 'right',
          },
        })
      )
    );
    expect(transparentBox).toContain('fill="transparent"');
    expect(transparentBox).toContain('text-align:right');
  });

  it('renders multiline textarea and styling controls for text_label in PropertiesPanel', () => {
    const tb = makeTextBoxComp();
    const html = renderToStaticMarkup(
      React.createElement(PropertiesPanel, {
        component: tb,
        connection: null,
        simRunning: false,
        onUpdateField: noop,
        onUpdateProperty: noop,
        onUpdateProperties: noop,
        onToggleActuation: noop,
        onRotate: noop,
        onDelete: noop,
      })
    );

    expect(html).toContain('Text Box Content');
    expect(html).toContain('<textarea');
    expect(html).toContain('Power Stage\n24 VDC Supply');
    expect(html).toContain('Font Size (px)');
    expect(html).toContain('Text Color');
    expect(html).toContain('Box Style');
    expect(html).toContain('Alignment');
  });
});
