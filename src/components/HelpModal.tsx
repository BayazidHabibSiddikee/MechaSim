import React, { useEffect } from 'react';
import { X } from 'lucide-react';

interface HelpModalProps {
  open: boolean;
  onClose: () => void;
}

const SHORTCUT_GROUPS: Array<{ title: string; items: Array<[string, string]> }> = [
  {
    title: 'Quick Workflow',
    items: [
      ['Drag From Port', 'Connect hoses or wires directly in Select mode'],
      ['Double-Click Valve', 'Actuate or release any directional valve or switch'],
      ['Drag Part → Canvas', 'Drag any component from the library directly onto the grid'],
      ['Esc', 'Cancel placement / wiring and return to Select'],
    ],
  },
  {
    title: 'Modes & Simulation',
    items: [
      ['V', 'Select / Move / Wire from ports'],
      ['W', 'Wire mode (click port to port)'],
      ['A', 'Actuate mode (single-click valves & switches)'],
      ['F5', 'Start / Pause simulation'],
      ['F6', 'Step one physics frame'],
      ['F7', 'Reset simulation state'],
    ],
  },
  {
    title: 'Editing & View',
    items: [
      ['Drag Empty Canvas', 'Marquee-select multiple components and wire segments'],
      ['Shift + Click / Drag', 'Add or toggle components & wires in selection'],
      ['Ctrl + A', 'Select all components and wires'],
      ['Right-Click Part / Wire', 'Open context menu (Rotate 90°, Duplicate, Delete)'],
      ['R / Shift + R', 'Rotate selected component(s) 90° CW / CCW'],
      ['Ctrl + D', 'Duplicate selected component(s) and internal wires'],
      ['Del / Backspace', 'Delete selected components and wires'],
      ['Ctrl + Z / Y', 'Undo / Redo'],
      ['Mouse Wheel', 'Zoom toward cursor'],
      ['G', 'Toggle grid snapping'],
      ['L', 'Toggle component pin labels (P, T, 1, 2)'],
      ['H', 'Toggle 2D Heat Map bottleneck overlay'],
      ['Ctrl + 0', 'Fit circuit to view'],
    ],
  },
];

export const HelpModal: React.FC<HelpModalProps> = ({ open, onClose }) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-[var(--fs-surface)] border border-[var(--fs-border-strong)] rounded-lg shadow-2xl overflow-hidden text-[var(--fs-text-1)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3.5 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)]">
          <h2 className="text-sm font-semibold text-[var(--fs-text-1)]">
            FluidSim Studio — Controls &amp; Shortcuts
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close help"
            className="text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] p-1 rounded cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 max-h-[75vh] overflow-y-auto">
          {SHORTCUT_GROUPS.map((group) => (
            <div key={group.title}>
              <h3 className="text-xs font-semibold mb-2" style={{ color: 'var(--fs-accent-text)' }}>
                {group.title}
              </h3>
              <div className="divide-y divide-[var(--fs-border)] border-t border-b border-[var(--fs-border)]">
                {group.items.map(([key, desc]) => (
                  <div key={key} className="flex items-center justify-between py-2 text-xs">
                    <span className="text-[var(--fs-text-2)]">{desc}</span>
                    <kbd className="font-mono text-[11px] bg-[var(--fs-input)] border border-[var(--fs-border-strong)] text-[var(--fs-text-1)] px-2 py-0.5 rounded">
                      {key}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
