import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Keyboard, Pencil, RotateCcw, Search, X } from 'lucide-react';
import {
  DEFAULT_KEYBINDINGS,
  KeybindingMap,
  SHORTCUT_CHEATSHEET_ENTRIES,
  ShortcutActionId,
  ShortcutGroupTitle,
  assignShortcutBinding,
  formatBindingDisplay,
  normalizeKeyboardEventToBinding,
} from '../core/workspace/keyboardShortcuts';

interface HelpModalProps {
  open: boolean;
  onClose: () => void;
  keybindings?: KeybindingMap;
  onUpdateKeybindings?: (next: KeybindingMap) => void;
  onResetKeybindings?: () => void;
  onOpenVisualCheatSheet?: () => void;
}

const GROUPS: ShortcutGroupTitle[] = ['Quick Workflow', 'Modes & Simulation', 'Editing & View'];

export const HelpModal: React.FC<HelpModalProps> = ({
  open,
  onClose,
  keybindings,
  onUpdateKeybindings,
  onResetKeybindings,
  onOpenVisualCheatSheet,
}) => {
  const [localBindings, setLocalBindings] = useState<KeybindingMap>(() => ({
    ...DEFAULT_KEYBINDINGS,
    ...(keybindings ?? {}),
  }));
  const [searchQuery, setSearchQuery] = useState('');
  const [activeGroup, setActiveGroup] = useState<'all' | ShortcutGroupTitle>('all');
  const [listeningActionId, setListeningActionId] = useState<ShortcutActionId | null>(null);
  const [pendingConflict, setPendingConflict] = useState<{
    actionId: ShortcutActionId;
    candidateBinding: string;
    conflictWith: ShortcutActionId;
  } | null>(null);

  useEffect(() => {
    if (keybindings) {
      setLocalBindings(keybindings);
    }
  }, [keybindings]);

  useEffect(() => {
    if (!open) {
      setListeningActionId(null);
      setPendingConflict(null);
      setSearchQuery('');
      setActiveGroup('all');
    }
  }, [open]);

  const activeBindings = keybindings ?? localBindings;

  const commitBindings = (next: KeybindingMap) => {
    setLocalBindings(next);
    onUpdateKeybindings?.(next);
  };

  const hasCustomBindings = useMemo(
    () =>
      (Object.keys(DEFAULT_KEYBINDINGS) as ShortcutActionId[]).some(
        (id) => activeBindings[id] !== DEFAULT_KEYBINDINGS[id]
      ),
    [activeBindings]
  );

  // Capture keydown in capture phase while listening for a new shortcut key, or Esc to close modal
  useEffect(() => {
    if (!open) return;

    if (listeningActionId) {
      const onCaptureKeyDown = (e: KeyboardEvent) => {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();

        if (e.key === 'Escape') {
          setListeningActionId(null);
          setPendingConflict(null);
          return;
        }

        const candidate = normalizeKeyboardEventToBinding(e);
        if (!candidate) return; // Ignore bare Ctrl/Shift/Alt/Meta key presses

        const res = assignShortcutBinding(activeBindings, listeningActionId, candidate, false);
        if (res.conflictWith) {
          setPendingConflict({
            actionId: listeningActionId,
            candidateBinding: candidate,
            conflictWith: res.conflictWith,
          });
          setListeningActionId(null);
          return;
        }

        commitBindings(res.bindings);
        setPendingConflict(null);
        setListeningActionId(null);
      };

      window.addEventListener('keydown', onCaptureKeyDown, { capture: true });
      return () => window.removeEventListener('keydown', onCaptureKeyDown, { capture: true });
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        if (pendingConflict) {
          setPendingConflict(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, listeningActionId, pendingConflict, activeBindings, onClose]);

  const filteredGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return GROUPS.filter((g) => activeGroup === 'all' || g === activeGroup)
      .map((group) => {
        const items = SHORTCUT_CHEATSHEET_ENTRIES.filter((entry) => {
          if (entry.group !== group) return false;
          if (!q) return true;
          const displayKey = entry.actionId
            ? formatBindingDisplay(activeBindings[entry.actionId], entry.actionId)
            : entry.fixedKey ?? '';
          return (
            entry.label.toLowerCase().includes(q) ||
            entry.description.toLowerCase().includes(q) ||
            displayKey.toLowerCase().includes(q)
          );
        });
        return { title: group, items };
      })
      .filter((g) => g.items.length > 0);
  }, [activeGroup, searchQuery, activeBindings]);

  if (!open) return null;

  const conflictTargetEntry = pendingConflict
    ? SHORTCUT_CHEATSHEET_ENTRIES.find((e) => e.actionId === pendingConflict.actionId)
    : null;
  const conflictExistingEntry = pendingConflict
    ? SHORTCUT_CHEATSHEET_ENTRIES.find((e) => e.actionId === pendingConflict.conflictWith)
    : null;

  return (
    <div role="button" tabIndex={0}
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Keyboard Shortcuts"
        data-testid="keyboard-shortcuts-modal"
        className="w-full max-w-2xl bg-[var(--fs-surface)] border border-[var(--fs-border-strong)] rounded-lg shadow-2xl overflow-hidden flex flex-col max-h-[85vh] text-[var(--fs-text-1)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Keyboard className="w-4 h-4 shrink-0" style={{ color: 'var(--fs-accent-text)' }} />
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-[var(--fs-text-1)] leading-tight">
                Keyboard Shortcuts
              </h2>
              <p className="text-[11px] text-[var(--fs-text-3)] truncate">
                MechaSim — From Simulation To Creation · Click Edit on any action to customize
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {onOpenVisualCheatSheet && (
              <button
                type="button"
                data-testid="help-open-visual-cheatsheet-btn"
                onClick={onOpenVisualCheatSheet}
                className="px-2.5 py-1 rounded border border-[var(--fs-accent-border)] bg-[var(--fs-accent-soft)] text-[11px] font-semibold text-[var(--fs-accent-text)] hover:opacity-90 cursor-pointer whitespace-nowrap"
              >
                Visual Cheat Sheet &amp; settings.keybindings
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close help"
              className="text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] p-1 rounded cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Search + Group Filter + Reset Bar */}
        <div className="px-5 py-2.5 bg-[var(--fs-surface-muted)] border-b border-[var(--fs-border)] flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-3.5 h-3.5 text-[var(--fs-text-4)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              data-testid="shortcut-search-input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter shortcuts or keys..."
              aria-label="Filter shortcuts or keys"
              className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded pl-8 pr-3 py-1.5 text-xs text-[var(--fs-text-1)] placeholder:text-[var(--fs-text-4)] focus:outline-none focus:border-[var(--fs-accent)]"
            />
          </div>

          <div className="flex items-center gap-1 bg-[var(--fs-input)] border border-[var(--fs-border)] rounded p-0.5">
            {(['all', ...GROUPS] as const).map((group) => (
              <button
                key={group}
                type="button"
                onClick={() => setActiveGroup(group)}
                className={`px-2 py-1 rounded text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors ${
                  activeGroup === group
                    ? 'bg-[var(--fs-accent)] text-white'
                    : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)]'
                }`}
              >
                {group === 'all' ? 'All' : group}
              </button>
            ))}
          </div>

          <button
            type="button"
            data-testid="reset-shortcuts-btn"
            disabled={!hasCustomBindings}
            onClick={() => {
              setListeningActionId(null);
              setPendingConflict(null);
              commitBindings({ ...DEFAULT_KEYBINDINGS });
              onResetKeybindings?.();
            }}
            className={`flex items-center gap-1 px-2.5 py-1.5 rounded border text-[11px] font-medium whitespace-nowrap transition-colors ${
              hasCustomBindings
                ? 'bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] border-[var(--fs-border-strong)] text-[var(--fs-text-1)] cursor-pointer'
                : 'bg-[var(--fs-surface-alt)] border-[var(--fs-border)] text-[var(--fs-text-4)] opacity-60 cursor-not-allowed'
            }`}
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset Defaults</span>
          </button>
        </div>

        {/* Conflict Banner */}
        {pendingConflict && (
          <div
            data-testid="shortcut-conflict-banner"
            className="mx-5 mt-3 px-3 py-2 rounded border border-amber-500/40 bg-amber-500/10 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0"
          >
            <div className="flex items-center gap-2 text-amber-200 min-w-0">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>
                <kbd className="font-mono px-1.5 py-0.5 rounded bg-[var(--fs-input)] border border-[var(--fs-border-strong)] text-[var(--fs-text-1)]">
                  {formatBindingDisplay(pendingConflict.candidateBinding)}
                </kbd>{' '}
                is already bound to{' '}
                <strong>{conflictExistingEntry?.label ?? pendingConflict.conflictWith}</strong>.
                Swap keys with{' '}
                <strong>{conflictTargetEntry?.label ?? pendingConflict.actionId}</strong>?
              </span>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                data-testid="confirm-swap-shortcut-btn"
                onClick={() => {
                  const swapped = assignShortcutBinding(
                    activeBindings,
                    pendingConflict.actionId,
                    pendingConflict.candidateBinding,
                    true
                  );
                  commitBindings(swapped.bindings);
                  setPendingConflict(null);
                }}
                className="px-2.5 py-1 rounded text-[11px] font-medium bg-[var(--fs-accent)] hover:bg-[var(--fs-accent-hover)] text-white cursor-pointer"
              >
                Swap Keys
              </button>
              <button
                type="button"
                onClick={() => setPendingConflict(null)}
                className="px-2 py-1 rounded text-[11px] text-[var(--fs-text-2)] hover:bg-[var(--fs-elevated)] cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {/* Cheatsheet Groups */}
        <div className="p-5 space-y-5 flex-1 overflow-y-auto">
          {filteredGroups.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--fs-text-3)]">
              No shortcuts match &ldquo;{searchQuery}&rdquo;.
            </div>
          ) : (
            filteredGroups.map((group) => (
              <div key={group.title}>
                <h3 className="text-xs font-semibold mb-2" style={{ color: 'var(--fs-accent-text)' }}>
                  {group.title}
                </h3>
                <div className="divide-y divide-[var(--fs-border)] border-t border-b border-[var(--fs-border)]">
                  {group.items.map((entry) => {
                    const actionId = entry.actionId;
                    const currentBinding = actionId ? activeBindings[actionId] : undefined;
                    const isListening = Boolean(actionId && listeningActionId === actionId);
                    const isModified = Boolean(
                      actionId &&
                        currentBinding &&
                        currentBinding !== DEFAULT_KEYBINDINGS[actionId]
                    );
                    const displayKey = actionId && currentBinding
                      ? formatBindingDisplay(currentBinding, actionId)
                      : entry.fixedKey ?? '';

                    return (
                      <div
                        key={entry.id}
                        data-testid={actionId ? `shortcut-row-${actionId}` : `shortcut-row-${entry.id}`}
                        className="flex items-center justify-between gap-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-[var(--fs-text-1)]">{entry.label}</span>
                            {isModified && (
                              <span className="text-[10px] font-mono uppercase text-[var(--fs-accent-text)]">
                                Custom
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-[var(--fs-text-3)] truncate">
                            {entry.description}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {isListening ? (
                            <span
                              data-testid="shortcut-capture-prompt"
                              className="font-mono text-[11px] px-2.5 py-0.5 rounded border border-[var(--fs-accent)] bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] animate-pulse"
                            >
                              Press key… (Esc cancels)
                            </span>
                          ) : (
                            <kbd
                              data-testid={
                                actionId ? `shortcut-kbd-${actionId}` : `shortcut-kbd-${entry.id}`
                              }
                              className={`font-mono text-[11px] px-2 py-0.5 rounded border ${
                                isModified
                                  ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent-border)] text-[var(--fs-accent-text)]'
                                  : 'bg-[var(--fs-input)] border-[var(--fs-border-strong)] text-[var(--fs-text-1)]'
                              }`}
                            >
                              {displayKey}
                            </kbd>
                          )}

                          {entry.customizable && actionId && (
                            <>
                              <button
                                type="button"
                                data-testid={`edit-shortcut-${actionId}`}
                                title={
                                  isListening
                                    ? 'Cancel key capture'
                                    : `Customize shortcut for ${entry.label}`
                                }
                                onClick={() => {
                                  setPendingConflict(null);
                                  setListeningActionId((cur) =>
                                    cur === actionId ? null : actionId
                                  );
                                }}
                                className={`p-1 rounded border transition-colors cursor-pointer ${
                                  isListening
                                    ? 'border-[var(--fs-accent)] bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)]'
                                    : 'border-transparent text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)]'
                                }`}
                              >
                                <Pencil className="w-3 h-3" />
                              </button>
                              {isModified && (
                                <button
                                  type="button"
                                  data-testid={`reset-shortcut-${actionId}`}
                                  title={`Reset ${entry.label} to ${formatBindingDisplay(
                                    DEFAULT_KEYBINDINGS[actionId],
                                    actionId
                                  )}`}
                                  onClick={() => {
                                    setPendingConflict(null);
                                    setListeningActionId(null);
                                    commitBindings({
                                      ...activeBindings,
                                      [actionId]: DEFAULT_KEYBINDINGS[actionId],
                                    });
                                  }}
                                  className="p-1 rounded text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
