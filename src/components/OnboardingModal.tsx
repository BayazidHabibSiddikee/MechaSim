import React, { useEffect, useState } from 'react';
import { Activity, Box, ChevronRight, CircuitBoard, Layers, Play, X, Zap } from 'lucide-react';

const STORAGE_KEY = 'fluidsim_onboarded_v1';

interface OnboardingModalProps {
  onLoadPreset: (id: string) => void;
}

export const OnboardingModal: React.FC<OnboardingModalProps> = ({ onLoadPreset }) => {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!localStorage.getItem(STORAGE_KEY)) {
      setOpen(true);
    }
  }, []);

  const dismiss = () => {
    localStorage.setItem(STORAGE_KEY, '1');
    setOpen(false);
  };

  const loadSample = () => {
    onLoadPreset('hydraulic_basic');
    dismiss();
  };

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-title"
      className="fixed inset-0 z-[999] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
    >
      <div className="relative w-full max-w-lg bg-[var(--fs-surface)] border border-[var(--fs-border-strong)] rounded-2xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--fs-border)]">
          <div className="flex items-center gap-2.5">
            <CircuitBoard className="w-5 h-5 text-[var(--fs-accent-text)]" />
            <div>
              <h1 id="onboarding-title" className="text-base font-bold text-[var(--fs-text-1)] leading-tight">
                Welcome to MechaSim
              </h1>
              <p className="text-[11px] font-medium text-[var(--fs-accent-text)]">
                Simulation to Creation
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close welcome dialog"
            onClick={dismiss}
            className="p-1.5 rounded-md text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="px-6 py-5 space-y-4">
          <p className="text-sm text-[var(--fs-text-2)] leading-relaxed">
            MechaSim is mechatronics simulation software for designing and studying connected hydraulic,
            pneumatic, electrical, control, embedded, and electromechanical systems, with a live 3D Digital Twin.
          </p>

          {/* Quick steps */}
          <div className="space-y-2.5">
            {[
              {
                icon: Layers,
                label: 'Drag a component',
                desc: 'Open the left panel → Symbol Library and drag a pump, cylinder, or valve onto the canvas.',
              },
              {
                icon: Zap,
                label: 'Connect ports with wires',
                desc: 'Click a port on one component, then click a port on another to create a hydraulic or electrical connection.',
              },
              {
                icon: Play,
                label: 'Press F5 to simulate',
                desc: 'The physics engine runs Darcy–Weisbach pressure drop, cylinder dynamics, and electrical branch currents in real time.',
              },
              {
                icon: Box,
                label: 'View in 3D',
                desc: 'Switch to Split or 3D Twin mode to see your circuit as a live parametric 3D digital twin.',
              },
            ].map(({ icon: Icon, label, desc }, i) => (
              <div key={i} className="flex items-start gap-3">
                <div className="w-7 h-7 rounded-lg bg-[var(--fs-accent-soft)] border border-[var(--fs-accent-border)] flex items-center justify-center shrink-0 mt-0.5">
                  <Icon className="w-3.5 h-3.5 text-[var(--fs-accent-text)]" />
                </div>
                <div>
                  <span className="text-xs font-semibold text-[var(--fs-text-1)]">{label}</span>
                  <p className="text-[11px] text-[var(--fs-text-3)] mt-0.5 leading-snug">{desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-[var(--fs-border)] flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={loadSample}
            className="flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] border border-[var(--fs-border-strong)] text-[var(--fs-text-1)] transition-colors cursor-pointer"
          >
            <Activity className="w-3.5 h-3.5 text-[var(--fs-accent-text)]" />
            Load Sample Circuit
          </button>
          <button
            type="button"
            onClick={dismiss}
            className="flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[var(--fs-accent)] hover:bg-[var(--fs-accent-hover)] text-white transition-colors cursor-pointer"
          >
            Get Started
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
