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
      ['Click Part + Grid', 'Place a part (hold Shift to place multiple)'],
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
      ['R', 'Rotate selected component 90°'],
      ['Ctrl + D', 'Duplicate selected component'],
      ['Del / Backspace', 'Delete selected item'],
      ['Ctrl + Z / Y', 'Undo / Redo'],
      ['Mouse Wheel', 'Zoom toward cursor'],
      ['Middle / Right / Space Drag', 'Pan canvas'],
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
      className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-[#1B1F26] border border-[#2E3542] rounded-lg shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#2B313C]">
          <h2 className="text-sm font-semibold text-slate-100">
            FluidSim Studio — Controls &amp; Shortcuts
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close help"
            className="text-slate-400 hover:text-white p-1 rounded cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 max-h-[75vh] overflow-y-auto">
          {SHORTCUT_GROUPS.map((group) => (
            <div key={group.title}>
              <h3 className="text-xs font-semibold text-sky-400 mb-2">{group.title}</h3>
              <div className="divide-y divide-[#252B36] border-t border-b border-[#252B36]">
                {group.items.map(([key, desc]) => (
                  <div key={key} className="flex items-center justify-between py-2 text-xs">
                    <span className="text-slate-300">{desc}</span>
                    <kbd className="font-mono text-[11px] bg-[#13161C] border border-[#2E3542] text-slate-200 px-2 py-0.5 rounded">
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
