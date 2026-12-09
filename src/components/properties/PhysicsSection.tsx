import React from 'react';
import { CircuitComponent, ComponentSimState } from '../../types/circuit';
import {
  AC_SOURCE_TYPES,
  CYLINDER_TYPES,
  DIRECTIONAL_VALVE_TYPES,
  DIODE_TYPES,
  INDUSTRIAL_SENSOR_TYPES,
  LIMIT_SWITCH_TYPES,
  MCU_TYPES,
  MOTOR_TYPES,
  PRESSURE_SOURCE_TYPES,
  SEMICONDUCTOR_TYPES,
  SymbolDefinition,
  TIME_DELAY_VALVE_TYPES,
  resolveValveOperators,
} from '../../symbols/catalog';
import {
  EFFICIENCY_BIAS_MAX_PCT,
  EFFICIENCY_BIAS_MIN_PCT,
  EFFICIENCY_TOLERANCE_MAX_PCT,
  adjustEfficiencyBias,
  clampNumber,
} from '../../engine/efficiencySystem';
import {
  computeCapacitiveImpedance,
  computeInductiveImpedance,
  computeTransformerScaling,
} from '../../engine/electricalSolver';
import { CheckboxRow, FieldRow, NumberRow } from './PropertyControls';

export const hasEfficiencyControl = (type: string): boolean =>
  MOTOR_TYPES.has(type) ||
  CYLINDER_TYPES.has(type) ||
  PRESSURE_SOURCE_TYPES.has(type) ||
  AC_SOURCE_TYPES.has(type) ||
  MCU_TYPES.has(type) ||
  INDUSTRIAL_SENSOR_TYPES.has(type) ||
  type === 'dc_supply' ||
  type === 'battery' ||
  type === 'rail_24v' ||
  type === 'current_source' ||
  type === 'buck_converter' ||
  type === 'ssr_module' ||
  type === 'relay_module' ||
  type === 'circuit_breaker' ||
  type === 'lamp' ||
  type === 'led_indicator' ||
  type === 'buzzer' ||
  type === 'speaker_8ohm' ||
  type === 'solenoid' ||
  type === 'relay' ||
  type === 'resistor' ||
  type === 'potentiometer' ||
  type === 'capacitor' ||
  type === 'inductor' ||
  DIODE_TYPES.has(type) ||
  SEMICONDUCTOR_TYPES.has(type) ||
  type === 'dc_motor' ||
  type === 'servo_motor' ||
  type === 'bridge_rectifier' ||
  type === 'transformer';

export const hasPhysicsFields = (type: string): boolean =>
  hasEfficiencyControl(type) ||
  CYLINDER_TYPES.has(type) ||
  DIRECTIONAL_VALVE_TYPES.has(type) ||
  TIME_DELAY_VALVE_TYPES.has(type) ||
  type === 'pressure_switch' ||
  type === 'pilot_check_valve' ||
  type === 'ac_source' ||
  type === 'three_phase_source' ||
  type === 'current_source' ||
  type === 'capacitor' ||
  type === 'cap_electrolytic' ||
  type === 'inductor' ||
  type === 'ideal_diode' ||
  type === 'diode' ||
  type === 'schottky_diode' ||
  type === 'zener_diode' ||
  type === 'transformer' ||
  type === 'lamp' ||
  type === 'led_indicator' ||
  type === 'ssr_module' ||
  type === 'relay_module' ||
  type === 'solenoid' ||
  type === 'relay' ||
  type === 'npn_transistor' ||
  type === 'nmos_fet' ||
  type === 'njfet_transistor' ||
  type === 'igbt_transistor' ||
  type === 'scr_thyristor' ||
  type === 'triac_switch' ||
  type === 'varactor_diode' ||
  type === 'optocoupler' ||
  type === 'dc_motor' ||
  type === 'seven_seg' ||
  type === 'opamp_741' ||
  LIMIT_SWITCH_TYPES.has(type) ||
  INDUSTRIAL_SENSOR_TYPES.has(type);

interface PhysicsSectionProps {
  component: CircuitComponent;
  def?: SymbolDefinition;
  simState?: ComponentSimState;
  onUpdateProperty: (compId: string, key: string, value: number | string | boolean) => void;
  onUpdateProperties: (compId: string, patch: Record<string, number | string | boolean>) => void;
}

export const PhysicsSection: React.FC<PhysicsSectionProps> = ({
  component,
  def,
  simState,
  onUpdateProperty,
  onUpdateProperties,
}) => {
  const props = component.properties;

  return (
    <div className="space-y-2.5">
      {CYLINDER_TYPES.has(component.type) && (() => {
        const boreVal = Number(props.bore ?? 50);
        const rodVal = Number(
          props.rod_diameter ?? props.rodDiameter ?? Math.max(8, Math.round(boreVal * 0.4))
        );
        return (
          <>
            {component.type !== 'plunger_cylinder' && (
              <NumberRow
                label="Rod Diameter (mm)"
                value={rodVal}
                min={6}
                max={Math.max(8, Math.round(boreVal * 0.85))}
                step={2}
                onChange={(v) => onUpdateProperty(component.id, 'rod_diameter', v)}
              />
            )}
            {(component.type === 'cylinder_single' ||
              component.type === 'pneu_cylinder_single' ||
              component.type === 'plunger_cylinder') && (
              <NumberRow
                label="Return Spring k (N/m)"
                value={Number(props.spring_k ?? 1500)}
                min={50}
                max={50000}
                step={100}
                onChange={(v) => onUpdateProperty(component.id, 'spring_k', v)}
              />
            )}
            <NumberRow
              label="Load Mass (kg)"
              value={Number(props.mass ?? 4)}
              min={0.5}
              max={500}
              step={0.5}
              onChange={(v) => onUpdateProperty(component.id, 'mass', v)}
            />
            <NumberRow
              label="External Load Force (N)"
              value={Number(props.load_force ?? 0)}
              min={-50000}
              max={100000}
              step={500}
              onChange={(v) => onUpdateProperty(component.id, 'load_force', v)}
            />
            <NumberRow
              label="Seal Friction (N)"
              value={Number(props.friction ?? 40)}
              min={0}
              max={5000}
              step={5}
              onChange={(v) => onUpdateProperty(component.id, 'friction', v)}
            />
          </>
        );
      })()}

      {DIRECTIONAL_VALVE_TYPES.has(component.type) && (() => {
        const ops = resolveValveOperators(component);
        return (
          <>
            <div className="grid grid-cols-2 gap-2">
              <FieldRow label="Left Operator">
                <select
                  aria-label="Left Operator"
                  value={ops.leftOp}
                  onChange={(e) => onUpdateProperty(component.id, 'left_operator', e.target.value)}
                  className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                >
                  <option value="solenoid">Solenoid Coil</option>
                  <option value="solenoid_pilot">Solenoid + Pilot</option>
                  <option value="pushbutton">Pushbutton (Momentary)</option>
                  <option value="lever">Hand Lever</option>
                  <option value="detent">Lever w/ Detent</option>
                  <option value="pedal">Foot Pedal</option>
                  <option value="roller">Roller Lever Cam</option>
                  <option value="idle_roller">Idle-Return Roller</option>
                  <option value="pilot_fluid">Pneumatic / Fluid Pilot</option>
                  <option value="none">None</option>
                </select>
              </FieldRow>

              <FieldRow label="Right Operator / Return">
                <select
                  aria-label="Right Operator / Return"
                  value={ops.rightOp}
                  onChange={(e) => onUpdateProperty(component.id, 'right_operator', e.target.value)}
                  className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                >
                  <option value="spring">Spring Return</option>
                  <option value="spring_center">Spring Centered</option>
                  <option value="detent">Detent Latch</option>
                  <option value="solenoid">Solenoid Coil</option>
                  <option value="solenoid_pilot">Solenoid + Pilot</option>
                  <option value="pilot_fluid">Pneumatic / Fluid Pilot</option>
                  <option value="pushbutton">Pushbutton</option>
                  <option value="lever">Hand Lever</option>
                  <option value="roller">Roller Lever Cam</option>
                  <option value="idle_roller">Idle-Return Roller</option>
                  <option value="none">None (Bistable Hold)</option>
                </select>
              </FieldRow>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <FieldRow label="Valve Timer Mode">
                <select
                  aria-label="Valve Timer Mode"
                  value={ops.timerMode}
                  onChange={(e) => onUpdateProperty(component.id, 'timer_mode', e.target.value)}
                  className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                >
                  <option value="none">None (Instant)</option>
                  <option value="on_delay">On-Delay (TON)</option>
                  <option value="off_delay">Off-Delay (TOF)</option>
                </select>
              </FieldRow>

              {ops.timerMode !== 'none' && (
                <NumberRow
                  label="Timer Delay (s)"
                  value={ops.timerDelayS}
                  min={0.1}
                  max={60}
                  step={0.1}
                  onChange={(v) => onUpdateProperty(component.id, 'timer_delay_s', v)}
                />
              )}
            </div>
          </>
        );
      })()}

      {TIME_DELAY_VALVE_TYPES.has(component.type) && (() => {
        const isHydTimer = component.type === 'hyd_timer';
        return (
          <NumberRow
            label={isHydTimer ? 'Pilot Threshold X (bar)' : 'Pilot Threshold Z (bar)'}
            value={Number(props.pilot_pressure ?? (isHydTimer ? 15 : 1.5))}
            min={isHydTimer ? 1 : 0.2}
            max={isHydTimer ? 250 : 20}
            step={isHydTimer ? 1 : 0.2}
            onChange={(v) => onUpdateProperty(component.id, 'pilot_pressure', v)}
          />
        );
      })()}

      {component.type === 'pressure_switch' && (
        <NumberRow
          label="Hysteresis (bar)"
          value={Number(props.hysteresis ?? 5)}
          min={0.5}
          max={50}
          step={0.5}
          onChange={(v) => onUpdateProperty(component.id, 'hysteresis', v)}
        />
      )}

      {component.type === 'pilot_check_valve' && (
        <NumberRow
          label="Pilot Pressure (bar)"
          value={Number(props.pilot_pressure ?? 2.0)}
          min={0.2}
          max={50}
          step={0.5}
          onChange={(v) => onUpdateProperty(component.id, 'pilot_pressure', v)}
        />
      )}

      {(component.type === 'ac_source' || component.type === 'three_phase_source') && (() => {
        const acVoltage = Number(props.voltage ?? (component.type === 'three_phase_source' ? 400 : 24));
        const acFreq = Math.max(0.5, Number(props.freq_hz ?? 50));
        const vPeak = acVoltage * Math.SQRT2;
        const periodMs = 1000 / acFreq;
        return (
          <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-[var(--fs-text-3)] bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] rounded px-2 py-1">
            <span>Vpk {vPeak.toFixed(1)} V</span>
            <span>T {periodMs >= 10 ? periodMs.toFixed(1) : periodMs.toFixed(2)} ms</span>
          </div>
        );
      })()}

      {component.type === 'current_source' && (
        <NumberRow
          label="Compliance Voltage (V)"
          value={Number(props.compliance_v ?? 24)}
          min={1}
          max={120}
          step={1}
          onChange={(v) => onUpdateProperty(component.id, 'compliance_v', v)}
        />
      )}

      {component.type === 'capacitor' && (() => {
        const capUf = Number(props.capacitance_uf ?? 1000);
        const esr = Number(props.esr_ohm ?? 0.2);
        const freqVal = Math.max(0, Number(props.frequency ?? 0));
        const effFreq = freqVal > 0 ? freqVal : (simState?.freqHz ?? 0);
        const { xcOhm, impedanceOhm } = computeCapacitiveImpedance(capUf, esr, effFreq);
        return (
          <>
            <NumberRow
              label="ESR (Ω)"
              value={esr}
              min={0.01}
              max={100}
              step={0.1}
              onChange={(v) => onUpdateProperty(component.id, 'esr_ohm', v)}
            />
            <NumberRow
              label="Frequency (Hz) · 0 = Auto/DC"
              value={freqVal}
              min={0}
              max={10000}
              step={1}
              onChange={(v) => onUpdateProperty(component.id, 'frequency', v)}
            />
            <div className="flex flex-wrap gap-1">
              {[0, 50, 60, 400].map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => onUpdateProperty(component.id, 'frequency', f)}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono tabular-nums border transition-colors ${
                    freqVal === f
                      ? 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] border-[var(--fs-accent)]'
                      : 'bg-[var(--fs-surface-alt)] text-[var(--fs-text-3)] border-[var(--fs-border)] hover:text-[var(--fs-text-1)]'
                  }`}
                >
                  {f === 0 ? 'Auto (0)' : `${f} Hz`}
                </button>
              ))}
            </div>
            <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-[var(--fs-text-3)] bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] rounded px-2 py-1">
              <span>{effFreq > 0 ? `Xc ${xcOhm.toFixed(2)} Ω` : 'DC Block (Transient)'}</span>
              <span>
                {effFreq > 0 ? `|Z| ${impedanceOhm.toFixed(2)} Ω @ ${effFreq}Hz` : `ESR ${esr.toFixed(2)} Ω`}
              </span>
            </div>
          </>
        );
      })()}

      {component.type === 'cap_electrolytic' && (
        <NumberRow
          label="ESR (Ω)"
          value={Number(props.esr_ohm ?? 0.2)}
          min={0.01}
          max={50}
          step={0.05}
          onChange={(v) => onUpdateProperty(component.id, 'esr_ohm', v)}
        />
      )}

      {component.type === 'inductor' && (() => {
        const indMh = Number(props.inductance_mh ?? 100);
        const dcr = Number(props.dcr_ohm ?? 2);
        const freqVal = Math.max(0, Number(props.frequency ?? 0));
        const effFreq = freqVal > 0 ? freqVal : (simState?.freqHz ?? 0);
        const { xlOhm, impedanceOhm } = computeInductiveImpedance(indMh, dcr, effFreq);
        return (
          <>
            <NumberRow
              label="Coil DCR (Ω)"
              value={dcr}
              min={0.05}
              max={500}
              step={0.5}
              onChange={(v) => onUpdateProperty(component.id, 'dcr_ohm', v)}
            />
            <NumberRow
              label="Frequency (Hz) · 0 = Auto/DC"
              value={freqVal}
              min={0}
              max={10000}
              step={1}
              onChange={(v) => onUpdateProperty(component.id, 'frequency', v)}
            />
            <div className="flex flex-wrap gap-1">
              {[0, 50, 60, 400, 1000].map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => onUpdateProperty(component.id, 'frequency', f)}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono tabular-nums border transition-colors ${
                    freqVal === f
                      ? 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] border-[var(--fs-accent)]'
                      : 'bg-[var(--fs-surface-alt)] text-[var(--fs-text-3)] border-[var(--fs-border)] hover:text-[var(--fs-text-1)]'
                  }`}
                >
                  {f === 0 ? 'Auto (0)' : f >= 1000 ? `${f / 1000}kHz` : `${f} Hz`}
                </button>
              ))}
            </div>
            <div className="rounded bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] px-2 py-1.5 space-y-0.5 text-[10px] font-mono tabular-nums">
              <div className="flex items-center justify-between text-[var(--fs-text-2)]">
                <span>XL = 2πfL: {xlOhm.toFixed(2)} Ω</span>
                <span>|Z|: {impedanceOhm.toFixed(2)} Ω</span>
              </div>
              <div className="text-[var(--fs-text-4)]">
                {effFreq > 0 ? `AC Impedance Model @ ${effFreq} Hz` : 'DC Transient Model (0 Hz · Z = DCR)'}
              </div>
            </div>
          </>
        );
      })()}

      {component.type === 'ideal_diode' && (
        <div className="rounded bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] px-2 py-1.5 space-y-0.5 text-[10px] font-mono">
          <div className="text-[var(--fs-text-2)] font-semibold">
            Ideal Forward-Bias Logic (Vf = 0.0 V)
          </div>
          <div className="text-[var(--fs-text-4)]">
            Conducts when Va &gt; Vk · Blocks reverse bias (Va ≤ Vk)
          </div>
        </div>
      )}

      {(component.type === 'diode' || component.type === 'schottky_diode' || component.type === 'zener_diode' || component.type === 'led_indicator' || component.type === 'ideal_diode') && (
        <>
          <NumberRow
            label="Forward Drop Vf (V)"
            value={Number(props.vf ?? (component.type === 'schottky_diode' ? 0.3 : component.type === 'led_indicator' ? 2.0 : 0.7))}
            min={component.type === 'zener_diode' ? 0.1 : 0}
            max={30}
            step={0.1}
            onChange={(v) => onUpdateProperty(component.id, 'vf', v)}
          />
          <div className="pt-1.5 mt-1.5 border-t border-[var(--fs-border)] space-y-1.5">
            <div className="text-[10px] font-semibold text-[var(--fs-accent-text)]">SPICE Model Overrides (.MODEL)</div>
            <div className="grid grid-cols-2 gap-2">
              <FieldRow label="Is (Saturation A)">
                <input
                  type="text"
                  value={String(props.spice_is ?? '')}
                  placeholder="e.g. 2.52E-9"
                  onChange={(e) => onUpdateProperty(component.id, 'spice_is', e.target.value)}
                  className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-1.5 py-0.5 text-[11px] font-mono text-[var(--fs-text-1)]"
                />
              </FieldRow>
              <FieldRow label="N (Emission Coeff)">
                <input
                  type="number"
                  step={0.05}
                  value={Number(props.spice_n ?? '')}
                  placeholder="Default 1.75"
                  onChange={(e) => onUpdateProperty(component.id, 'spice_n', e.target.value === '' ? '' : Number(e.target.value))}
                  className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-1.5 py-0.5 text-[11px] font-mono text-[var(--fs-text-1)]"
                />
              </FieldRow>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <FieldRow label="Rs (Series Ω)">
                <input
                  type="number"
                  step={0.01}
                  value={Number(props.spice_rs ?? '')}
                  placeholder="Default 0.5"
                  onChange={(e) => onUpdateProperty(component.id, 'spice_rs', e.target.value === '' ? '' : Number(e.target.value))}
                  className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-1.5 py-0.5 text-[11px] font-mono text-[var(--fs-text-1)]"
                />
              </FieldRow>
              <FieldRow label="Bv (Breakdown V)">
                <input
                  type="number"
                  step={1}
                  value={Number(props.spice_bv ?? '')}
                  placeholder="Default 100"
                  onChange={(e) => onUpdateProperty(component.id, 'spice_bv', e.target.value === '' ? '' : Number(e.target.value))}
                  className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-1.5 py-0.5 text-[11px] font-mono text-[var(--fs-text-1)]"
                />
              </FieldRow>
            </div>
          </div>
        </>
      )}

      {component.type === 'transformer' && (() => {
        const np = Math.max(1, Number(props.primary_turns ?? 100));
        const ns = Math.max(1, Number(props.secondary_turns ?? 50));
        const eff = Number(props.efficiency ?? 100);
        const { voltageRatio, currentRatio } = computeTransformerScaling(1, np, ns, 1, eff);
        return (
          <div className="rounded bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] px-2 py-1.5 space-y-0.5 text-[10px] font-mono tabular-nums">
            <div className="flex items-center justify-between text-[var(--fs-text-2)]">
              <span>Vs/Vp = {voltageRatio.toFixed(3)}x</span>
              <span>Is/Ip = {currentRatio.toFixed(3)}x</span>
            </div>
            <div className="text-[var(--fs-text-4)]">
              Ratio {np}:{ns} · Galvanic AC Isolation (P1/P2 ↔ S1/S2)
            </div>
          </div>
        );
      })()}

      {component.type === 'led_indicator' && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <NumberRow
              label="Forward Vf (V)"
              value={Number(props.vf ?? 2.0)}
              min={0.5}
              max={30}
              step={0.1}
              onChange={(v) => onUpdateProperty(component.id, 'vf', v)}
            />
            <NumberRow
              label="Max Current (mA)"
              value={Number(props.max_current_ma ?? 20)}
              min={2}
              max={500}
              step={5}
              onChange={(v) => onUpdateProperty(component.id, 'max_current_ma', v)}
            />
          </div>
          <div className="flex items-center gap-1">
            <span className="text-[10px] text-[var(--fs-text-4)] mr-1">Vf Preset:</span>
            {[
              { label: 'Red 1.8V', vf: 1.8 },
              { label: 'Grn 2.0V', vf: 2.0 },
              { label: 'Blu 3.2V', vf: 3.2 },
              { label: '24V Pilot', vf: 24.0 },
            ].map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => onUpdateProperty(component.id, 'vf', preset.vf)}
                className="px-1.5 py-0.5 rounded border border-[var(--fs-border)] bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[10px] font-mono text-[var(--fs-text-2)] cursor-pointer"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </>
      )}

      {(component.type === 'lamp' || component.type === 'led_indicator') && (
        <NumberRow
          label="Load Resistance (Ω)"
          value={Number(props.resistance ?? (component.type === 'led_indicator' ? 220 : 48))}
          min={1}
          max={10000}
          step={1}
          onChange={(v) => onUpdateProperty(component.id, 'resistance', v)}
        />
      )}

      {(component.type === 'solenoid' || component.type === 'relay') && (() => {
        const rCoil = Number(props.resistance ?? (component.type === 'solenoid' ? 24 : 120));
        const indMh = Number(props.inductance_mh ?? (component.type === 'solenoid' ? 40 : 80));
        const freqVal = Math.max(0, Number(props.frequency ?? 0));
        const effFreq = freqVal > 0 ? freqVal : (simState?.freqHz ?? 0);
        const { xlOhm, impedanceOhm } = computeInductiveImpedance(indMh, rCoil, effFreq);
        return (
          <>
            <div className="grid grid-cols-2 gap-2">
              <NumberRow
                label="Coil Inductance (mH)"
                value={indMh}
                min={0}
                max={5000}
                step={5}
                onChange={(v) => onUpdateProperty(component.id, 'inductance_mh', v)}
              />
              <NumberRow
                label="Frequency (Hz)"
                value={freqVal}
                min={0}
                max={10000}
                step={1}
                onChange={(v) => onUpdateProperty(component.id, 'frequency', v)}
              />
            </div>
            <div className="flex flex-wrap gap-1">
              {[0, 50, 60, 400].map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => onUpdateProperty(component.id, 'frequency', f)}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono tabular-nums border transition-colors ${
                    freqVal === f
                      ? 'bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] border-[var(--fs-accent)]'
                      : 'bg-[var(--fs-surface-alt)] text-[var(--fs-text-3)] border-[var(--fs-border)] hover:text-[var(--fs-text-1)]'
                  }`}
                >
                  {f === 0 ? 'DC (0)' : `${f} Hz`}
                </button>
              ))}
            </div>
            <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-[var(--fs-text-3)] bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] rounded px-2 py-1">
              <span>XL {xlOhm.toFixed(2)} Ω</span>
              <span>|Z| {impedanceOhm.toFixed(2)} Ω</span>
            </div>
          </>
        );
      })()}

      {component.type === 'ssr_module' && (
        <>
          <NumberRow
            label="Gate Input (Ω)"
            value={Number(props.resistance ?? 240)}
            min={50}
            max={5000}
            step={20}
            onChange={(v) => onUpdateProperty(component.id, 'resistance', v)}
          />
          <NumberRow
            label="Max AC Load Rating (A)"
            value={Number(props.max_load_a ?? 25)}
            min={1}
            max={100}
            step={1}
            onChange={(v) => onUpdateProperty(component.id, 'max_load_a', v)}
          />
          <CheckboxRow
            label="Zero-Cross AC Switching"
            checked={props.zero_cross !== false}
            onChange={(v) => onUpdateProperty(component.id, 'zero_cross', v)}
          />
        </>
      )}

      {component.type === 'relay_module' && (
        <NumberRow
          label="Opto Input Impedance (Ω)"
          value={Number(props.resistance ?? 240)}
          min={80}
          max={2000}
          step={20}
          onChange={(v) => onUpdateProperty(component.id, 'resistance', v)}
        />
      )}

      {LIMIT_SWITCH_TYPES.has(component.type) && (
        <>
          <NumberRow
            label="Tolerance (%)"
            value={Math.round(Number(props.tolerance ?? 0.06) * 100)}
            min={2}
            max={25}
            step={1}
            onChange={(v) =>
              onUpdateProperty(component.id, 'tolerance', Math.max(0.02, Math.min(0.25, v / 100)))
            }
          />
          <FieldRow label="Datasheet Spec / Note">
            <input
              type="text"
              value={String(props.spec_note ?? def?.meta?.spec ?? '')}
              placeholder="e.g. 2-Wire NO · Reed"
              onChange={(e) => onUpdateProperty(component.id, 'spec_note', e.target.value)}
              className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-2)] focus:outline-none focus:border-[var(--fs-accent)]"
            />
          </FieldRow>
        </>
      )}

      {INDUSTRIAL_SENSOR_TYPES.has(component.type) && (() => {
        const nomSn = Math.max(1, Number(props.sensing_range_mm ?? 8));
        const isEnvSensor = component.type === 'ldr_sensor' || component.type === 'temp_sensor';
        const defaultMinV =
          component.type === 'laser_sensor'
            ? 12
            : component.type === 'ultrasonic_sensor' || component.type === 'pir_sensor'
              ? 4.5
              : component.type === 'ir_sensor' ||
                  component.type === 'ldr_sensor' ||
                  component.type === 'temp_sensor' ||
                  component.type === 'hall_sensor'
                ? 3.3
                : 10;
        return (
          <>
            {component.type === 'ldr_sensor' ? (
              <NumberRow
                label="Hysteresis (Lux)"
                value={Number(props.hysteresis_lux ?? 25)}
                min={0}
                max={500}
                step={5}
                onChange={(v) => onUpdateProperty(component.id, 'hysteresis_lux', v)}
              />
            ) : component.type === 'temp_sensor' ? (
              <NumberRow
                label="Hysteresis (°C)"
                value={Number(props.hysteresis_c ?? 2)}
                min={0}
                max={25}
                step={0.5}
                onChange={(v) => onUpdateProperty(component.id, 'hysteresis_c', v)}
              />
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <NumberRow
                  label="Sensing Sn (mm)"
                  value={nomSn}
                  min={1}
                  max={10000}
                  step={
                    component.type === 'optical_sensor' ||
                    component.type === 'laser_sensor' ||
                    component.type === 'ultrasonic_sensor' ||
                    component.type === 'pir_sensor'
                      ? 25
                      : 1
                  }
                  onChange={(v) => onUpdateProperty(component.id, 'sensing_range_mm', v)}
                />
                <NumberRow
                  label="Hysteresis (mm)"
                  value={Number(props.hysteresis_mm ?? 1)}
                  min={0.1}
                  max={500}
                  step={0.5}
                  onChange={(v) => onUpdateProperty(component.id, 'hysteresis_mm', v)}
                />
              </div>
            )}
            {(component.type === 'inductive_sensor' || component.type === 'capacitive_sensor') && (
              <FieldRow label="Target Material">
                <select
                  value={String(props.target_material ?? 'steel')}
                  onChange={(e) => onUpdateProperty(component.id, 'target_material', e.target.value)}
                  className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                >
                  <option value="steel">Steel (Fe360 · 1.0x)</option>
                  <option value="aluminum">Aluminum (0.4x / Dielectric)</option>
                  <option value="copper">Copper / Brass (0.35x)</option>
                  {component.type === 'capacitive_sensor' && (
                    <>
                      <option value="water">Water / Liquid (1.0x)</option>
                      <option value="wood">Wood / Paper (0.6x)</option>
                    </>
                  )}
                  <option value="plastic">Plastic / PVC</option>
                </select>
              </FieldRow>
            )}
            {component.type === 'capacitive_sensor' && (
              <NumberRow
                label="Sensitivity (%)"
                value={Number(props.sensitivity ?? 100)}
                min={20}
                max={200}
                step={10}
                onChange={(v) => onUpdateProperty(component.id, 'sensitivity', v)}
              />
            )}
            {component.type === 'optical_sensor' && (
              <FieldRow label="Optical Mode">
                <select
                  value={String(props.optical_mode ?? 'diffuse')}
                  onChange={(e) => onUpdateProperty(component.id, 'optical_mode', e.target.value)}
                  className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                >
                  <option value="diffuse">Diffuse Reflective</option>
                  <option value="retroreflective">Retroreflective (2x Range)</option>
                  <option value="thru_beam">Thru-Beam Emitter/Rx (4x)</option>
                </select>
              </FieldRow>
            )}
            <div className="grid grid-cols-3 gap-1.5">
              <NumberRow
                label="Min V"
                compact
                value={Number(props.supply_min_v ?? defaultMinV)}
                min={2.5}
                max={48}
                step={0.5}
                onChange={(v) => onUpdateProperty(component.id, 'supply_min_v', v)}
              />
              <NumberRow
                label="Max V"
                compact
                value={Number(props.supply_max_v ?? (isEnvSensor ? 24 : 30))}
                min={5}
                max={60}
                step={1}
                onChange={(v) => onUpdateProperty(component.id, 'supply_max_v', v)}
              />
              <NumberRow
                label="Load mA"
                compact
                value={Number(props.load_max_ma ?? 200)}
                min={20}
                max={1000}
                step={25}
                onChange={(v) => onUpdateProperty(component.id, 'load_max_ma', v)}
              />
            </div>
            <FieldRow label="Datasheet Spec / Note">
              <input
                type="text"
                value={String(props.spec_note ?? def?.meta?.spec ?? '')}
                placeholder="Custom spec or sensor note"
                onChange={(e) => onUpdateProperty(component.id, 'spec_note', e.target.value)}
                className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-2)] focus:outline-none focus:border-[var(--fs-accent)]"
              />
            </FieldRow>
          </>
        );
      })()}

      {(component.type === 'npn_transistor' || component.type === 'pnp_transistor') && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <NumberRow
              label="Vbe Turn-On (V)"
              value={Number(props.vbe_on ?? 0.7)}
              min={0.3}
              max={2}
              step={0.1}
              onChange={(v) => onUpdateProperty(component.id, 'vbe_on', v)}
            />
            <NumberRow
              label="Rce On (Ω)"
              value={Number(props.r_on ?? 1.5)}
              min={0.1}
              max={100}
              step={0.5}
              onChange={(v) => onUpdateProperty(component.id, 'r_on', v)}
            />
          </div>
          <NumberRow
            label="Rbe Input (Ω)"
            value={Number(props.r_be ?? 1000)}
            min={100}
            max={50000}
            step={100}
            onChange={(v) => onUpdateProperty(component.id, 'r_be', v)}
          />
          <div className="pt-1.5 mt-1.5 border-t border-[var(--fs-border)] space-y-1.5">
            <div className="text-[10px] font-semibold text-[var(--fs-accent-text)]">SPICE Model Overrides (.MODEL)</div>
            <div className="grid grid-cols-3 gap-1.5">
              <FieldRow label="Is (A)">
                <input
                  type="text"
                  value={String(props.spice_is ?? '')}
                  placeholder="e.g. 14.34F"
                  onChange={(e) => onUpdateProperty(component.id, 'spice_is', e.target.value)}
                  className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-1.5 py-0.5 text-[11px] font-mono text-[var(--fs-text-1)]"
                />
              </FieldRow>
              <FieldRow label="Bf (Gain)">
                <input
                  type="number"
                  step={1}
                  value={Number(props.spice_bf ?? '')}
                  placeholder="Default 255"
                  onChange={(e) => onUpdateProperty(component.id, 'spice_bf', e.target.value === '' ? '' : Number(e.target.value))}
                  className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-1.5 py-0.5 text-[11px] font-mono text-[var(--fs-text-1)]"
                />
              </FieldRow>
              <FieldRow label="Vaf (Early V)">
                <input
                  type="number"
                  step={1}
                  value={Number(props.spice_vaf ?? '')}
                  placeholder="Default 74"
                  onChange={(e) => onUpdateProperty(component.id, 'spice_vaf', e.target.value === '' ? '' : Number(e.target.value))}
                  className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-1.5 py-0.5 text-[11px] font-mono text-[var(--fs-text-1)]"
                />
              </FieldRow>
            </div>
          </div>
        </>
      )}

      {(component.type === 'nmos_fet' || component.type === 'pmos_fet') && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <NumberRow
              label="Gate Threshold Vgs (V)"
              value={Number(props.v_th ?? 2.0)}
              min={0.8}
              max={10}
              step={0.2}
              onChange={(v) => onUpdateProperty(component.id, 'v_th', v)}
            />
            <NumberRow
              label="Rds(on) (Ω)"
              value={Number(props.r_ds_on ?? 0.2)}
              min={0.05}
              max={20}
              step={0.05}
              onChange={(v) => onUpdateProperty(component.id, 'r_ds_on', v)}
            />
          </div>
          <div className="pt-1.5 mt-1.5 border-t border-[var(--fs-border)] space-y-1.5">
            <div className="text-[10px] font-semibold text-[var(--fs-accent-text)]">SPICE Model Overrides (.MODEL)</div>
            <div className="grid grid-cols-3 gap-1.5">
              <FieldRow label="Vto (Thresh V)">
                <input
                  type="number"
                  step={0.1}
                  value={Number(props.spice_vto ?? '')}
                  placeholder="Default 2.2"
                  onChange={(e) => onUpdateProperty(component.id, 'spice_vto', e.target.value === '' ? '' : Number(e.target.value))}
                  className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-1.5 py-0.5 text-[11px] font-mono text-[var(--fs-text-1)]"
                />
              </FieldRow>
              <FieldRow label="Kp (Gain)">
                <input
                  type="number"
                  step={1}
                  value={Number(props.spice_kp ?? '')}
                  placeholder="Default 20"
                  onChange={(e) => onUpdateProperty(component.id, 'spice_kp', e.target.value === '' ? '' : Number(e.target.value))}
                  className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-1.5 py-0.5 text-[11px] font-mono text-[var(--fs-text-1)]"
                />
              </FieldRow>
              <FieldRow label="Lambda">
                <input
                  type="number"
                  step={0.01}
                  value={Number(props.spice_lambda ?? '')}
                  placeholder="Default 0.0"
                  onChange={(e) => onUpdateProperty(component.id, 'spice_lambda', e.target.value === '' ? '' : Number(e.target.value))}
                  className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-1.5 py-0.5 text-[11px] font-mono text-[var(--fs-text-1)]"
                />
              </FieldRow>
            </div>
          </div>
        </>
      )}

      {component.type === 'optocoupler' && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <NumberRow
              label="LED Vf (V)"
              value={Number(props.vf ?? 1.2)}
              min={0.8}
              max={3.5}
              step={0.1}
              onChange={(v) => onUpdateProperty(component.id, 'vf', v)}
            />
            <NumberRow
              label="LED Series R (Ω)"
              value={Number(props.r_led ?? 100)}
              min={20}
              max={2000}
              step={10}
              onChange={(v) => onUpdateProperty(component.id, 'r_led', v)}
            />
          </div>
          <NumberRow
            label="Phototransistor Ron (Ω)"
            value={Number(props.r_on ?? 2.0)}
            min={0.2}
            max={100}
            step={0.5}
            onChange={(v) => onUpdateProperty(component.id, 'r_on', v)}
          />
        </>
      )}

      {component.type === 'dc_motor' && (
        <NumberRow
          label="Armature R (Ω)"
          value={Number(props.resistance ?? 12)}
          min={0.5}
          max={500}
          step={1}
          onChange={(v) => onUpdateProperty(component.id, 'resistance', v)}
        />
      )}

      {component.type === 'seven_seg' && (
        <NumberRow
          label="Logic Threshold (V)"
          value={Number(props.threshold_v ?? 2.0)}
          min={0.8}
          max={12}
          step={0.2}
          onChange={(v) => onUpdateProperty(component.id, 'threshold_v', v)}
        />
      )}

      {component.type === 'opamp_741' && (
        <NumberRow
          label="Rail Saturation Margin (V)"
          value={Number(props.v_sat_margin ?? 1.2)}
          min={0}
          max={5}
          step={0.1}
          onChange={(v) => onUpdateProperty(component.id, 'v_sat_margin', v)}
        />
      )}

      {component.type === 'njfet_transistor' && (
        <>
          <NumberRow
            label="Pinch-Off Vp (V)"
            value={Number(props.vp_v ?? -2.0)}
            min={-12}
            max={-0.2}
            step={0.2}
            onChange={(v) => onUpdateProperty(component.id, 'vp_v', v)}
          />
          <NumberRow
            label="Channel Rds(on) (Ω)"
            value={Number(props.r_ds_on ?? 120)}
            min={5}
            max={10000}
            step={10}
            onChange={(v) => onUpdateProperty(component.id, 'r_ds_on', v)}
          />
        </>
      )}

      {component.type === 'igbt_transistor' && (
        <>
          <NumberRow
            label="Gate Threshold Vge(th) (V)"
            value={Number(props.v_th ?? 4.0)}
            min={1}
            max={12}
            step={0.5}
            onChange={(v) => onUpdateProperty(component.id, 'v_th', v)}
          />
          <NumberRow
            label="Vce(sat) Drop (V)"
            value={Number(props.vce_sat ?? 1.7)}
            min={0.5}
            max={4}
            step={0.1}
            onChange={(v) => onUpdateProperty(component.id, 'vce_sat', v)}
          />
          <NumberRow
            label="On-Resistance (Ω)"
            value={Number(props.r_on ?? 0.15)}
            min={0.01}
            max={20}
            step={0.05}
            onChange={(v) => onUpdateProperty(component.id, 'r_on', v)}
          />
        </>
      )}

      {(component.type === 'scr_thyristor' || component.type === 'triac_switch') && (
        <>
          <NumberRow
            label="Gate Trigger Vgt (V)"
            value={Number(props.v_gt ?? 0.8)}
            min={0.2}
            max={5}
            step={0.1}
            onChange={(v) => onUpdateProperty(component.id, 'v_gt', v)}
          />
          {component.type === 'scr_thyristor' ? (
            <NumberRow
              label="Forward Drop Von (V)"
              value={Number(props.v_on ?? 1.0)}
              min={0.4}
              max={3}
              step={0.1}
              onChange={(v) => onUpdateProperty(component.id, 'v_on', v)}
            />
          ) : (
            <NumberRow
              label="On-Resistance (Ω)"
              value={Number(props.r_on ?? 0.5)}
              min={0.05}
              max={50}
              step={0.1}
              onChange={(v) => onUpdateProperty(component.id, 'r_on', v)}
            />
          )}
        </>
      )}

      {component.type === 'varactor_diode' && (
        <NumberRow
          label="Zero-Bias Cap C0 (pF)"
          value={Number(props.c0_pf ?? 100)}
          min={2}
          max={2000}
          step={5}
          onChange={(v) => onUpdateProperty(component.id, 'c0_pf', v)}
        />
      )}

      {/* Universal Motor, MCU, Sensor & Device ± Efficiency (η) Control */}
      {hasEfficiencyControl(component.type) && (() => {
        const fallbackMotorEff =
          props.vol_eff !== undefined || props.mech_eff !== undefined
            ? Math.round(Number(props.vol_eff ?? 0.92) * Number(props.mech_eff ?? 0.9) * 100)
            : 85;
        const defaultNominal = MOTOR_TYPES.has(component.type)
          ? fallbackMotorEff
          : MCU_TYPES.has(component.type)
            ? 90
            : INDUSTRIAL_SENSOR_TYPES.has(component.type)
              ? 94
              : def?.defaults.efficiency ?? 90;
        const currentEff = Math.max(
          10,
          Math.min(100, Math.round(Number(props.efficiency ?? defaultNominal)))
        );
        const currentBias = clampNumber(
          Number(props.efficiency_bias ?? 0),
          EFFICIENCY_BIAS_MIN_PCT,
          EFFICIENCY_BIAS_MAX_PCT
        );
        const currentTol = clampNumber(
          Number(props.efficiency_tolerance ?? 0),
          0,
          EFFICIENCY_TOLERANCE_MAX_PCT
        );
        const liveEff = simState?.efficiencyPct;
        const liveDelta = simState?.efficiencyDeltaPct;
        const applyEfficiency = (nextEff: number) => {
          const clamped = Math.max(10, Math.min(100, Math.round(nextEff)));
          if (MOTOR_TYPES.has(component.type)) {
            const factor = Number(Math.sqrt(clamped / 100).toFixed(3));
            onUpdateProperties(component.id, {
              efficiency: clamped,
              vol_eff: factor,
              mech_eff: factor,
            });
          } else if (PRESSURE_SOURCE_TYPES.has(component.type)) {
            onUpdateProperties(component.id, {
              efficiency: clamped,
              volumetric_efficiency: Number((clamped / 100).toFixed(3)),
            });
          } else {
            onUpdateProperty(component.id, 'efficiency', clamped);
          }
        };
        return (
          <div className="pt-2 mt-2 border-t border-[var(--fs-border)] space-y-2">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-[var(--fs-accent-text)]">Device Efficiency (±η)</span>
              <div className="flex items-center gap-1.5 font-mono tabular-nums">
                {liveDelta !== undefined && Math.abs(liveDelta) >= 0.05 && (
                  <span
                    className={`px-1 py-0.25 rounded text-[10px] font-semibold border ${
                      liveDelta < 0
                        ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                        : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                    }`}
                  >
                    Δ {liveDelta >= 0 ? '+' : ''}
                    {liveDelta.toFixed(1)}%
                  </span>
                )}
                <span className="font-semibold text-[var(--fs-text-1)]">
                  {liveEff !== undefined ? `${liveEff.toFixed(1)}%` : `${currentEff}%`}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="range"
                aria-label="Device Efficiency (%)"
                min={10}
                max={100}
                step={1}
                value={currentEff}
                onChange={(e) => applyEfficiency(Number(e.target.value))}
                className="flex-1 accent-emerald-500 cursor-pointer"
              />
              <input
                type="number"
                aria-label="Efficiency Percentage"
                min={10}
                max={100}
                step={1}
                value={currentEff}
                onChange={(e) => {
                  const n = Number(e.target.value);
                  if (Number.isFinite(n) && n >= 10 && n <= 100) applyEfficiency(n);
                }}
                className="w-14 bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-1.5 py-0.5 text-xs font-mono tabular-nums text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
              />
            </div>

            <div className="rounded border border-[var(--fs-border)] bg-[var(--fs-surface-alt)] p-2 space-y-1.5">
              <div className="flex items-center justify-between text-[10px]">
                <span className="text-[var(--fs-text-3)] font-medium">± Calibration Trim</span>
                <span
                  className={`font-mono tabular-nums font-semibold ${
                    currentBias < 0
                      ? 'text-amber-300'
                      : currentBias > 0
                        ? 'text-emerald-300'
                        : 'text-[var(--fs-text-2)]'
                  }`}
                >
                  {currentBias >= 0 ? '+' : ''}
                  {currentBias.toFixed(1)}%
                </span>
              </div>
              <div className="grid grid-cols-5 gap-1">
                {([-5, -1, 0, 1, 5] as const).map((stepDelta) => (
                  <button
                    key={stepDelta}
                    type="button"
                    onClick={() => {
                      const next = stepDelta === 0 ? 0 : adjustEfficiencyBias(currentBias, stepDelta);
                      onUpdateProperty(component.id, 'efficiency_bias', next);
                    }}
                    className={`py-0.5 rounded text-[10px] font-mono tabular-nums border transition-colors cursor-pointer ${
                      stepDelta === 0 && currentBias === 0
                        ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent)] text-[var(--fs-accent-text)]'
                        : 'bg-[var(--fs-elevated)] border-[var(--fs-border)] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated-hover)]'
                    }`}
                  >
                    {stepDelta === 0 ? '0%' : stepDelta > 0 ? `+${stepDelta}%` : `${stepDelta}%`}
                  </button>
                ))}
              </div>
              <input
                type="range"
                aria-label="Efficiency Calibration Bias (%)"
                min={EFFICIENCY_BIAS_MIN_PCT}
                max={EFFICIENCY_BIAS_MAX_PCT}
                step={0.5}
                value={currentBias}
                onChange={(e) => onUpdateProperty(component.id, 'efficiency_bias', Number(e.target.value))}
                className="w-full accent-sky-500 cursor-pointer"
              />

              <div className="flex items-center justify-between text-[10px] pt-0.5">
                <span className="text-[var(--fs-text-3)] font-medium">± Real-Life Tolerance</span>
                <span className="font-mono tabular-nums text-[var(--fs-text-1)]">±{currentTol.toFixed(1)}%</span>
              </div>
              <input
                type="range"
                aria-label="Device Efficiency Tolerance (±%)"
                min={0}
                max={EFFICIENCY_TOLERANCE_MAX_PCT}
                step={0.5}
                value={currentTol}
                onChange={(e) => onUpdateProperty(component.id, 'efficiency_tolerance', Number(e.target.value))}
                className="w-full accent-amber-500 cursor-pointer"
              />
            </div>

            {simState && (simState.inputPowerW !== undefined || simState.outputPowerW !== undefined) && (
              <div className="grid grid-cols-3 gap-1 text-[10px] font-mono tabular-nums bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] rounded p-1.5">
                <div>
                  <div className="text-[var(--fs-text-4)]">IN</div>
                  <div className="text-[var(--fs-text-1)]">{(simState.inputPowerW ?? 0).toFixed(1)}W</div>
                </div>
                <div>
                  <div className="text-[var(--fs-text-4)]">OUT</div>
                  <div className="text-emerald-400">{(simState.outputPowerW ?? 0).toFixed(1)}W</div>
                </div>
                <div>
                  <div className="text-[var(--fs-text-4)]">LOSS</div>
                  <div className="text-amber-400">{(simState.lossW ?? 0).toFixed(1)}W</div>
                </div>
              </div>
            )}
          </div>
        );
      })()}
    </div>
  );
};
