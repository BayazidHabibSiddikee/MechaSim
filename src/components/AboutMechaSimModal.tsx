import React, { useEffect } from 'react';
import { getAllowedExternalUrl } from '../utils/externalUrlPolicy';
import {
  Activity,
  AudioWaveform,
  Box,
  CircuitBoard,
  ExternalLink,
  Gauge,
  Layers,
  Waves,
  X,
  Zap,
} from 'lucide-react';

const MECHASIM_REPOSITORY_URL = getAllowedExternalUrl(
  'https://github.com/BayazidHabibSiddikee/MechaSim'
)!;

interface AboutMechaSimModalProps {
  open: boolean;
  onClose: () => void;
}

const CAPABILITIES = [
  {
    icon: Gauge,
    title: 'Fluid power & mechanics',
    description: 'Hydraulic and pneumatic schematics, component behavior, pressure and flow telemetry, and coupled mechanical motion.',
  },
  {
    icon: CircuitBoard,
    title: 'Electrical & SPICE',
    description: 'Electrical circuit design with supported DC, transient, and AC analysis, waveform inspection, and model-aware checks.',
  },
  {
    icon: AudioWaveform,
    title: 'Power electronics & FFT',
    description: 'Power-converter studies, harmonic spectra, THD measurements, frequency analysis, and time-frequency inspection.',
  },
  {
    icon: Layers,
    title: 'PLC & automation',
    description: 'Ladder-logic editing, scan-cycle execution, I/O mapping, watch tools, and control-system experiments.',
  },
  {
    icon: Zap,
    title: 'PCB & ECAD',
    description: 'Schematic and board workflows, footprint mapping, routing and DRC diagnostics, with fabrication export checks.',
  },
  {
    icon: Box,
    title: '3D twin & hardware lab',
    description: 'A synchronized 3D view, MCU-oriented workflows, and tools for exploring how simulated systems connect to hardware.',
  },
];

export const AboutMechaSimModal: React.FC<AboutMechaSimModalProps> = ({ open, onClose }) => {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="about-mechasim-title"
        data-testid="about-mechasim-modal"
        onClick={(event) => event.stopPropagation()}
        className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] text-[var(--fs-text-1)] shadow-2xl"
      >
        <header className="flex shrink-0 items-center justify-between gap-4 border-b border-[var(--fs-border)] bg-[var(--fs-surface-alt)] px-5 py-4">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[var(--fs-accent-border)] bg-[var(--fs-accent-soft)]">
              <CircuitBoard className="h-5 w-5 text-[var(--fs-accent-text)]" />
            </div>
            <div className="min-w-0">
              <h2 id="about-mechasim-title" className="text-base font-bold tracking-tight">
                MechaSim
              </h2>
              <p className="text-xs text-[var(--fs-text-3)]">- Simulation to Creation</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close About MechaSim"
            className="rounded-md p-2 text-[var(--fs-text-3)] transition-colors hover:bg-[var(--fs-elevated)] hover:text-[var(--fs-text-1)]"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto p-5 sm:p-6">
          <div className="relative overflow-hidden rounded-xl border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-5 sm:p-6">
            <div className="pointer-events-none absolute -right-12 -top-16 h-48 w-48 rounded-full bg-[var(--fs-accent)] opacity-[0.08] blur-3xl" />
            <div className="relative max-w-3xl space-y-3">
              <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-[var(--fs-accent-text)]">
                <Activity className="h-3.5 w-3.5" />
                Mechatronics engineering workbench
              </div>
              <h3 className="text-xl font-bold tracking-tight sm:text-2xl">
                Simulation to Creation
              </h3>
              <p className="text-sm leading-relaxed text-[var(--fs-text-2)]">
                MechaSim is mechatronics simulation software for designing, simulating, and studying
                connected engineering systems. It brings fluid power, electrical analysis,
                automation, embedded workflows, PCB design tools, and 3D visualization together in
                one workbench.
              </p>
              <p className="text-xs leading-relaxed text-[var(--fs-text-3)]">
                Built for students, educators, engineers, and makers who want to move from a
                schematic and a model toward a working prototype.
              </p>
            </div>
          </div>

          <section className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold">One connected engineering workspace</h3>
                <p className="mt-1 text-xs text-[var(--fs-text-3)]">
                  Explore the disciplines supported by the current application.
                </p>
              </div>
              <span className="hidden items-center gap-1 rounded-md border border-[var(--fs-border)] px-2 py-1 text-[10px] font-mono text-[var(--fs-text-3)] sm:inline-flex">
                <Waves className="h-3 w-3" /> MULTI-DOMAIN
              </span>
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
              {CAPABILITIES.map(({ icon: Icon, title, description }) => (
                <article
                  key={title}
                  className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-3.5"
                >
                  <div className="mb-2.5 flex h-8 w-8 items-center justify-center rounded-md bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)]">
                    <Icon className="h-4 w-4" />
                  </div>
                  <h4 className="text-xs font-semibold">{title}</h4>
                  <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--fs-text-3)]">
                    {description}
                  </p>
                </article>
              ))}
            </div>
          </section>

          <aside className="rounded-lg border border-[var(--fs-warn-border)] bg-[var(--fs-warn-soft)] p-3.5">
            <h3 className="text-xs font-semibold text-[var(--fs-warn-text)]">Engineering scope</h3>
            <p className="mt-1.5 text-xs leading-relaxed text-[var(--fs-text-2)]">
              MechaSim is actively evolving. Its solvers and design tools support documented
              subsets of their respective domains and are not certified replacements for every
              commercial simulator or PCB CAD package. Independently validate simulation results,
              physical hardware behavior, and fabrication outputs before safety-critical use or
              manufacturing.
            </p>
          </aside>
        </div>

        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-[var(--fs-border)] bg-[var(--fs-surface-alt)] px-5 py-3">
          <span className="text-[11px] font-mono text-[var(--fs-text-3)]">
            MechaSim - Simulation to Creation
          </span>
          <a
            href={MECHASIM_REPOSITORY_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-md border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] px-3 py-1.5 text-xs font-medium transition-colors hover:bg-[var(--fs-elevated)]"
          >
            Source code <ExternalLink className="h-3.5 w-3.5" />
          </a>
        </footer>
      </section>
    </div>
  );
};
