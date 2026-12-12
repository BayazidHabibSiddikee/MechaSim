import React from 'react';
import { CircuitComponent, ComponentSimState } from '../../types/circuit';
import {
  BISTABLE_VALVE_TYPES,
  CYLINDER_TYPES,
  DIRECTIONAL_VALVE_TYPES,
  INDUSTRIAL_SENSOR_TYPES,
  INTERACTIVE_SWITCH_TYPES,
  LIMIT_SWITCH_TYPES,
  MCU_TYPES,
  PRESSURE_SOURCE_TYPES,
  resolveValveOperators,
} from '../../symbols/catalog';
import { getMcuBoardSpec } from '../../engine/mcuEngine';
import { PLC_DI_CHANNELS, PLC_DO_CHANNELS } from '../../plc/ioMapping';
import { FieldRow, NumberRow } from './PropertyControls';

export const hasPlcTagsFields = (type: string): boolean =>
  PRESSURE_SOURCE_TYPES.has(type) ||
  CYLINDER_TYPES.has(type) ||
  DIRECTIONAL_VALVE_TYPES.has(type) ||
  type === 'pressure_switch' ||
  LIMIT_SWITCH_TYPES.has(type) ||
  INDUSTRIAL_SENSOR_TYPES.has(type) ||
  INTERACTIVE_SWITCH_TYPES.has(type) ||
  MCU_TYPES.has(type) ||
  type === 'plc_8i8o' ||
  type === 'plc_16i16o' ||
  type === 'solenoid' ||
  type === 'relay' ||
  type === 'relay_contact_no' ||
  type === 'relay_contact_nc' ||
  type === 'lamp' ||
  type === 'led_indicator';

export const getPlcTagsSummaryBadge = (component: CircuitComponent): string | undefined => {
  const props = component.properties;
  const tokens = [
    props.tag,
    props.solenoid_a,
    props.solenoid_b,
    props.plc_input,
    props.plc_output,
    props.plc_output_b,
  ]
    .map((v) => String(v ?? '').trim())
    .filter(Boolean);

  if (tokens.length === 0) return undefined;
  return tokens.slice(0, 2).join(' · ');
};

interface PlcTagsSectionProps {
  component: CircuitComponent;
  simState?: ComponentSimState;
  simRunning?: boolean;
  onUpdateProperty: (compId: string, key: string, value: number | string | boolean) => void;
}

export const PlcTagsSection: React.FC<PlcTagsSectionProps> = ({
  component,
  simState,
  simRunning = false,
  onUpdateProperty,
}) => {
  const props = component.properties;

  return (
    <div className="space-y-2.5">
      {PRESSURE_SOURCE_TYPES.has(component.type) && (
        <FieldRow label="PLC Output Map">
          <select
            aria-label="PLC Output Map"
            value={String(props.plc_output ?? '')}
            onChange={(e) => onUpdateProperty(component.id, 'plc_output', e.target.value)}
            className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
          >
            <option value="">Unassigned</option>
            {PLC_DO_CHANNELS.map((pin) => (
              <option key={pin} value={pin}>
                {pin}
              </option>
            ))}
          </select>
        </FieldRow>
      )}

      {CYLINDER_TYPES.has(component.type) && (
        <FieldRow label="Actuator Tag (for Reed Sensors)">
          <input
            type="text"
            value={String(props.tag ?? '')}
            placeholder="e.g. 1A1"
            onChange={(e) => onUpdateProperty(component.id, 'tag', e.target.value)}
            className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono uppercase text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
          />
        </FieldRow>
      )}

      {DIRECTIONAL_VALVE_TYPES.has(component.type) && (() => {
        const ops = resolveValveOperators(component);
        const showSolenoidA =
          ops.leftOp === 'solenoid' || ops.leftOp === 'solenoid_pilot' || ops.leftOp === 'pilot_fluid';
        const showSolenoidB = ops.is3Pos || ops.hasRightActuator || BISTABLE_VALVE_TYPES.has(component.type);
        const usesLeftRoller = ops.leftOp === 'roller' || ops.leftOp === 'idle_roller';
        const usesRightRoller = ops.rightOp === 'roller' || ops.rightOp === 'idle_roller';
        return (
          <>
            {(usesLeftRoller || usesRightRoller) && (
              <div className="p-2 rounded border border-[var(--fs-border)] bg-[var(--fs-input)] space-y-2">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--fs-text-3)]">
                  Mechanical Roller / Cam Target
                </div>
                <FieldRow label="Coupled Cylinder Name">
                  <input
                    type="text"
                    value={String(props.cylinder_tag ?? '')}
                    placeholder="Auto / e.g. Double Cyl"
                    onChange={(e) => onUpdateProperty(component.id, 'cylinder_tag', e.target.value)}
                    className="w-full bg-[var(--fs-surface)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                  />
                </FieldRow>
                <div className="grid grid-cols-2 gap-2">
                  {usesLeftRoller && (
                    <NumberRow
                      label="Left Trigger (mm)"
                      value={Number(props.trigger_pos ?? 180)}
                      min={0}
                      max={2000}
                      step={5}
                      onChange={(v) => onUpdateProperty(component.id, 'trigger_pos', v)}
                    />
                  )}
                  {usesRightRoller && (
                    <NumberRow
                      label="Right Trigger (mm)"
                      value={Number(props.trigger_pos_b ?? 5)}
                      min={0}
                      max={2000}
                      step={5}
                      onChange={(v) => onUpdateProperty(component.id, 'trigger_pos_b', v)}
                    />
                  )}
                  <NumberRow
                    label="Cam Tol (±mm)"
                    value={Number(props.tolerance ?? 12)}
                    min={1}
                    max={100}
                    step={1}
                    onChange={(v) => onUpdateProperty(component.id, 'tolerance', v)}
                  />
                </div>
              </div>
            )}

            {showSolenoidA && (
              <FieldRow label="Solenoid A Tag (Extend)">
                <input
                  type="text"
                  value={String(props.solenoid_a ?? '')}
                  placeholder="e.g. Y1"
                  onChange={(e) => onUpdateProperty(component.id, 'solenoid_a', e.target.value)}
                  className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono uppercase text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                />
              </FieldRow>
            )}
            {showSolenoidB && (
              <FieldRow label="Solenoid B Tag (Retract)">
                <input
                  type="text"
                  value={String(props.solenoid_b ?? '')}
                  placeholder="e.g. Y2"
                  onChange={(e) => onUpdateProperty(component.id, 'solenoid_b', e.target.value)}
                  className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono uppercase text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                />
              </FieldRow>
            )}
            <div className="grid grid-cols-2 gap-2">
              <FieldRow label="PLC Out A">
                <select
                  aria-label="PLC Out A"
                  value={String(props.plc_output ?? '')}
                  onChange={(e) => onUpdateProperty(component.id, 'plc_output', e.target.value)}
                  className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                >
                  <option value="">Auto (Q0.0)</option>
                  {PLC_DO_CHANNELS.map((pin) => (
                    <option key={pin} value={pin}>
                      {pin}
                    </option>
                  ))}
                </select>
              </FieldRow>
              {showSolenoidB && (
                <FieldRow label="PLC Out B">
                  <select
                    aria-label="PLC Out B"
                    value={String(props.plc_output_b ?? '')}
                    onChange={(e) => onUpdateProperty(component.id, 'plc_output_b', e.target.value)}
                    className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
                  >
                    <option value="">Auto (Q0.1)</option>
                    {PLC_DO_CHANNELS.map((pin) => (
                      <option key={pin} value={pin}>
                        {pin}
                      </option>
                    ))}
                  </select>
                </FieldRow>
              )}
            </div>
          </>
        );
      })()}

      {component.type === 'pressure_switch' && (
        <FieldRow label="PLC Input Map">
          <select
            aria-label="Pressure Switch PLC Input Map"
            value={String(props.plc_input ?? '')}
            onChange={(e) => onUpdateProperty(component.id, 'plc_input', e.target.value)}
            className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
          >
            <option value="">Unassigned</option>
            {PLC_DI_CHANNELS.map((pin) => (
              <option key={pin} value={pin}>
                {pin}
              </option>
            ))}
          </select>
        </FieldRow>
      )}

      {LIMIT_SWITCH_TYPES.has(component.type) && (
        <>
          <div className="grid grid-cols-2 gap-2">
            <FieldRow label="Sensor Tag">
              <input
                type="text"
                value={String(props.tag ?? 'a0')}
                placeholder="e.g. a0, a1"
                onChange={(e) => onUpdateProperty(component.id, 'tag', e.target.value)}
                className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
              />
            </FieldRow>
            <FieldRow label="Linked Cylinder">
              <input
                type="text"
                value={String(props.cylinder_tag ?? '1A1')}
                placeholder="e.g. 1A1"
                onChange={(e) => onUpdateProperty(component.id, 'cylinder_tag', e.target.value)}
                className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono uppercase text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
              />
            </FieldRow>
          </div>
          <FieldRow label="PLC Input Map">
            <select
              value={String(props.plc_input ?? '')}
              onChange={(e) => onUpdateProperty(component.id, 'plc_input', e.target.value)}
              className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
            >
              <option value="">Auto (a0/a1)</option>
              {PLC_DI_CHANNELS.map((pin) => (
                <option key={pin} value={pin}>
                  {pin}
                </option>
              ))}
            </select>
          </FieldRow>
        </>
      )}

      {INDUSTRIAL_SENSOR_TYPES.has(component.type) && (
        <>
          <FieldRow label="Sensor Tag">
            <input
              type="text"
              value={String(props.tag ?? 'B1')}
              placeholder="e.g. B1"
              onChange={(e) => onUpdateProperty(component.id, 'tag', e.target.value)}
              className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
            />
          </FieldRow>
          <div className="grid grid-cols-2 gap-2">
            <FieldRow label="Output Stage">
              <select
                value={String(props.output_type ?? 'PNP')}
                onChange={(e) => onUpdateProperty(component.id, 'output_type', e.target.value)}
                className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
              >
                <option value="PNP">PNP (Source)</option>
                <option value="NPN">NPN (Sink)</option>
              </select>
            </FieldRow>
            <FieldRow label="Switching Logic">
              <select
                value={String(props.contact_mode ?? 'NO')}
                onChange={(e) => onUpdateProperty(component.id, 'contact_mode', e.target.value)}
                className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
              >
                <option value="NO">NO (Light-ON)</option>
                <option value="NC">NC (Dark-ON)</option>
              </select>
            </FieldRow>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <FieldRow label="PLC Input Map">
              <select
                value={String(props.plc_input ?? '')}
                onChange={(e) => onUpdateProperty(component.id, 'plc_input', e.target.value)}
                className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
              >
                <option value="">Auto (I0.4–I0.7)</option>
                {PLC_DI_CHANNELS.map((pin) => (
                  <option key={pin} value={pin}>
                    {pin}
                  </option>
                ))}
              </select>
            </FieldRow>
            <FieldRow label="Linked Cylinder">
              <input
                type="text"
                value={String(props.cylinder_tag ?? '')}
                placeholder="Optional (1A1)"
                onChange={(e) => onUpdateProperty(component.id, 'cylinder_tag', e.target.value)}
                className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono uppercase text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
              />
            </FieldRow>
          </div>
          {String(props.cylinder_tag ?? '').trim() !== '' && (
            <div className="grid grid-cols-2 gap-2">
              <NumberRow
                label="Trigger Stroke (%)"
                value={Math.round(Number(props.trigger_pos ?? 0.96) * 100)}
                min={0}
                max={100}
                step={5}
                onChange={(v) => onUpdateProperty(component.id, 'trigger_pos', v / 100)}
              />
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
            </div>
          )}
        </>
      )}

      {INTERACTIVE_SWITCH_TYPES.has(component.type) && (
        <FieldRow label="PLC Input Map">
          <select
            aria-label="Switch PLC Input Map"
            value={String(props.plc_input ?? '')}
            onChange={(e) => onUpdateProperty(component.id, 'plc_input', e.target.value)}
            className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
          >
            <option value="">Auto ({component.type === 'estop_nc' ? 'I0.1' : 'I0.0'})</option>
            {PLC_DI_CHANNELS.map((pin) => (
              <option key={pin} value={pin}>
                {pin}
              </option>
            ))}
          </select>
        </FieldRow>
      )}

      {(component.type === 'solenoid' ||
        component.type === 'relay' ||
        component.type === 'relay_contact_no' ||
        component.type === 'relay_contact_nc') && (
        <FieldRow
          label={
            component.type === 'solenoid'
              ? 'Solenoid Tag'
              : component.type === 'relay'
                ? 'Relay Coil Tag'
                : 'Controlled By Relay Tag'
          }
        >
          <input
            type="text"
            value={String(props.tag ?? (component.type === 'solenoid' ? 'Y1' : 'K1'))}
            placeholder={component.type === 'solenoid' ? 'Y1' : 'K1'}
            onChange={(e) => onUpdateProperty(component.id, 'tag', e.target.value)}
            className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono uppercase text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
          />
        </FieldRow>
      )}

      {(component.type === 'lamp' ||
        component.type === 'led_indicator' ||
        component.type === 'solenoid' ||
        component.type === 'relay') && (
        <FieldRow label="PLC Output Map">
          <select
            aria-label="Actuator PLC Output Map"
            value={String(props.plc_output ?? '')}
            onChange={(e) => onUpdateProperty(component.id, 'plc_output', e.target.value)}
            className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 text-xs font-mono text-[var(--fs-text-1)] focus:outline-none focus:border-[var(--fs-accent)]"
          >
            <option value="">Unassigned</option>
            {PLC_DO_CHANNELS.map((pin) => (
              <option key={pin} value={pin}>
                {pin}
              </option>
            ))}
          </select>
        </FieldRow>
      )}

      {!simRunning && (component.type === 'plc_8i8o' || component.type === 'plc_16i16o') && (
        <p className="text-[11px] text-[var(--fs-text-3)] leading-relaxed">
          Wire inputs{' '}
          <span className="font-mono text-[var(--fs-text-1)]">
            {component.type === 'plc_16i16o' ? 'I0.0–I1.7' : 'I0.0–I0.7'}
          </span>{' '}
          and outputs{' '}
          <span className="font-mono text-[var(--fs-text-1)]">
            {component.type === 'plc_16i16o' ? 'Q0.0–Q1.7' : 'Q0.0–Q0.7'}
          </span>{' '}
          to +24V/0V rails, reed sensors, and solenoids.
        </p>
      )}

      {MCU_TYPES.has(component.type) && (() => {
        const spec = getMcuBoardSpec(component.type);
        if (!spec) return null;
        return (
          <div className="space-y-1.5">
            <div className="text-[10px] uppercase tracking-wider text-[var(--fs-text-3)] font-semibold">
              Input Pins (HIGH &ge; {spec.logicHighThresholdV}V)
            </div>
            <div className="grid grid-cols-2 gap-1">
              {spec.inputPins.map((pin) => {
                const high = Boolean(simState?.plcInputs?.[pin]);
                return (
                  <div
                    key={pin}
                    className={`flex items-center justify-between px-1.5 py-0.5 rounded border text-[10px] font-mono ${
                      high
                        ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                        : 'bg-[var(--fs-elevated)] border-[var(--fs-border)] text-[var(--fs-text-3)]'
                    }`}
                  >
                    <span>{pin}</span>
                    <span>{high ? 'HIGH' : 'LOW'}</span>
                  </div>
                );
              })}
            </div>
            <div className="text-[10px] uppercase tracking-wider text-[var(--fs-text-3)] font-semibold pt-1">
              Output GPIOs ({spec.logicVoltage}V Drive / PWM)
            </div>
            <div className="grid grid-cols-2 gap-1">
              {spec.outputPins.map((pin) => {
                const analogV = simState?.mcuAnalogOutputs?.[pin];
                const high = Boolean(simState?.plcOutputs?.[pin]);
                const active = high || (analogV !== undefined && analogV > 0.05);
                const labelV =
                  analogV !== undefined
                    ? `${analogV.toFixed(1)}V`
                    : high
                      ? `${spec.logicVoltage}V`
                      : '0V';
                return (
                  <div
                    key={pin}
                    className={`flex items-center justify-between px-1.5 py-0.5 rounded border text-[10px] font-mono tabular-nums ${
                      active
                        ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                        : 'bg-[var(--fs-elevated)] border-[var(--fs-border)] text-[var(--fs-text-3)]'
                    }`}
                  >
                    <span>{pin}</span>
                    <span>{labelV}</span>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })()}
    </div>
  );
};
