import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_KEYBINDINGS,
  SHORTCUT_CHEATSHEET_ENTRIES,
  assignShortcutBinding,
  findConflictingShortcutAction,
  formatBindingDisplay,
  formatShortBadge,
  normalizeKeyboardEventToBinding,
  normalizeKeybindingString,
  resolveTriggeredShortcut,
  sanitizeKeybindings,
} from '../core/workspace/keyboardShortcuts';
import {
  createDefaultWorkspaceSettings,
  loadWorkspaceSettings,
  sanitizeWorkspaceSettings,
  saveWorkspaceSettings,
} from '../core/workspace/workspaceSettings';
import { HelpModal } from '../components/HelpModal';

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
      })
    );

    expect(html).toContain('data-testid="keyboard-shortcuts-modal"');
    expect(html).toContain('Keyboard Shortcuts');
    expect(html).toContain('data-testid="shortcut-search-input"');
    expect(html).toContain('data-testid="reset-shortcuts-btn"');
    expect(html).toContain('F1');
    expect(html).toContain('F5');
    expect(html).toContain('Ctrl + Z');
    expect(html).toContain('K / Shift + K');
    expect(html).toContain('Custom');
    expect(html).toContain('data-testid="edit-shortcut-rotate_cw"');
    expect(html).toContain('data-testid="reset-shortcut-rotate_cw"');
    expect(SHORTCUT_CHEATSHEET_ENTRIES.some((e) => e.actionId === 'open_shortcuts')).toBe(true);
  });
});
