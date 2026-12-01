import React, { useEffect } from 'react';
import { BookOpen, Cpu, Layers, Sparkles, X } from 'lucide-react';

interface OriginStoryModalProps {
  open: boolean;
  onClose: () => void;
}

export const OriginStoryModal: React.FC<OriginStoryModalProps> = ({ open, onClose }) => {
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
    <div role=\"button\" tabIndex={0}
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div role=\"button\" tabIndex={0}
        role="dialog"
        aria-modal="true"
        aria-label="Origin Story — FluidSim Studio"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl max-h-[86vh] flex flex-col bg-[var(--fs-surface)] border border-[var(--fs-border-strong)] rounded-lg shadow-2xl overflow-hidden text-[var(--fs-text-1)]"
      >
        {/* Header */}
        <header className="shrink-0 flex items-center justify-between px-5 py-3.5 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)]">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-md bg-[var(--fs-accent-soft)] border border-[var(--fs-accent-border)] flex items-center justify-center shrink-0">
              <BookOpen className="w-4 h-4 text-[var(--fs-accent-text)]" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-[var(--fs-text-1)] truncate">
                Origin Story — Why FluidSim Studio Was Built
              </h2>
              <p className="text-[11px] text-[var(--fs-text-3)] truncate">
                From bridging the Linux fluid-simulation gap to unified electronics, microcontrollers &amp; 3D
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close origin story"
            className="text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] p-1.5 rounded cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </header>

        {/* Story Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          <div className="space-y-3">
            <h3 className="text-xl font-bold tracking-tight text-[var(--fs-text-1)]">
              Bridging Linux, Embedded Electronics, and Real-World 3D Mechanics
            </h3>
            <p className="text-sm leading-relaxed text-[var(--fs-text-2)]">
              Working with industrial hydraulics and pneumatics on <strong className="text-[var(--fs-text-1)]">Linux</strong> comes with an immediate obstacle: traditional fluid simulation packages are locked to Windows, forcing engineers and students into virtual machines or compatibility workarounds just to draw and test basic cylinder circuits.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="p-4 rounded-lg bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-mono font-bold text-[var(--fs-accent-text)]">
                <Layers className="w-3.5 h-3.5 shrink-0" />
                <span>01 · THE LINUX GAP</span>
              </div>
              <h4 className="text-sm font-semibold text-[var(--fs-text-1)]">
                Built for Linux First
              </h4>
              <p className="text-xs text-[var(--fs-text-3)] leading-relaxed">
                FluidSim Studio began as a clean, browser- and desktop-ready simulator so Linux users could finally design ISO 1219 hydraulic and pneumatic circuits natively with zero legacy OS lock-in.
              </p>
            </div>

            <div className="p-4 rounded-lg bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-mono font-bold text-[var(--fs-accent-text)]">
                <Cpu className="w-3.5 h-3.5 shrink-0" />
                <span>02 · EMBEDDED EVOLUTION</span>
              </div>
              <h4 className="text-sm font-semibold text-[var(--fs-text-1)]">
                Microcontrollers &amp; Electronics
              </h4>
              <p className="text-xs text-[var(--fs-text-3)] leading-relaxed">
                Fluid simulators felt incomplete without electronics and code. Real machines connect pumps and valves to relays, sensors, PLCs, and microcontrollers (ATmega, ESP32, STM32)—so everything was unified under one solver.
              </p>
            </div>

            <div className="p-4 rounded-lg bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] space-y-2">
              <div className="flex items-center gap-1.5 text-[11px] font-mono font-bold text-[var(--fs-accent-text)]">
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span>03 · 3D REALITY</span>
              </div>
              <h4 className="text-sm font-semibold text-[var(--fs-text-1)]">
                Closing the Gap With 3D
              </h4>
              <p className="text-xs text-[var(--fs-text-3)] leading-relaxed">
                Without 3D, you never truly see what a schematic looks like in physical space. Synchronizing a live 3D Digital Twin with 2D wiring turns abstract diagrams into tangible moving hardware before you build it.
              </p>
            </div>
          </div>

          <div className="p-4 rounded-lg bg-[var(--fs-accent-soft)] border border-[var(--fs-accent-border)] space-y-1.5">
            <h4 className="text-xs font-semibold text-[var(--fs-accent-text)]">
              Software Functions, Real-World Insight
            </h4>
            <p className="text-xs sm:text-[13px] text-[var(--fs-text-1)] leading-relaxed">
              At the end of the day, these solvers, curves, and animations are all mathematical functions running in software—yet together they still faithfully show what a real system can do before you ever wire a benchtop prototype.
            </p>
          </div>
        </div>

        {/* Footer */}
        <footer className="shrink-0 flex items-center justify-between px-5 py-3 bg-[var(--fs-surface-alt)] border-t border-[var(--fs-border)] text-xs">
          <span className="text-[var(--fs-text-3)] font-mono text-[11px]">
            FluidSim Studio · Cross-Platform Mechatronics Simulator
          </span>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded bg-[var(--fs-accent)] text-white font-medium hover:bg-[var(--fs-accent-hover)] cursor-pointer transition-colors"
          >
            Close
          </button>
        </footer>
      </div>
    </div>
  );
};
