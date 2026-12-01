import React, { useEffect } from 'react';
import { CheckCircle2, Clock3, Cpu, Layers, ShieldCheck, Workflow, X, Zap } from 'lucide-react';

interface AutomationRoadmapModalProps {
  open: boolean;
  onClose: () => void;
  onSelectSymbol?: (symbolId: string) => void;
}

interface RoadmapItem {
  name: string;
  spec: string;
  status: 'integrated' | 'queued';
  symbolId?: string;
}

interface AutomationTier {
  tier: string;
  subtitle: string;
  Icon: React.ComponentType<{ className?: string }>;
  items: RoadmapItem[];
}

const AUTOMATION_TIERS: AutomationTier[] = [
  {
    tier: 'Level 1 — Field Instrumentation & Actuators',
    subtitle: 'Sensors, electro-hydraulic/pneumatic valves, solenoids, rotary encoders & field probes',
    Icon: Zap,
    items: [
      { name: 'Inductive / Capacitive / Optical / Laser Sensors', spec: 'PNP/NPN NO/NC · Sn & hysteresis', status: 'integrated', symbolId: 'inductive_sensor' },
      { name: 'Digital Voltmeter, Ammeter, Multimeter & Wattmeter', spec: '10 MΩ / 0.05 Ω shunt / P=V·I', status: 'integrated', symbolId: 'multimeter' },
      { name: 'Linear Cylinders, Hydraulic & Pneumatic Motors', spec: 'Configurable efficiency η (%) & loads', status: 'integrated', symbolId: 'cylinder_double' },
      { name: '4–20 mA / HART Smart Pressure & Flow Transmitters', spec: 'Analog current loop + scaling', status: 'queued' },
      { name: 'IO-Link Master Hub (8-Port M12)', spec: 'Cyclic process data + device IDs', status: 'queued' },
    ],
  },
  {
    tier: 'Level 2 — AC/DC Power, Passives & Smart Drives',
    subtitle: 'Single/3-phase mains, passives, rectification, VFDs, buck/boost & solid-state switching',
    Icon: Layers,
    items: [
      { name: '1-Phase AC & 3-Phase 400V Balanced Supplies', spec: 'Sine/Square/Triangle · 120° phase', status: 'integrated', symbolId: 'three_phase_source' },
      { name: 'Resistors, Potentiometer, Capacitor, Inductor & Diode/Bridge', spec: 'Norton RC/RL integration & Graetz bridge', status: 'integrated', symbolId: 'bridge_rectifier' },
      { name: 'VFD Variable Frequency Drive, Buck Regulator & SSR', spec: 'V/f frequency control + thermal/η losses', status: 'integrated', symbolId: 'vfd_drive' },
      { name: 'Closed-Loop Servo & Stepper Drive (Pulse/Dir)', spec: 'PID position/velocity loop + encoder', status: 'queued' },
      { name: '3-Phase Soft Starter & Regenerative Braking Chopper', spec: 'Ramp-up torque limiter + DC bus dump', status: 'queued' },
    ],
  },
  {
    tier: 'Level 3 — Control, Safety & Embedded Edge',
    subtitle: 'PLC ladder scan engine, safety interlocks, MCB protection & MCU hardware bridges',
    Icon: Cpu,
    items: [
      { name: 'Compact 8I/8O PLC + IEC Ladder Editor & Timing Diagram', spec: 'TON/CTU/Rung scan + I/O mapping', status: 'integrated', symbolId: 'plc_8i8o' },
      { name: 'ESP32, STM32, Arduino & Raspberry Pi Pico MCUs', spec: '3.3V/5V GPIO + 2-Ch Opto-Relay', status: 'integrated', symbolId: 'esp32_devkit' },
      { name: 'Resettable Thermal-Magnetic MCB & Fuse Protection', spec: 'Auto-trip fault clearing & reset', status: 'integrated', symbolId: 'circuit_breaker' },
      { name: 'Dual-Channel Safety Relay & Light Curtain (SIL 3 / PLe)', spec: 'Cross-fault OSSD monitoring + EDM', status: 'queued' },
      { name: 'Hardware PID Process Controller Block', spec: 'Kp/Ki/Kd auto-tune + anti-windup', status: 'queued' },
    ],
  },
  {
    tier: 'Level 4 — Operations, Telemetry & Plant SCADA',
    subtitle: 'High-frequency waveform inspection, SCADA buses & deterministic historian export',
    Icon: Workflow,
    items: [
      { name: '4-Channel Real-Time Oscilloscope (Simulation Scope)', spec: '400 Hz capture · Trigger · RMS/Vpp/Freq', status: 'integrated' },
      { name: 'FluidSIM Displacement-Step & Telemetry CSV Historian', spec: 'Multi-track stroke & pressure recording', status: 'integrated' },
      { name: 'Modbus TCP / OPC-UA / MQTT Industrial Bus Bridge', spec: 'Live tag publish/subscribe to external PLC/HMI', status: 'queued' },
      { name: 'Alarm & Event Historian with ISO Timestamp Audit Log', spec: 'ISA-18.2 priority latching & ack flow', status: 'queued' },
    ],
  },
  {
    tier: 'Level 5 — Autonomous Enterprise & Digital Twin',
    subtitle: 'Closed-loop 3D cyber-physical twin, predictive fault injection & MES orchestration',
    Icon: ShieldCheck,
    items: [
      { name: 'Bidirectional 2D Schematic ↔ Right Inspector ↔ 3D Twin Sync', spec: 'Live transforms, kinematics, LCD & LED rig sync', status: 'integrated' },
      { name: 'Thermal & Efficiency Loss Energy Balance Across Plant', spec: 'Per-device η (%) tracking Input / Useful / Loss W', status: 'integrated' },
      { name: 'Fault-Injection Workbench (Open Wire, Valve Stiction, Drift)', spec: 'Monte Carlo reliability & FMEA scenarios', status: 'queued' },
      { name: 'Predictive Maintenance RUL & Energy OEE Optimizer', spec: 'Wear-rate degradation + cycle-time tuning', status: 'queued' },
    ],
  },
];

export const AutomationRoadmapModal: React.FC<AutomationRoadmapModalProps> = ({
  open,
  onClose,
  onSelectSymbol,
}) => {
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

  const totalItems = AUTOMATION_TIERS.reduce((acc, t) => acc + t.items.length, 0);
  const integratedCount = AUTOMATION_TIERS.reduce(
    (acc, t) => acc + t.items.filter((i) => i.status === 'integrated').length,
    0
  );

  return (
    <div role=\"button\" tabIndex={0}
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div role=\"button\" tabIndex={0}
        className="w-full max-w-3xl bg-[var(--fs-surface)] border border-[var(--fs-border-strong)] rounded-lg shadow-2xl overflow-hidden text-[var(--fs-text-1)] flex flex-col max-h-[85vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-5 py-3.5 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] shrink-0">
          <div>
            <h2 className="text-sm font-semibold text-[var(--fs-text-1)]">
              ISA-95 Level-5 International Automation Architecture &amp; Integration Roadmap
            </h2>
            <p className="text-[11px] text-[var(--fs-text-3)] mt-0.5">
              Incremental module tracker ·{' '}
              <span className="font-mono text-[var(--fs-ok-text)]">{integratedCount}/{totalItems}</span>{' '}
              capabilities integrated in workbench
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close automation roadmap"
            className="text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] p-1.5 rounded cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          {AUTOMATION_TIERS.map((tier) => {
            const TierIcon = tier.Icon;
            const done = tier.items.filter((i) => i.status === 'integrated').length;
            return (
              <section
                key={tier.tier}
                className="rounded-lg border border-[var(--fs-border)] bg-[var(--fs-elevated)] overflow-hidden"
              >
                <div className="px-4 py-2.5 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <TierIcon className="w-4 h-4 text-[var(--fs-accent-text)] shrink-0" />
                    <div className="min-w-0">
                      <h3 className="text-xs font-semibold text-[var(--fs-text-1)] truncate">
                        {tier.tier}
                      </h3>
                      <p className="text-[10.5px] text-[var(--fs-text-3)] truncate">
                        {tier.subtitle}
                      </p>
                    </div>
                  </div>
                  <span className="text-[11px] font-mono tabular-nums px-2 py-0.5 rounded bg-[var(--fs-input)] border border-[var(--fs-border)] text-[var(--fs-text-2)] shrink-0">
                    {done}/{tier.items.length}
                  </span>
                </div>

                <div className="divide-y divide-[var(--fs-border)]">
                  {tier.items.map((item) => {
                    const isDone = item.status === 'integrated';
                    return (
                      <div
                        key={item.name}
                        className="px-4 py-2 flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          {isDone ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-[var(--fs-ok-text)] shrink-0 mt-0.5" />
                          ) : (
                            <Clock3 className="w-3.5 h-3.5 text-[var(--fs-warn-text)] shrink-0 mt-0.5" />
                          )}
                          <div className="min-w-0">
                            <div className="font-medium text-[var(--fs-text-1)]">{item.name}</div>
                            <div className="text-[10.5px] font-mono text-[var(--fs-text-3)]">
                              {item.spec}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {isDone && item.symbolId && onSelectSymbol && (
                            <button
                              type="button"
                              onClick={() => {
                                onSelectSymbol(item.symbolId!);
                                onClose();
                              }}
                              className="px-2 py-0.5 rounded text-[10.5px] font-medium bg-[var(--fs-accent-soft)] border border-[var(--fs-accent-border)] text-[var(--fs-accent-text)] hover:brightness-110 transition cursor-pointer"
                            >
                              Place Part
                            </button>
                          )}
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-mono uppercase border ${
                              isDone
                                ? 'bg-emerald-500/10 border-emerald-500/30 text-[var(--fs-ok-text)]'
                                : 'bg-amber-500/10 border-amber-500/30 text-[var(--fs-warn-text)]'
                            }`}
                          >
                            {isDone ? 'Integrated' : 'Queued Next'}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
};
