import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import {
  CATEGORIZED_SHORTCUT_DEFINITIONS,
  DEFAULT_KEYBINDINGS,
  SHORTCUT_CHEATSHEET_CATEGORIES,
  SHORTCUT_CHEATSHEET_ENTRIES,
  assignShortcutBinding,
  buildCategorizedShortcutCheatSheet,
  filterCategorizedShortcutCheatSheet,
  findConflictingShortcutAction,
  formatBindingDisplay,
  formatShortBadge,
  matchesCategorizedShortcutSearch,
  normalizeKeyboardEventToBinding,
  normalizeKeybindingString,
  resolveTriggeredShortcut,
  sanitizeKeybindings,
  splitBindingKeycaps,
} from '../core/workspace/keyboardShortcuts';
import {
  createDefaultWorkspaceSettings,
  loadWorkspaceSettings,
  sanitizeWorkspaceSettings,
  saveWorkspaceSettings,
} from '../core/workspace/workspaceSettings';
import { HelpModal } from '../components/HelpModal';
import { KeyboardShortcutsCheatSheetModal } from '../components/KeyboardShortcutsCheatSheetModal';

function installMockWindowStorage() {
  const store = new Map<string, string>();
  const mockLocalStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    },
    clear: () => store.clear(),
  };
  (globalThis as unknown as { window?: unknown }).window = {
    localStorage: mockLocalStorage,
  };
  return store;
}

describe('Keyboard Shortcuts Cheatsheet & Customization', () => {
  afterEach(() => {
    delete (globalThis as unknown as { window?: unknown }).window;
  });

  it('normalizes keybinding strings and KeyboardEvent-like inputs consistently', () => {
    expect(normalizeKeybindingString('Ctrl+Z')).toBe('ctrl+z');
    expect(normalizeKeybindingString('Shift + Ctrl + R')).toBe('ctrl+shift+r');
    expect(normalizeKeybindingString('F5')).toBe('f5');
    expect(normalizeKeybindingString('Del')).toBe('delete');
    expect(normalizeKeybindingString('Control')).toBeNull();
    expect(normalizeKeybindingString('Escape')).toBeNull();

    expect(
      normalizeKeyboardEventToBinding({ key: 'z', ctrlKey: true, shiftKey: false, altKey: false })
    ).toBe('ctrl+z');
    expect(
      normalizeKeyboardEventToBinding({ key: 'F5', ctrlKey: false, shiftKey: false, altKey: false })
    ).toBe('f5');
    expect(
      normalizeKeyboardEventToBinding({ key: 'Shift', shiftKey: true })
    ).toBeNull();
  });

  it('formats display labels and resolves triggered shortcuts including Shift+Rotate CCW and Delete aliases', () => {
    expect(formatBindingDisplay('ctrl+z', 'undo')).toBe('Ctrl + Z');
    expect(formatBindingDisplay('f5', 'sim_toggle')).toBe('F5');
    expect(formatBindingDisplay('r', 'rotate_cw')).toBe('R / Shift + R');
    expect(formatBindingDisplay('delete', 'delete_sel')).toBe('Del / Backspace');
    expect(formatShortBadge('ctrl+0')).toBe('Ctrl+0');

    expect(resolveTriggeredShortcut({ key: 'F1' }, DEFAULT_KEYBINDINGS)).toEqual({
      actionId: 'open_shortcuts',
    });
    expect(resolveTriggeredShortcut({ key: 'F5' }, DEFAULT_KEYBINDINGS)).toEqual({
      actionId: 'sim_toggle',
    });
    expect(resolveTriggeredShortcut({ key: 'z', ctrlKey: true }, DEFAULT_KEYBINDINGS)).toEqual({
      actionId: 'undo',
    });
    expect(resolveTriggeredShortcut({ key: 'r' }, DEFAULT_KEYBINDINGS)).toEqual({
      actionId: 'rotate_cw',
    });
    expect(resolveTriggeredShortcut({ key: 'R', shiftKey: true }, DEFAULT_KEYBINDINGS)).toEqual({
      actionId: 'rotate_cw',
      shiftVariant: true,
    });
    expect(resolveTriggeredShortcut({ key: 'Backspace' }, DEFAULT_KEYBINDINGS)).toEqual({
      actionId: 'delete_sel',
    });
  });

  it('supports conflict detection, non-conflicting rebind, and two-way key swap', () => {
    expect(findConflictingShortcutAction(DEFAULT_KEYBINDINGS, 'rotate_cw', 'g')).toBe(
      'toggle_grid_snap'
    );
    expect(findConflictingShortcutAction(DEFAULT_KEYBINDINGS, 'rotate_cw', 'k')).toBeNull();

    // Non-conflicting assignment updates immediately
    const freeRes = assignShortcutBinding(DEFAULT_KEYBINDINGS, 'rotate_cw', 'k', false);
    expect(freeRes.conflictWith).toBeNull();
    expect(freeRes.bindings.rotate_cw).toBe('k');
    expect(resolveTriggeredShortcut({ key: 'k' }, freeRes.bindings)).toEqual({
      actionId: 'rotate_cw',
    });
    expect(resolveTriggeredShortcut({ key: 'K', shiftKey: true }, freeRes.bindings)).toEqual({
      actionId: 'rotate_cw',
      shiftVariant: true,
    });
    expect(resolveTriggeredShortcut({ key: 'r' }, freeRes.bindings)).toBeNull();

    // Conflicting assignment without swap preserves bindings and reports conflict
    const conflictRes = assignShortcutBinding(DEFAULT_KEYBINDINGS, 'rotate_cw', 'g', false);
    expect(conflictRes.conflictWith).toBe('toggle_grid_snap');
    expect(conflictRes.bindings.rotate_cw).toBe('r');

    // Swap mode exchanges keys cleanly
    const swapRes = assignShortcutBinding(DEFAULT_KEYBINDINGS, 'rotate_cw', 'g', true);
    expect(swapRes.conflictWith).toBeNull();
    expect(swapRes.bindings.rotate_cw).toBe('g');
    expect(swapRes.bindings.toggle_grid_snap).toBe('r');
  });

  it('sanitizes and persists custom keybindings in WorkspaceSettings', () => {
    installMockWindowStorage();

    const sanitized = sanitizeKeybindings({
      sim_toggle: 'Space',
      rotate_cw: 'Escape', // Invalid/disallowed -> falls back to default 'r'
      undo: 'Ctrl+Alt+Z',
    });
    expect(sanitized.sim_toggle).toBe('space');
    expect(sanitized.rotate_cw).toBe('r');
    expect(sanitized.undo).toBe('ctrl+alt+z');

    const defaults = createDefaultWorkspaceSettings();
    saveWorkspaceSettings({
      ...defaults,
      keybindings: {
        ...defaults.keybindings,
        rotate_cw: 'k',
        toggle_pin_labels: 'ctrl+l',
      },
    });
    const loaded = loadWorkspaceSettings();
    expect(loaded.keybindings.rotate_cw).toBe('k');
    expect(loaded.keybindings.toggle_pin_labels).toBe('ctrl+l');

    const wsFallback = sanitizeWorkspaceSettings({ keybindings: null });
    expect(wsFallback.keybindings).toEqual(DEFAULT_KEYBINDINGS);
  });

  it('renders Keyboard Shortcuts modal with all hotkeys, search filter, reset button, and custom badge', () => {
    const customBindings = {
      ...DEFAULT_KEYBINDINGS,
      rotate_cw: 'k',
    };

    const html = renderToStaticMarkup(
      React.createElement(HelpModal, {
        open: true,
        onClose: () => {},
        keybindings: customBindings,
        onUpdateKeybindings: () => {},
        onResetKeybindings: () => {},
        onOpenVisualCheatSheet: () => {},
      })
    );

    expect(html).toContain('data-testid="keyboard-shortcuts-modal"');
    expect(html).toContain('Keyboard Shortcuts');
    expect(html).toContain('data-testid="shortcut-search-input"');
    expect(html).toContain('data-testid="reset-shortcuts-btn"');
    expect(html).toContain('data-testid="help-open-visual-cheatsheet-btn"');
    expect(html).toContain('F1');
    expect(html).toContain('F5');
    expect(html).toContain('Ctrl + Z');
    expect(html).toContain('K / Shift + K');
    expect(html).toContain('Custom');
    expect(html).toContain('data-testid="edit-shortcut-rotate_cw"');
    expect(html).toContain('data-testid="reset-shortcut-rotate_cw"');
    expect(SHORTCUT_CHEATSHEET_ENTRIES.some((e) => e.actionId === 'open_shortcuts')).toBe(true);
  });

  it('groups all settings.keybindings shortcuts into Simulation, Tools, and Files categories', () => {
    expect(SHORTCUT_CHEATSHEET_CATEGORIES).toEqual(['Simulation', 'Tools', 'Files']);
    expect(CATEGORIZED_SHORTCUT_DEFINITIONS.length).toBe(Object.keys(DEFAULT_KEYBINDINGS).length);

    const customBindings = {
      ...DEFAULT_KEYBINDINGS,
      sim_toggle: 'space',
      save_circuit: 'ctrl+alt+s',
    };
    const cheatSheet = buildCategorizedShortcutCheatSheet(customBindings);
    expect(cheatSheet.totalCount).toBe(24);
    expect(cheatSheet.customCount).toBe(2);
    expect(cheatSheet.keybindingsObject.sim_toggle).toBe('space');
    expect(cheatSheet.keybindingsObject.save_circuit).toBe('ctrl+alt+s');
    expect(cheatSheet.keybindingsObject.print_circuit).toBe('ctrl+p');
    expect(cheatSheet.categories.map((g) => g.category)).toEqual(['Simulation', 'Tools', 'Files']);

    const simGroup = cheatSheet.categories.find((g) => g.category === 'Simulation')!;
    const toolsGroup = cheatSheet.categories.find((g) => g.category === 'Tools')!;
    const filesGroup = cheatSheet.categories.find((g) => g.category === 'Files')!;

    expect(simGroup.items.map((i) => i.actionId)).toEqual([
      'sim_toggle',
      'sim_step',
      'sim_reset',
      'toggle_heat_map',
    ]);
    expect(toolsGroup.items.length).toBe(16);
    expect(toolsGroup.items.some((i) => i.actionId === 'print_circuit' && i.rawBinding === 'ctrl+p')).toBe(true);
    expect(filesGroup.items.map((i) => i.actionId)).toEqual([
      'save_circuit',
      'undo',
      'redo',
      'open_shortcuts',
    ]);

    expect(resolveTriggeredShortcut({ key: 'p', ctrlKey: true }, DEFAULT_KEYBINDINGS)).toEqual({
      actionId: 'print_circuit',
    });

    expect(splitBindingKeycaps('ctrl+shift+g')).toEqual(['Ctrl', 'Shift', 'G']);
    expect(splitBindingKeycaps('r')).toEqual(['R']);
  });

  it('renders KeyboardShortcutsCheatSheetModal with Simulation, Tools, and Files groups and settings.keybindings JSON object inspector', () => {
    const customBindings = {
      ...DEFAULT_KEYBINDINGS,
      sim_toggle: 'space',
      rotate_cw: 'k',
    };

    const html = renderToStaticMarkup(
      React.createElement(KeyboardShortcutsCheatSheetModal, {
        open: true,
        onClose: () => {},
        keybindings: customBindings,
        onResetKeybindings: () => {},
        onOpenCustomizeModal: () => {},
      })
    );

    expect(html).toContain('data-testid="keyboard-cheatsheet-modal"');
    expect(html).toContain('Keyboard Shortcuts Cheat Sheet');
    expect(html).toContain('data-testid="cheatsheet-search-input"');
    expect(html).toContain('data-testid="cheatsheet-search-match-count"');
    expect(html).toContain('data-testid="cheatsheet-category-simulation"');
    expect(html).toContain('data-testid="cheatsheet-category-tools"');
    expect(html).toContain('data-testid="cheatsheet-category-files"');
    expect(html).toContain('data-testid="cheatsheet-keybindings-inspector"');
    expect(html).toContain('data-testid="cheatsheet-keybindings-json"');
    expect(html).toContain('settings.keybindings.sim_toggle');
    expect(html).toContain('settings.keybindings.print_circuit');
    expect(html).toContain('data-testid="cheatsheet-card-print_circuit"');
    expect(html).toContain('settings.keybindings.save_circuit');
    expect(html).toContain('&quot;sim_toggle&quot;: &quot;space&quot;');
    expect(html).toContain('&quot;rotate_cw&quot;: &quot;k&quot;');
  });

  it('filters categorized shortcuts by action name and key combination in KeyboardShortcutsCheatSheetModal', () => {
    const cheatSheet = buildCategorizedShortcutCheatSheet(DEFAULT_KEYBINDINGS);

    // Filter by action name ("Rotate")
    const byActionName = filterCategorizedShortcutCheatSheet(cheatSheet, {
      searchQuery: 'Rotate',
    });
    expect(byActionName.matchedCount).toBe(1);
    expect(byActionName.matchedItems[0].actionId).toBe('rotate_cw');

    // Filter by normalized key combination ("Shift + Ctrl + G" -> matches ctrl+shift+g)
    const byChord = filterCategorizedShortcutCheatSheet(cheatSheet, {
      searchQuery: 'Shift + Ctrl + G',
    });
    expect(byChord.matchedCount).toBe(1);
    expect(byChord.matchedItems[0].actionId).toBe('ungroup_comps');

    // Filter by formatted key combination ("Ctrl + Z")
    const byUndoKey = filterCategorizedShortcutCheatSheet(cheatSheet, {
      searchQuery: 'Ctrl + Z',
    });
    expect(byUndoKey.matchedItems.map((i) => i.actionId)).toContain('undo');

    // Filter by secondary alias ("Backspace")
    const byAlias = filterCategorizedShortcutCheatSheet(cheatSheet, {
      searchQuery: 'Backspace',
    });
    expect(byAlias.matchedCount).toBe(1);
    expect(byAlias.matchedItems[0].actionId).toBe('delete_sel');

    // Verify SSR rendering with an active key combination filter ("Ctrl+S")
    const filteredHtml = renderToStaticMarkup(
      React.createElement(KeyboardShortcutsCheatSheetModal, {
        open: true,
        onClose: () => {},
        keybindings: DEFAULT_KEYBINDINGS,
        initialSearchQuery: 'Ctrl+S',
      })
    );
    expect(filteredHtml).toContain('data-testid="cheatsheet-search-clear-btn"');
    expect(filteredHtml).toContain('data-testid="cheatsheet-card-save_circuit"');
    expect(filteredHtml).not.toContain('data-testid="cheatsheet-card-sim_toggle"');

    // Verify SSR rendering when no shortcuts match the search query
    const emptyHtml = renderToStaticMarkup(
      React.createElement(KeyboardShortcutsCheatSheetModal, {
        open: true,
        onClose: () => {},
        keybindings: DEFAULT_KEYBINDINGS,
        initialSearchQuery: 'NonExistentKeychord999',
      })
    );
    expect(emptyHtml).toContain('data-testid="cheatsheet-empty-state"');
    expect(emptyHtml).toContain('data-testid="cheatsheet-empty-reset-btn"');
    expect(
      matchesCategorizedShortcutSearch(cheatSheet.flatItems[0], 'NonExistentKeychord999')
    ).toBe(false);
  });
});


