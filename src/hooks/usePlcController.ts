import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { PLCEngine } from '../plc/PLCEngine';
import { PLC_TEMPLATES, lintPLCProgram } from '../plc/editorUtils';
import { ForceValue, PLCMemory, PLCProgram, ScanTelemetry } from '../plc/types';
import { CircuitComponent, SimulationSnapshot } from '../types/circuit';
import { CYLINDER_TYPES, DIRECTIONAL_VALVE_TYPES } from '../symbols/catalog';

export interface UsePlcControllerOptions {
  components: CircuitComponent[];
  simSnapshot: SimulationSnapshot | null;
  simRunning: boolean;
  onDriveValve?: (compId: string, valvePos: number, actuated: boolean) => void;
  onStatus?: (msg: string) => void;
}

export function usePlcController({
  components,
  simSnapshot,
  simRunning,
  onDriveValve,
  onStatus,
}: UsePlcControllerOptions) {
  const engineRef = useRef<PLCEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = new PLCEngine(8, 8);
  }

  const [program, setProgram] = useState<PLCProgram>(() => PLC_TEMPLATES[0].program);
  const [plcRunning, setPlcRunning] = useState(false);
  const [forces, setForces] = useState<Record<string, ForceValue>>({});
  const [memory, setMemory] = useState<PLCMemory>(() => engineRef.current!.snapshotMemory());
  const [telemetry, setTelemetry] = useState<ScanTelemetry>(() => ({
    ...engineRef.current!.lastTelemetry,
  }));

  const refs = useRef({ components, simSnapshot, program, onDriveValve, onStatus });
  refs.current = { components, simSnapshot, program, onDriveValve, onStatus };

  const warnings = useMemo(() => lintPLCProgram(program), [program]);

  const executeScan = useCallback((dtMs: number) => {
    const engine = engineRef.current!;
    const { components: comps, simSnapshot: snap, program: prog, onDriveValve: drive } = refs.current;

    // Sample physical plant sensors from live fluid simulation snapshot
    const primaryCyl = comps.find((c) => CYLINDER_TYPES.has(c.type));
    const cylExt = primaryCyl ? (snap?.componentStates[primaryCyl.id]?.position ?? 0) : 0;

    const analogInputsV: Record<string, number> = {
      'I0.0': 0, // Start pushbutton (drive via Force Table or schematic switch)
      'I0.1': 24, // NC E-Stop healthy by default
      'I0.2': cylExt <= 0.02 ? 24 : 0, // Home reed switch a0
      'I0.3': cylExt >= 0.98 ? 24 : 0, // Extended reed switch a1
    };

    // Map E-Stop NC mushroom from schematic when present
    const estop = comps.find((c) => c.type === 'estop_nc');
    if (estop) {
      analogInputsV['I0.1'] = estop.properties.actuated ? 0 : 24;
    }

    // Map toggle/push switches in the schematic into I0.0 (and I0.4+ for additional switches)
    const switches = comps.filter(
      (c) => c.type === 'switch_toggle' || c.type === 'switch_push' || c.type === 'switch_push_nc'
    );
    if (switches[0]) {
      const closed =
        switches[0].type === 'switch_push_nc'
          ? !Boolean(switches[0].properties.actuated)
          : Boolean(switches[0].properties.actuated);
      analogInputsV['I0.0'] = closed ? 24 : 0;
    }

    // Map explicitly addressed or energized industrial sensors into PLC inputs (I0.4..I0.7 by default or user plc_input)
    let autoSensorIdx = 4;
    for (const c of comps) {
      const explicitPin = String(c.properties.plc_input ?? '').trim().toUpperCase();
      const targetPin =
        /^I\d+\.\d+$/.test(explicitPin)
          ? explicitPin
          : autoSensorIdx <= 7 &&
              (c.type === 'inductive_sensor' ||
                c.type === 'capacitive_sensor' ||
                c.type === 'optical_sensor' ||
                c.type === 'laser_sensor')
            ? `I0.${autoSensorIdx++}`
            : '';
      if (!targetPin) continue;
      const st = snap?.componentStates[c.id];
      const active = st ? Boolean(st.actuated || st.open || st.energized) : Boolean(c.properties.actuated);
      analogInputsV[targetPin] = active ? 24 : 0;
    }

    const outV = engine.scan(prog, analogInputsV, dtMs);
    setMemory(engine.snapshotMemory());
    setTelemetry({ ...engine.lastTelemetry, nodePower: { ...engine.lastTelemetry.nodePower } });

    // Drive linked directional valves (Q0.0 -> Extend/Y1, Q0.1 -> Retract/Y2)
    if (engine.running && drive) {
      const y1 = (outV['Q0.0'] ?? 0) >= 15;
      const y2 = (outV['Q0.1'] ?? 0) >= 15;
      const valve = comps.find((c) => DIRECTIONAL_VALVE_TYPES.has(c.type));
      if (valve) {
        const curPos = Number(valve.properties.valve_pos ?? (valve.properties.actuated ? 1 : 0));
        let desiredPos = curPos;
        if (valve.type === 'valve_4_3' || valve.type === 'valve_5_3') {
          desiredPos = y1 && !y2 ? 1 : y2 && !y1 ? -1 : 0;
        } else if (valve.type === 'valve_5_2_bistable') {
          if (y1 && !y2) desiredPos = 1;
          else if (y2 && !y1) desiredPos = 0;
        } else {
          desiredPos = y1 && !y2 ? 1 : 0;
        }
        if (curPos !== desiredPos) {
          drive(valve.id, desiredPos, desiredPos !== 0);
        }
      }
    }
  }, []);

  // Periodic PLC scan loop when PLC is in RUN mode
  useEffect(() => {
    if (!plcRunning) return;
    const intervalMs = 50;
    const id = window.setInterval(() => {
      executeScan(intervalMs);
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [plcRunning, executeScan]);

  const togglePlcRun = useCallback(() => {
    const engine = engineRef.current!;
    if (engine.running) {
      engine.stop();
      setPlcRunning(false);
      executeScan(10);
      refs.current.onStatus?.('PLC switched to STOP (all outputs fail-safe 0V)');
    } else {
      engine.start();
      setPlcRunning(true);
      executeScan(10);
      refs.current.onStatus?.('PLC switched to RUN — Ladder Logic scanning live');
    }
  }, [executeScan]);

  const singleScan = useCallback(() => {
    const engine = engineRef.current!;
    const wasRunning = engine.running;
    if (!wasRunning) engine.start();
    executeScan(10);
    if (!wasRunning) {
      // Keep outputs latched visually for inspection during single-scan stepping
      setPlcRunning(false);
    }
    refs.current.onStatus?.(`Executed 1 PLC scan cycle (10ms) — Scan #${engine.lastTelemetry.scanCount}`);
  }, [executeScan]);

  const resetPlc = useCallback(() => {
    const engine = engineRef.current!;
    engine.reset();
    setMemory(engine.snapshotMemory());
    setTelemetry({ ...engine.lastTelemetry });
    refs.current.onStatus?.('Reset PLC memory (I/Q/M/T/C)');
  }, []);

  const setForce = useCallback(
    (address: string, mode: ForceValue) => {
      engineRef.current!.setForce(address, mode);
      setForces((prev) => {
        const next = { ...prev };
        if (mode === 'AUTO') delete next[address];
        else next[address] = mode;
        return next;
      });
      if (engineRef.current!.running) executeScan(10);
    },
    [executeScan]
  );

  const loadTemplate = useCallback((templateId: string) => {
    const tpl = PLC_TEMPLATES.find((t) => t.id === templateId);
    if (!tpl) return;
    engineRef.current!.reset();
    setProgram(tpl.program);
    setMemory(engineRef.current!.snapshotMemory());
    setTelemetry({ ...engineRef.current!.lastTelemetry });
    refs.current.onStatus?.(`Loaded PLC template: ${tpl.title}`);
  }, []);

  return {
    program,
    setProgram,
    memory,
    telemetry,
    warnings,
    forces,
    plcRunning,
    togglePlcRun,
    singleScan,
    resetPlc,
    setForce,
    loadTemplate,
  };
}
