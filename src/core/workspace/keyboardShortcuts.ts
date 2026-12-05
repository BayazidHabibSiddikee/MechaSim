export type ShortcutActionId =
  | 'tool_select'
  | 'tool_wire'
  | 'tool_place'
  | 'tool_toggle'
  | 'tool_delete'
  | 'tool_annotate'
  | 'sim_toggle'
  | 'sim_step'
  | 'sim_reset'
  | 'open_shortcuts'
  | 'rotate_cw'
  | 'duplicate_sel'
  | 'select_all'
  | 'delete_sel'
  | 'undo'
  | 'redo'
  | 'save_circuit'
  | 'fit_view'
  | 'toggle_grid_snap'
  | 'toggle_pin_labels'
  | 'toggle_heat_map'
  | 'group_comps'
  | 'ungroup_comps'
  | 'print_circuit';

export type KeybindingMap = Record<ShortcutActionId, string>;

export type ShortcutGroupTitle = 'Quick Workflow' | 'Modes & Simulation' | 'Editing & View';

export interface ShortcutCheatsheetEntry {
  id: string;
  actionId?: ShortcutActionId;
  group: ShortcutGroupTitle;
  label: string;
  description: string;
  fixedKey?: string;
  customizable: boolean;
}

export const DEFAULT_KEYBINDINGS: KeybindingMap = {
  tool_select: 'v',
  tool_wire: 'w',
  tool_place: 'p',
  tool_toggle: 'a',
  tool_delete: 'x',
  tool_annotate: 't',
  sim_toggle: 'f5',
  sim_step: 'f6',
  sim_reset: 'f7',
  open_shortcuts: 'f1',
  rotate_cw: 'r',
  duplicate_sel: 'ctrl+d',
  select_all: 'ctrl+a',
  delete_sel: 'delete',
  undo: 'ctrl+z',
  redo: 'ctrl+y',
  save_circuit: 'ctrl+s',
  fit_view: 'ctrl+0',
  toggle_grid_snap: 'g',
  toggle_pin_labels: 'l',
  toggle_heat_map: 'h',
  group_comps: 'ctrl+g',
  ungroup_comps: 'ctrl+shift+g',
  print_circuit: 'ctrl+p',
};

export const SHORTCUT_CHEATSHEET_ENTRIES: ShortcutCheatsheetEntry[] = [
  // Quick Workflow (fixed pointer/canvas gestures)
  {
    id: 'gesture_drag_port',
    group: 'Quick Workflow',
    label: 'Drag From Port',
    description: 'Connect hoses or wires directly in Select mode',
    fixedKey: 'Drag From Port',
    customizable: false,
  },
  {
    id: 'gesture_dblclick_valve',
    group: 'Quick Workflow',
    label: 'Double-Click Valve',
    description: 'Actuate or release any directional valve or switch',
    fixedKey: 'Double-Click Valve',
    customizable: false,
  },
  {
    id: 'gesture_drag_library',
    group: 'Quick Workflow',
    label: 'Drag Part → Canvas',
    description: 'Drag any component from the library directly onto the grid',
    fixedKey: 'Drag Part → Canvas',
    customizable: false,
  },
  {
    id: 'gesture_esc',
    group: 'Quick Workflow',
    label: 'Cancel / Clear',
    description: 'Cancel placement / wiring, close modal, or clear selection',
    fixedKey: 'Esc',
    customizable: false,
  },

  // Modes & Simulation
  {
    id: 'action_tool_select',
    actionId: 'tool_select',
    group: 'Modes & Simulation',
    label: 'Select Mode',
    description: 'Select / Move / Wire from ports',
    customizable: true,
  },
  {
    id: 'action_tool_wire',
    actionId: 'tool_wire',
    group: 'Modes & Simulation',
    label: 'Wire Mode',
    description: 'Wire mode (click port to port)',
    customizable: true,
  },
  {
    id: 'action_tool_place',
    actionId: 'tool_place',
    group: 'Modes & Simulation',
    label: 'Place Mode',
    description: 'Place active symbol onto canvas',
    customizable: true,
  },
  {
    id: 'action_tool_toggle',
    actionId: 'tool_toggle',
    group: 'Modes & Simulation',
    label: 'Actuate Mode',
    description: 'Actuate mode (single-click valves & switches)',
    customizable: true,
  },
  {
    id: 'action_tool_delete',
    actionId: 'tool_delete',
    group: 'Modes & Simulation',
    label: 'Delete Tool',
    description: 'Delete mode (click components or wires to remove)',
    customizable: true,
  },
  {
    id: 'action_tool_annotate',
    actionId: 'tool_annotate',
    group: 'Modes & Simulation',
    label: 'Text Box Mode',
    description: 'Click anywhere on the canvas to insert and edit a text box',
    customizable: true,
  },
  {
    id: 'action_sim_toggle',
    actionId: 'sim_toggle',
    group: 'Modes & Simulation',
    label: 'Start / Pause Simulation',
    description: 'Start / Pause simulation',
    customizable: true,
  },
  {
    id: 'action_sim_step',
    actionId: 'sim_step',
    group: 'Modes & Simulation',
    label: 'Step Physics Frame',
    description: 'Step one physics frame',
    customizable: true,
  },
  {
    id: 'action_sim_reset',
    actionId: 'sim_reset',
    group: 'Modes & Simulation',
    label: 'Reset Simulation',
    description: 'Reset simulation state',
    customizable: true,
  },
  {
    id: 'action_open_shortcuts',
    actionId: 'open_shortcuts',
    group: 'Modes & Simulation',
    label: 'Keyboard Shortcuts',
    description: 'Open / close Keyboard Shortcuts cheatsheet',
    customizable: true,
  },

  // Editing & View
  {
    id: 'gesture_marquee',
    group: 'Editing & View',
    label: 'Marquee Selection',
    description: 'Marquee-select multiple components and wire segments',
    fixedKey: 'Drag Empty Canvas',
    customizable: false,
  },
  {
    id: 'gesture_shift_select',
    group: 'Editing & View',
    label: 'Additive Selection',
    description: 'Add or toggle components & wires in selection',
    fixedKey: 'Shift + Click / Drag',
    customizable: false,
  },
  {
    id: 'action_select_all',
    actionId: 'select_all',
    group: 'Editing & View',
    label: 'Select All',
    description: 'Select all components and wires',
    customizable: true,
  },
  {
    id: 'gesture_context_menu',
    group: 'Editing & View',
    label: 'Context Menu',
    description: 'Open context menu (Rotate 90°, Duplicate, Delete)',
    fixedKey: 'Right-Click Part / Wire',
    customizable: false,
  },
  {
    id: 'gesture_wire_bend',
    group: 'Editing & View',
    label: 'Add Wire Bend Point',
    description: 'Add a manual bend point to route around obstacles (drag handles to adjust)',
    fixedKey: 'Double-Click Wire Segment',
    customizable: false,
  },
  {
    id: 'action_rotate_cw',
    actionId: 'rotate_cw',
    group: 'Editing & View',
    label: 'Rotate 90°',
    description: 'Rotate selected component(s) 90° CW / CCW',
    customizable: true,
  },
  {
    id: 'action_duplicate_sel',
    actionId: 'duplicate_sel',
    group: 'Editing & View',
    label: 'Duplicate Selection',
    description: 'Duplicate selected component(s) and internal wires',
    customizable: true,
  },
  {
    id: 'action_delete_sel',
    actionId: 'delete_sel',
    group: 'Editing & View',
    label: 'Delete Selected',
    description: 'Delete selected components and wires',
    customizable: true,
  },
  {
    id: 'action_undo',
    actionId: 'undo',
    group: 'Editing & View',
    label: 'Undo',
    description: 'Undo last circuit edit',
    customizable: true,
  },
  {
    id: 'action_redo',
    actionId: 'redo',
    group: 'Editing & View',
    label: 'Redo',
    description: 'Redo previously undone edit',
    customizable: true,
  },
  {
    id: 'action_save_circuit',
    actionId: 'save_circuit',
    group: 'Editing & View',
    label: 'Save Circuit',
    description: 'Export / save active schematic file',
    customizable: true,
  },
  {
    id: 'gesture_wheel_zoom',
    group: 'Editing & View',
    label: 'Zoom Viewport',
    description: 'Zoom toward cursor',
    fixedKey: 'Mouse Wheel',
    customizable: false,
  },
  {
    id: 'action_toggle_grid_snap',
    actionId: 'toggle_grid_snap',
    group: 'Editing & View',
    label: 'Toggle Grid Snap',
    description: 'Toggle grid snapping',
    customizable: true,
  },
  {
    id: 'action_toggle_pin_labels',
    actionId: 'toggle_pin_labels',
    group: 'Editing & View',
    label: 'Toggle Pin Labels',
    description: 'Toggle component pin labels (P, T, 1, 2) & component names',
    customizable: true,
  },
  {
    id: 'action_toggle_heat_map',
    actionId: 'toggle_heat_map',
    group: 'Editing & View',
    label: 'Toggle Heat Map',
    description: 'Toggle 2D Heat Map bottleneck overlay',
    customizable: true,
  },
  {
    id: 'action_fit_view',
    actionId: 'fit_view',
    group: 'Editing & View',
    label: 'Fit View',
    description: 'Fit circuit to view',
    customizable: true,
  },
  {
    id: 'action_print_circuit',
    actionId: 'print_circuit',
    group: 'Editing & View',
    label: 'Print Circuit',
    description: 'Open browser print dialog for current circuit view',
    customizable: true,
  },
];

const ACTION_IDS = Object.keys(DEFAULT_KEYBINDINGS) as ShortcutActionId[];

const MODIFIER_ONLY_KEYS = new Set([
  'control',
  'shift',
  'alt',
  'meta',
  'capslock',
  'numlock',
  'scrolllock',
  'escape',
  'tab',
]);

function normalizeKeyToken(rawKey: string): string | null {
  if (!rawKey) return null;
  if (rawKey === ' ') return 'space';
  if (rawKey === '+') return 'plus';
  const trimmed = rawKey.trim().toLowerCase();
  if (!trimmed || MODIFIER_ONLY_KEYS.has(trimmed)) return null;
  if (trimmed === 'del') return 'delete';
  if (trimmed === 'spacebar') return 'space';
  return trimmed;
}

export function normalizeKeybindingString(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const parts = raw
    .split('+')
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean);
  if (parts.length === 0) return null;

  let ctrl = false;
  let alt = false;
  let shift = false;
  let key: string | null = null;

  for (const part of parts) {
    if (part === 'ctrl' || part === 'control' || part === 'cmd' || part === 'meta') {
      ctrl = true;
    } else if (part === 'alt' || part === 'option') {
      alt = true;
    } else if (part === 'shift') {
      shift = true;
    } else {
      const normalized = normalizeKeyToken(part);
      if (!normalized) return null;
      key = normalized;
    }
  }

  if (!key) return null;
  const tokens: string[] = [];
  if (ctrl) tokens.push('ctrl');
  if (alt) tokens.push('alt');
  if (shift) tokens.push('shift');
  tokens.push(key);
  return tokens.join('+');
}

export interface KeyEventLike {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
}

export function normalizeKeyboardEventToBinding(e: KeyEventLike): string | null {
  const key = normalizeKeyToken(e.key);
  if (!key) return null;
  const tokens: string[] = [];
  if (e.ctrlKey || e.metaKey) tokens.push('ctrl');
  if (e.altKey) tokens.push('alt');
  if (e.shiftKey) tokens.push('shift');
  tokens.push(key);
  return tokens.join('+');
}

function formatSingleKeyToken(token: string): string {
  if (token === 'delete') return 'Del';
  if (token === 'backspace') return 'Backspace';
  if (token === 'space') return 'Space';
  if (token === 'plus') return '+';
  if (token === 'enter') return 'Enter';
  if (token === 'arrowup') return '↑';
  if (token === 'arrowdown') return '↓';
  if (token === 'arrowleft') return '←';
  if (token === 'arrowright') return '→';
  if (/^f\d{1,2}$/i.test(token)) return token.toUpperCase();
  if (token.length === 1) return token.toUpperCase();
  return token.charAt(0).toUpperCase() + token.slice(1);
}

export function formatBindingDisplay(binding: string, actionId?: ShortcutActionId): string {
  const normalized = normalizeKeybindingString(binding);
  if (!normalized) return binding;

  if (actionId === 'rotate_cw' && !normalized.includes('+')) {
    const upper = formatSingleKeyToken(normalized);
    return `${upper} / Shift + ${upper}`;
  }
  if (actionId === 'delete_sel' && normalized === 'delete') {
    return 'Del / Backspace';
  }

  const parts = normalized.split('+');
  return parts
    .map((part) => {
      if (part === 'ctrl') return 'Ctrl';
      if (part === 'alt') return 'Alt';
      if (part === 'shift') return 'Shift';
      return formatSingleKeyToken(part);
    })
    .join(' + ');
}

export function formatShortBadge(binding: string): string {
  const normalized = normalizeKeybindingString(binding);
  if (!normalized) return binding;
  return normalized
    .split('+')
    .map((part) => {
      if (part === 'ctrl') return 'Ctrl';
      if (part === 'alt') return 'Alt';
      if (part === 'shift') return 'Shift';
      return formatSingleKeyToken(part);
    })
    .join('+');
}

export function sanitizeKeybindings(raw: unknown): KeybindingMap {
  const next: KeybindingMap = { ...DEFAULT_KEYBINDINGS };
  if (!raw || typeof raw !== 'object') return next;
  const record = raw as Record<string, unknown>;
  for (const id of ACTION_IDS) {
    const candidate = normalizeKeybindingString(record[id]);
    if (candidate) {
      next[id] = candidate;
    }
  }
  return next;
}

export function findConflictingShortcutAction(
  bindings: KeybindingMap,
  targetId: ShortcutActionId,
  candidateBinding: string
): ShortcutActionId | null {
  const normalized = normalizeKeybindingString(candidateBinding);
  if (!normalized) return null;
  for (const id of ACTION_IDS) {
    if (id !== targetId && bindings[id] === normalized) {
      return id;
    }
  }
  return null;
}

export function assignShortcutBinding(
  bindings: KeybindingMap,
  targetId: ShortcutActionId,
  candidateBinding: string,
  allowSwap = false
): { bindings: KeybindingMap; conflictWith: ShortcutActionId | null } {
  const normalized = normalizeKeybindingString(candidateBinding);
  if (!normalized) {
    return { bindings, conflictWith: null };
  }
  const conflict = findConflictingShortcutAction(bindings, targetId, normalized);
  if (conflict && !allowSwap) {
    return { bindings, conflictWith: conflict };
  }
  const next: KeybindingMap = { ...bindings };
  if (conflict && allowSwap) {
    next[conflict] = bindings[targetId];
  }
  next[targetId] = normalized;
  return { bindings: next, conflictWith: null };
}

export function resolveTriggeredShortcut(
  e: KeyEventLike,
  bindings: KeybindingMap
): { actionId: ShortcutActionId; shiftVariant?: boolean } | null {
  const exact = normalizeKeyboardEventToBinding(e);
  if (!exact) return null;

  for (const id of ACTION_IDS) {
    if (bindings[id] === exact) {
      return { actionId: id };
    }
  }

  // Ergonomic Shift+Rotate (CCW) alias when rotate_cw is a plain key
  if (
    !e.ctrlKey &&
    !e.metaKey &&
    !e.altKey &&
    e.shiftKey &&
    !bindings.rotate_cw.includes('+') &&
    normalizeKeyToken(e.key) === bindings.rotate_cw
  ) {
    return { actionId: 'rotate_cw', shiftVariant: true };
  }

  // Ergonomic Backspace alias when delete_sel is default Delete
  if (bindings.delete_sel === 'delete' && exact === 'backspace') {
    return { actionId: 'delete_sel' };
  }

  // Ergonomic single-key F alias when fit_view is default Ctrl+0
  if (bindings.fit_view === 'ctrl+0' && exact === 'f') {
    return { actionId: 'fit_view' };
  }

  return null;
}

export type ShortcutCheatSheetCategory = 'Simulation' | 'Tools' | 'Files';

export const SHORTCUT_CHEATSHEET_CATEGORIES: readonly ShortcutCheatSheetCategory[] = [
  'Simulation',
  'Tools',
  'Files',
] as const;

export interface CategorizedShortcutDefinition {
  actionId: ShortcutActionId;
  category: ShortcutCheatSheetCategory;
  label: string;
  description: string;
  secondaryAlias?: string;
}

export interface CategorizedShortcutItem extends CategorizedShortcutDefinition {
  rawBinding: string;
  defaultBinding: string;
  displayBinding: string;
  shortBadge: string;
  keycaps: string[];
  isCustom: boolean;
  propertyPath: `settings.keybindings.${ShortcutActionId}`;
}

export interface CategorizedShortcutGroup {
  category: ShortcutCheatSheetCategory;
  description: string;
  items: CategorizedShortcutItem[];
}

export interface CategorizedShortcutCheatSheetResult {
  categories: CategorizedShortcutGroup[];
  flatItems: CategorizedShortcutItem[];
  keybindingsObject: KeybindingMap;
  customCount: number;
  totalCount: number;
}

export const CATEGORIZED_SHORTCUT_CATEGORY_DESCRIPTIONS: Record<
  ShortcutCheatSheetCategory,
  string
> = {
  Simulation:
    'Real-time solver execution, single-frame physics stepping, state reset, and thermal/stress overlays.',
  Tools:
    'Interactive schematic CAD tools, component manipulation, grouping, alignment, and viewport controls.',
  Files:
    'Project persistence, circuit file saving, revision history (undo/redo), and workspace shortcut reference.',
};

export const CATEGORIZED_SHORTCUT_DEFINITIONS: readonly CategorizedShortcutDefinition[] = [
  // 1. Simulation
  {
    actionId: 'sim_toggle',
    category: 'Simulation',
    label: 'Start / Pause Simulation',
    description: 'Run or pause real-time multi-domain coupled simulation',
  },
  {
    actionId: 'sim_step',
    category: 'Simulation',
    label: 'Step Physics Frame',
    description: 'Advance solver by one deterministic fixed-timestep frame',
  },
  {
    actionId: 'sim_reset',
    category: 'Simulation',
    label: 'Reset Simulation',
    description: 'Reset all pressures, voltages, actuator strokes, and telemetry',
  },
  {
    actionId: 'toggle_heat_map',
    category: 'Simulation',
    label: 'Toggle Heat Map Overlay',
    description: 'Show or hide live 2D/3D thermal & pressure stress heat map',
  },

  // 2. Tools
  {
    actionId: 'tool_select',
    category: 'Tools',
    label: 'Select / Move Tool',
    description: 'Select, drag, marquee-select, or wire directly from component ports',
  },
  {
    actionId: 'tool_wire',
    category: 'Tools',
    label: 'Wire Routing Tool',
    description: 'Route orthogonal hydraulic hoses, pneumatic lines, or electrical wires',
  },
  {
    actionId: 'tool_place',
    category: 'Tools',
    label: 'Place Component Tool',
    description: 'Place the currently selected catalog symbol onto the schematic',
  },
  {
    actionId: 'tool_toggle',
    category: 'Tools',
    label: 'Actuate / Toggle Tool',
    description: 'Single-click valves, switches, or pushbuttons to actuate',
  },
  {
    actionId: 'tool_delete',
    category: 'Tools',
    label: 'Delete Mode Tool',
    description: 'Click any component or wire segment to remove it from the circuit',
  },
  {
    actionId: 'tool_annotate',
    category: 'Tools',
    label: 'Text Box Annotation Tool',
    description: 'Insert and edit engineering notes and callout labels on the canvas',
  },
  {
    actionId: 'rotate_cw',
    category: 'Tools',
    label: 'Rotate 90° CW / CCW',
    description: 'Rotate selected component(s) 90° clockwise (or Shift for counter-clockwise)',
    secondaryAlias: 'Shift + Key (CCW)',
  },
  {
    actionId: 'duplicate_sel',
    category: 'Tools',
    label: 'Duplicate Selection',
    description: 'Clone selected component(s) and their internal connections',
  },
  {
    actionId: 'select_all',
    category: 'Tools',
    label: 'Select All',
    description: 'Select all components and wires in the active schematic',
  },
  {
    actionId: 'delete_sel',
    category: 'Tools',
    label: 'Delete Selected Items',
    description: 'Remove all currently selected components and wire segments',
    secondaryAlias: 'Backspace',
  },
  {
    actionId: 'group_comps',
    category: 'Tools',
    label: 'Group Selected Components',
    description: 'Bind selected components into a synchronized functional group',
  },
  {
    actionId: 'ungroup_comps',
    category: 'Tools',
    label: 'Ungroup Selected Components',
    description: 'Dissolve component group while keeping individual parts in place',
  },
  {
    actionId: 'toggle_grid_snap',
    category: 'Tools',
    label: 'Toggle Grid Snapping',
    description: 'Enable or disable coordinate snapping to the active CAD grid',
  },
  {
    actionId: 'toggle_pin_labels',
    category: 'Tools',
    label: 'Toggle Component Pin Labels',
    description: 'Show or hide ISO/IEC port designators (P, T, A, B, 1, 2, VCC, GND)',
  },
  {
    actionId: 'fit_view',
    category: 'Tools',
    label: 'Fit Circuit to Viewport',
    description: 'Auto-center and zoom the viewport to frame all schematic components',
    secondaryAlias: 'F',
  },
  {
    actionId: 'print_circuit',
    category: 'Tools',
    label: 'Print',
    description: "Trigger the browser's native print dialog for the current circuit view",
  },

  // 3. Files
  {
    actionId: 'save_circuit',
    category: 'Files',
    label: 'Save / Export Circuit File',
    description: 'Validate and save the active schematic to disk (.ct / .json)',
  },
  {
    actionId: 'undo',
    category: 'Files',
    label: 'Undo Circuit Revision',
    description: 'Revert the most recent schematic or parameter mutation in history',
  },
  {
    actionId: 'redo',
    category: 'Files',
    label: 'Redo Circuit Revision',
    description: 'Re-apply a previously undone schematic or parameter mutation',
  },
  {
    actionId: 'open_shortcuts',
    category: 'Files',
    label: 'Open Keyboard Shortcuts Reference',
    description: 'Toggle the keyboard shortcuts & keybindings reference modal',
  },
];

export function splitBindingKeycaps(binding: string): string[] {
  const normalized = normalizeKeybindingString(binding);
  if (!normalized) return [binding];
  return normalized.split('+').map((part) => {
    if (part === 'ctrl') return 'Ctrl';
    if (part === 'alt') return 'Alt';
    if (part === 'shift') return 'Shift';
    return formatSingleKeyToken(part);
  });
}

export function buildCategorizedShortcutCheatSheet(
  keybindings?: Partial<KeybindingMap> | null
): CategorizedShortcutCheatSheetResult {
  const sanitized = sanitizeKeybindings(keybindings ?? DEFAULT_KEYBINDINGS);

  const flatItems: CategorizedShortcutItem[] = CATEGORIZED_SHORTCUT_DEFINITIONS.map((def) => {
    const rawBinding = sanitized[def.actionId];
    const defaultBinding = DEFAULT_KEYBINDINGS[def.actionId];
    const displayBinding = formatBindingDisplay(rawBinding, def.actionId);
    const shortBadge = formatShortBadge(rawBinding);
    const keycaps = splitBindingKeycaps(rawBinding);
    const isCustom = rawBinding !== defaultBinding;
    return {
      ...def,
      rawBinding,
      defaultBinding,
      displayBinding,
      shortBadge,
      keycaps,
      isCustom,
      propertyPath: `settings.keybindings.${def.actionId}`,
    };
  });

  const categories: CategorizedShortcutGroup[] = SHORTCUT_CHEATSHEET_CATEGORIES.map((category) => ({
    category,
    description: CATEGORIZED_SHORTCUT_CATEGORY_DESCRIPTIONS[category],
    items: flatItems.filter((item) => item.category === category),
  }));

  const customCount = flatItems.filter((item) => item.isCustom).length;

  return {
    categories,
    flatItems,
    keybindingsObject: sanitized,
    customCount,
    totalCount: flatItems.length,
  };
}

export function matchesCategorizedShortcutSearch(
  item: CategorizedShortcutItem,
  rawQuery: string
): boolean {
  const trimmed = rawQuery.trim();
  if (!trimmed) return true;

  const qLower = trimmed.toLowerCase();
  const qCompact = qLower.replace(/\s+/g, '');

  // Normalize query as a key combination if possible (e.g., "Shift + Ctrl + G" -> "ctrl+shift+g", "Del" -> "delete")
  const normalizedQueryBinding = normalizeKeybindingString(trimmed);
  if (normalizedQueryBinding && item.rawBinding.toLowerCase() === normalizedQueryBinding) {
    return true;
  }

  const haystacks = [
    item.label,
    item.description,
    item.actionId,
    item.rawBinding,
    item.defaultBinding,
    item.displayBinding,
    item.shortBadge,
    item.propertyPath,
    item.category,
    item.secondaryAlias ?? '',
    item.keycaps.join('+'),
    item.keycaps.join(' '),
  ].map((s) => s.toLowerCase());

  if (haystacks.some((h) => h.includes(qLower))) {
    return true;
  }

  // Also compare compact forms without spaces (e.g. "ctrl+z" vs "Ctrl + Z", "shiftr" or "ctrl+shift+g")
  const compactHaystacks = haystacks.map((h) => h.replace(/\s+/g, ''));
  if (compactHaystacks.some((h) => h.includes(qCompact))) {
    return true;
  }

  // Support multi-token search across action name + key combination tokens (e.g., "ctrl save", "shift rotate")
  const tokens = qLower
    .split(/[\s+]+/)
    .map((t) => t.trim())
    .filter(Boolean);
  if (tokens.length > 1) {
    const combinedBlob = haystacks.join(' ');
    if (tokens.every((tok) => combinedBlob.includes(tok))) {
      return true;
    }
  }

  return false;
}

export interface FilterCategorizedShortcutsOptions {
  searchQuery?: string;
  category?: 'All' | ShortcutCheatSheetCategory;
}

export interface FilteredCategorizedShortcutCheatSheet {
  categories: CategorizedShortcutGroup[];
  matchedItems: CategorizedShortcutItem[];
  matchedCount: number;
  totalCount: number;
}

export function filterCategorizedShortcutCheatSheet(
  cheatSheet: CategorizedShortcutCheatSheetResult,
  options: FilterCategorizedShortcutsOptions = {}
): FilteredCategorizedShortcutCheatSheet {
  const { searchQuery = '', category = 'All' } = options;

  const categories = cheatSheet.categories
    .filter((group) => category === 'All' || group.category === category)
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => matchesCategorizedShortcutSearch(item, searchQuery)),
    }))
    .filter((group) => group.items.length > 0);

  const matchedItems = categories.flatMap((g) => g.items);

  return {
    categories,
    matchedItems,
    matchedCount: matchedItems.length,
    totalCount: cheatSheet.totalCount,
  };
}


