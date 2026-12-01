import { describe, expect, it } from 'vitest';
import { CIRCUIT_PRESETS } from '../presets/circuits';
import { validateCircuitData } from '../core/validation/circuitSchema';
import { validateCircuit } from '../engine/validator';
import { FluidSimEngine } from '../engine/simulation';
import {
  computeCapacitanceUfForCutoff,
  computeLcCutoffHz,
  simulatePvInverter,
} from '../engine/pvInverterAnalysis';
import { discoverScopeChannels, pushStepFrames, ScopeRingBuffer } from '../engine/scopeStream';
import { buildWireVisualTopology } from '../utils/wireRouter';
import { rebuildConnections } from '../hooks/useHistoryManager';
import { CircuitComponent } from '../types/circuit';

function boxesOverlap(a: CircuitComponent, b: CircuitComponent): boolean {
  return (
    a.x < b.x + b.width &&
    a.x + a.width > b.x &&
    a.y < b.y + b.height &&
    a.y + a.height > b.y
  );
}

describe('Single-Phase PV Inverter Design & Harmonic Analysis (MTE 3201)', () => {
  it('registers pv_single_phase_inverter preset with valid schema, wiring, and non-overlapping layout', () => {
    const preset = CIRCUIT_PRESETS.find((p) => p.id === 'pv_single_phase_inverter');
    expect(preset).toBeDefined();
    if (!preset) return;

    const schemaRes = validateCircuitData(preset.data);
    expect(schemaRes.valid, `Schema errors: ${schemaRes.errors.join(', ')}`).toBe(true);

    const issues = validateCircuit(preset.data.components, preset.data.connections, preset.mode);
    const errors = issues.filter((i) => i.level === 'error');
    expect(errors, `Validator errors: ${errors.map((e) => e.message).join('; ')}`).toHaveLength(0);

    for (let i = 0; i < preset.data.components.length; i++) {
      for (let j = i + 1; j < preset.data.components.length; j++) {
        const a = preset.data.components[i];
        const b = preset.data.components[j];
        expect(boxesOverlap(a, b), `Components ${a.id} and ${b.id} overlap`).toBe(false);
      }
    }

    // Verify bottom label zones of electrical components do not collide with lower component bodies
    const nonLabelComps = preset.data.components.filter(
      (c) => c.type !== 'text_label' && c.type !== 'sticky_note'
    );
    const hasBottomPortTypes = new Set(['dc_supply', 'cap_electrolytic', 'wattmeter', 'oscilloscope_2ch', 'voltage_probe']);
    for (const a of nonLabelComps) {
      const labelY = a.y + a.height + (hasBottomPortTypes.has(a.type) ? 25 : 13);
      const labelBox: CircuitComponent = {
        ...a,
        x: a.x + a.width / 2 - 55,
        y: labelY - 10,
        width: 110,
        height: 14,
      };
      for (const b of preset.data.components) {
        if (b.id === a.id || b.type === 'text_label') continue;
        expect(
          boxesOverlap(labelBox, b),
          `Label of ${a.id} (${labelBox.x},${labelBox.y}) overlaps component ${b.id}`
        ).toBe(false);
      }
    }

    // Verify vsi_bridge::IN (EN) is NOT shorted to DC-
    const inWiredToNeg = preset.data.connections.some(
      (c) =>
        (c.from_component === 'vsi_bridge' && c.from_port === 'IN') ||
        (c.to_component === 'vsi_bridge' && c.to_port === 'IN')
    );
    expect(inWiredToNeg).toBe(false);
  });

  it('Q1: computes analytical ma, LC filter capacitance C, and verifies 600V / 20A switch +20% safety margin', () => {
    const res = simulatePvInverter({
      vdc: 400,
      f1Hz: 50,
      fsHz: 10000,
      deadTimeUs: 2,
      ma: (Math.SQRT2 * 230) / 400,
      scheme: 'unipolar',
      filterEnabled: true,
      loadMode: 'A',
      tSimSec: 0.3,
    });

    // Q1 analytical modulation index ma = sqrt(2)*230/400 ≈ 0.8132
    expect(res.metrics.maIdealFor230V).toBeCloseTo(0.8132, 3);
    expect(res.metrics.solverStepUs).toBeLessThanOrEqual(0.5);
    // Switch stress with 20% margin: 400 * 1.2 = 480 V <= 600 V, 1.2 * Ipk < 20 A
    expect(res.metrics.vSwitchReqV).toBeCloseTo(480, 1);
    expect(res.metrics.switchVoltageOk).toBe(true);
    expect(res.metrics.switchCurrentOk).toBe(true);

    // Q4 capacitance calculation for L = 2 mH, fc = 1 kHz
    const cUf = computeCapacitanceUfForCutoff(2, 1000);
    expect(cUf).toBeCloseTo(12.665, 2);
    expect(computeLcCutoffHz(2, cUf)).toBeCloseTo(1000, 0);
  });

  it('Q2 & Q3: shows Load B R-L current smoothing, Unipolar < Bipolar THDv, and dead-time gate pulses (G1–G4)', () => {
    const unipolarLoadA = simulatePvInverter({
      vdc: 400,
      f1Hz: 50,
      fsHz: 10000,
      deadTimeUs: 2,
      ma: 0.8132,
      scheme: 'unipolar',
      filterEnabled: false,
      loadMode: 'A',
      tSimSec: 0.3,
    });

    const unipolarLoadB = simulatePvInverter({
      vdc: 400,
      f1Hz: 50,
      fsHz: 10000,
      deadTimeUs: 2,
      ma: 0.8132,
      scheme: 'unipolar',
      filterEnabled: false,
      loadMode: 'B',
      tSimSec: 0.3,
    });

    const bipolarLoadA = simulatePvInverter({
      vdc: 400,
      f1Hz: 50,
      fsHz: 10000,
      deadTimeUs: 2,
      ma: 0.8132,
      scheme: 'bipolar',
      filterEnabled: false,
      loadMode: 'A',
      tSimSec: 0.3,
    });

    // Q2: Inductive Load B (20 Ohm + 35 mH) acts as a low-pass current filter -> drastically lower iLoad THD
    expect(unipolarLoadB.metrics.iLoadThdPct).toBeLessThan(unipolarLoadA.metrics.iLoadThdPct * 0.2);
    expect(unipolarLoadB.metrics.iLoadThdPct).toBeLessThan(5);

    // Q2: 4-channel gate pulses show zero shoot-through overlap and nonzero dead-time blanking (G1=0 && G4=0)
    expect(unipolarLoadA.gatePulsePreview.length).toBeGreaterThanOrEqual(200);
    const hasLegADeadTime = unipolarLoadA.gatePulsePreview.some((g) => g.g1 === 0 && g.g4 === 0);
    const hasLegBDeadTime = unipolarLoadA.gatePulsePreview.some((g) => g.g3 === 0 && g.g2 === 0);
    const anyLegAShootThrough = unipolarLoadA.gatePulsePreview.some((g) => g.g1 > 0 && g.g4 > 0);
    const anyLegBShootThrough = unipolarLoadA.gatePulsePreview.some((g) => g.g3 > 0 && g.g2 > 0);
    expect(hasLegADeadTime).toBe(true);
    expect(hasLegBDeadTime).toBe(true);
    expect(anyLegAShootThrough).toBe(false);
    expect(anyLegBShootThrough).toBe(false);

    // Q3: Unipolar SPWM cancels odd carrier-group sidebands at fs -> much lower pre-filter THDv than Bipolar SPWM
    expect(unipolarLoadA.metrics.vInvThdPct).toBeLessThan(bipolarLoadA.metrics.vInvThdPct);
    expect(unipolarLoadA.metrics.vInvThdPct).toBeGreaterThan(25);
    expect(bipolarLoadA.metrics.vInvThdPct).toBeGreaterThan(70);
    expect(unipolarLoadA.metrics.fftWindowCycles).toBe(5);
    expect(unipolarLoadA.metrics.vInvFundRms).toBeGreaterThan(200);
  });

  it('Q4 & Q5: LC filter reduces THDv < 5% for Loads A/B and captures Vdc=320V under-voltage behavior', () => {
    const filteredA = simulatePvInverter({
      vdc: 400,
      scheme: 'unipolar',
      filterEnabled: true,
      loadMode: 'A',
      ma: 0.865, // dead-time compensated modulation at td=2us, fs=10kHz
      tSimSec: 0.3,
    });
    const filteredB = simulatePvInverter({
      vdc: 400,
      scheme: 'unipolar',
      filterEnabled: true,
      loadMode: 'B',
      ma: 0.865,
      tSimSec: 0.3,
    });
    const lowVdcA = simulatePvInverter({
      vdc: 320,
      scheme: 'unipolar',
      filterEnabled: true,
      loadMode: 'A',
      ma: 0.865,
      tSimSec: 0.3,
    });

    expect(filteredA.metrics.vOutThdPct).toBeLessThan(5);
    expect(filteredA.metrics.vOutRms).toBeGreaterThanOrEqual(226);
    expect(filteredA.metrics.vOutRms).toBeLessThanOrEqual(234);
    expect(filteredA.metrics.iLoadPk).toBeGreaterThan(11.5);
    expect(filteredA.metrics.iLoadPk).toBeLessThan(13.2);
    // Open-loop td=2us dead time injects theoretical ΔV3 ≈ (4/3π)*(2*td*fs*Vdc)/V1pk ≈ 2.09% (realistic non-ideal H3)
    expect(filteredA.metrics.vOutH3Pct).toBeGreaterThan(1.5);
    expect(filteredA.metrics.vOutH3Pct).toBeLessThan(2.5);
    expect(filteredA.metrics.targetVoltageOk).toBe(true);
    expect(filteredA.metrics.targetThdOk).toBe(true);
    expect(filteredA.metrics.targetH3Ok).toBe(false);

    // Ideal zero-dead-time switch model meets V3/V1 < 1% strictly
    const idealNoDeadTimeA = simulatePvInverter({
      vdc: 400,
      scheme: 'unipolar',
      filterEnabled: true,
      loadMode: 'A',
      deadTimeUs: 0,
      ma: (Math.SQRT2 * 230) / 400,
      tSimSec: 0.3,
    });
    expect(idealNoDeadTimeA.metrics.vOutH3Pct).toBeLessThan(1.0);
    expect(idealNoDeadTimeA.metrics.targetH3Ok).toBe(true);
    expect(idealNoDeadTimeA.metrics.allTargetsMet).toBe(true);

    expect(filteredB.metrics.vOutThdPct).toBeLessThan(5);
    expect(filteredB.metrics.targetVoltageOk).toBe(true);
    expect(filteredB.metrics.targetThdOk).toBe(true);

    // At Vdc = 320 V with fixed ma, Vo drops below 230 V - 5% (218.5 V)
    expect(lowVdcA.metrics.vOutRms).toBeLessThan(218.5);
    expect(lowVdcA.metrics.targetVoltageOk).toBe(false);
  });

  it('simulates full wired preset end-to-end across filter bypass, Load B toggle, 320V drop & scope streaming', () => {
    const preset = CIRCUIT_PRESETS.find((p) => p.id === 'pv_single_phase_inverter')!;
    const comps: CircuitComponent[] = structuredClone(preset.data.components);
    const conns = structuredClone(preset.data.connections);

    const engine = new FluidSimEngine();
    const snapFilteredA = engine.step(comps, conns);
    const mA = snapFilteredA.componentStates.vsi_bridge?.pvInverterMetrics;
    expect(mA).toBeDefined();
    expect(mA!.filterEnabled).toBe(true);
    expect(mA!.filterCConnected).toBe(true);
    expect(mA!.loadOpen).toBe(false);
    expect(mA!.loadMode).toBe('A');
    expect(mA!.vOutRms).toBeGreaterThanOrEqual(226);
    expect(mA!.vOutRms).toBeLessThanOrEqual(234);
    expect(mA!.targetVoltageOk).toBe(true);
    expect(mA!.vOutThdPct).toBeLessThan(5);
    expect(snapFilteredA.componentStates.vm_dc?.measuredValue).toBeCloseTo(400, 0);
    expect(snapFilteredA.componentStates.vm_out?.measuredValue).toBeCloseTo(mA!.vOutRms, 1);
    expect(snapFilteredA.componentStates.amm_load?.measuredValue).toBeCloseTo(mA!.iLoadRms, 2);
    expect(snapFilteredA.componentStates.watt_load?.measuredValue).toBeCloseTo(mA!.pLoadW, 0);
    expect(snapFilteredA.componentStates.xbp_lc?.measuredValue).toBeLessThan(-15);

    // Scope channel discovery + sub-cycle waveform generation across two consecutive steps
    const channels = discoverScopeChannels(comps, snapFilteredA);
    expect(channels.some((c) => c.id === 'vsi_bridge::vInv')).toBe(true);
    expect(channels.some((c) => c.id === 'vsi_bridge::voltage')).toBe(true);
    expect(channels.some((c) => c.id === 'vsi_bridge::currentA')).toBe(true);
    expect(channels.some((c) => c.id === 'vsi_bridge::g1')).toBe(true);
    expect(channels.some((c) => c.id === 'vsi_bridge::g4')).toBe(true);
    expect(channels.some((c) => c.id === 'vsi_bridge::g3')).toBe(true);
    expect(channels.some((c) => c.id === 'vsi_bridge::g2')).toBe(true);
    const xscCh1 = channels.find((c) => c.id === 'xsc_pv::ch1');
    expect(xscCh1).toBeDefined();
    expect(xscCh1!.maxRange).toBeGreaterThanOrEqual(480);

    const snapFilteredA2 = engine.step(comps, conns);
    const ring = new ScopeRingBuffer(4800);
    pushStepFrames(ring, snapFilteredA, snapFilteredA2, comps, 0.02, 160, conns);
    const frames = ring.getFrames();
    expect(frames.length).toBeGreaterThanOrEqual(800);
    const maxVOutWave = Math.max(...frames.map((f) => Math.abs(f.values['vsi_bridge::voltage'] ?? 0)));
    expect(maxVOutWave).toBeGreaterThan(250);

    // Toggle DPDT filter switch OFF (Bypass)
    const swFilter = comps.find((c) => c.id === 'sw_filter')!;
    swFilter.properties.actuated = false;
    const snapBypass = engine.step(comps, conns);
    const mBypass = snapBypass.componentStates.vsi_bridge?.pvInverterMetrics!;
    expect(mBypass.filterEnabled).toBe(false);
    expect(mBypass.vOutThdPct).toBeGreaterThan(25);
    expect(snapBypass.componentStates.vm_out?.measuredValue).toBeCloseTo(mBypass.vInvRms, 1);

    // Re-enable filter and switch SPDT Load selector to Load B (20 Ohm + 35 mH)
    swFilter.properties.actuated = true;
    const swLoad = comps.find((c) => c.id === 'sw_load')!;
    swLoad.properties.actuated = true;
    const snapLoadB = engine.step(comps, conns);
    const mB = snapLoadB.componentStates.vsi_bridge?.pvInverterMetrics!;
    expect(mB.loadMode).toBe('B');
    expect(mB.vOutThdPct).toBeLessThan(5);
    expect(mB.iLoadThdPct).toBeLessThan(2);

    // Drop PV DC Link voltage from 400V to 320V on Load A
    swLoad.properties.actuated = false;
    const pvDc = comps.find((c) => c.id === 'pv_dc')!;
    pvDc.properties.voltage = 320;
    const snap320 = engine.step(comps, conns);
    const m320 = snap320.componentStates.vsi_bridge?.pvInverterMetrics!;
    expect(m320.vdc).toBe(320);
    expect(snap320.componentStates.vm_dc?.measuredValue).toBeCloseTo(320, 0);
    expect(m320.targetVoltageOk).toBe(false);
  });

  it('rejects spoofed readings when meters are floating/miswired or Cf is in series with voltmeter', () => {
    const preset = CIRCUIT_PRESETS.find((p) => p.id === 'pv_single_phase_inverter')!;
    const engine = new FluidSimEngine();

    // 1. Disconnecting vm_dc '-' lead drops Vdc Bus Meter to 0 V
    const compsNoVmDcMinus = structuredClone(preset.data.components);
    const connsNoVmDcMinus = preset.data.connections.filter(
      (c) =>
        !(c.from_component === 'vm_dc' && c.from_port === '-') &&
        !(c.to_component === 'vm_dc' && c.to_port === '-')
    );
    const snapNoVmDc = engine.step(compsNoVmDcMinus, connsNoVmDcMinus);
    expect(snapNoVmDc.componentStates.vm_dc?.measuredValue).toBe(0);

    // 2. Disconnecting ip_load 'OUT' opens load chain -> Iload = 0, ammeter = 0, wattmeter = 0
    const compsOpenProbe = structuredClone(preset.data.components);
    const connsOpenProbe = preset.data.connections.filter(
      (c) =>
        !(c.from_component === 'ip_load' && c.from_port === 'OUT') &&
        !(c.to_component === 'ip_load' && c.to_port === 'OUT')
    );
    const snapOpenProbe = engine.step(compsOpenProbe, connsOpenProbe);
    expect(snapOpenProbe.componentStates.ip_load?.measuredValue ?? 0).toBe(0);
    expect(snapOpenProbe.componentStates.amm_load?.measuredValue ?? 0).toBe(0);
    expect(snapOpenProbe.componentStates.watt_load?.measuredValue ?? 0).toBe(0);
    expect(snapOpenProbe.componentStates.vsi_bridge?.pvInverterMetrics?.loadOpen).toBe(true);

    // 3. Disconnecting Cf '+' (or bypass switch) breaks LC filter shunt connection
    const compsOpenCf = structuredClone(preset.data.components);
    const connsOpenCf = preset.data.connections.filter(
      (c) =>
        !(c.from_component === 'cf_cap' && c.from_port === '+') &&
        !(c.to_component === 'cf_cap' && c.to_port === '+')
    );
    const snapOpenCf = engine.step(compsOpenCf, connsOpenCf);
    const mOpenCf = snapOpenCf.componentStates.vsi_bridge?.pvInverterMetrics!;
    expect(mOpenCf.filterCConnected).toBe(false);
    expect(mOpenCf.vOutThdPct).toBeGreaterThan(5);
  });

  it('Q5 active dead-time compensation restores Vo ≈ 230V and V3/V1 < 1% at td = 2µs, ma = 0.8132', () => {
    const compRes = simulatePvInverter({
      vdc: 400,
      f1Hz: 50,
      fsHz: 10000,
      deadTimeUs: 2,
      deadTimeComp: true,
      ma: (Math.SQRT2 * 230) / 400,
      scheme: 'unipolar',
      filterEnabled: true,
      loadMode: 'A',
      tSimSec: 0.3,
    });

    expect(compRes.metrics.deadTimeComp).toBe(true);
    expect(compRes.metrics.vOutRms).toBeGreaterThanOrEqual(226);
    expect(compRes.metrics.vOutRms).toBeLessThanOrEqual(234);
    expect(compRes.metrics.vOutThdPct).toBeLessThan(5);
    expect(compRes.metrics.vOutH3Pct).toBeLessThan(1.0);
    expect(compRes.metrics.targetVoltageOk).toBe(true);
    expect(compRes.metrics.targetThdOk).toBe(true);
    expect(compRes.metrics.targetH3Ok).toBe(true);
    expect(compRes.metrics.allTargetsMet).toBe(true);

    // End-to-end circuit simulation honors dead_time_comp: true on vsi_bridge
    const preset = CIRCUIT_PRESETS.find((p) => p.id === 'pv_single_phase_inverter')!;
    const comps: CircuitComponent[] = structuredClone(preset.data.components);
    const vsi = comps.find((c) => c.id === 'vsi_bridge')!;
    vsi.properties.mod_index = 0.8132;
    vsi.properties.dead_time_comp = true;
    const engine = new FluidSimEngine();
    const snap = engine.step(comps, preset.data.connections);
    const m = snap.componentStates.vsi_bridge?.pvInverterMetrics!;
    expect(m.deadTimeComp).toBe(true);
    expect(m.vOutRms).toBeGreaterThanOrEqual(226);
    expect(m.vOutRms).toBeLessThanOrEqual(234);
    expect(m.vOutH3Pct).toBeLessThan(1.0);
    expect(m.allTargetsMet).toBe(true);
  });

  it('keeps Cf vertical shunt, consistent 12.67µF labels, and zero orthogonal wire/body/label crossings', () => {
    const preset = CIRCUIT_PRESETS.find((p) => p.id === 'pv_single_phase_inverter')!;
    const { components, connections } = preset.data;

    // Consistent 12.67µF labeling across Stage 3 header, Cf component name, and design note
    const cf = components.find((c) => c.id === 'cf_cap')!;
    const stage3 = components.find((c) => c.id === 'lbl_stage3')!;
    const note = components.find((c) => c.id === 'pv_note')!;
    expect(cf.rotation).toBe(90);
    expect(cf.name).toContain('12.67µF');
    expect(String(stage3.properties.text)).toContain('12.67µF');
    expect(String(note.properties.text)).toContain('12.67µF');

    const getBox = (c: CircuitComponent) => {
      const rot = (((c.rotation || 0) % 360) + 360) % 360;
      const w = rot === 90 || rot === 270 ? c.height : c.width;
      const h = rot === 90 || rot === 270 ? c.width : c.height;
      const cx = c.x + c.width / 2;
      const cy = c.y + c.height / 2;
      return { x1: cx - w / 2, y1: cy - h / 2, x2: cx + w / 2, y2: cy + h / 2 };
    };

    for (const conn of connections) {
      const pts = conn.points || [];
      expect(pts.length).toBeGreaterThanOrEqual(2);
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        const isOrtho = Math.abs(a.x - b.x) <= 1 || Math.abs(a.y - b.y) <= 1;
        expect(isOrtho, `Non-orthogonal segment in ${conn.id}`).toBe(true);

        const sx1 = Math.min(a.x, b.x);
        const sx2 = Math.max(a.x, b.x);
        const sy1 = Math.min(a.y, b.y);
        const sy2 = Math.max(a.y, b.y);
        for (const c of components) {
          if (c.id === conn.from_component || c.id === conn.to_component) continue;
          if (c.type === 'text_label' || c.type === 'sticky_note') continue;
          const box = getBox(c);
          const crossesBody = sx2 > box.x1 + 2 && sx1 < box.x2 - 2 && sy2 > box.y1 + 2 && sy1 < box.y2 - 2;
          expect(crossesBody, `Wire ${conn.id} crosses body of ${c.id}`).toBe(false);
        }
      }
    }

    // Verify zero collinear overlapping wire segments across the entire schematic
    const wireSegments: Array<{ id: string; a: { x: number; y: number }; b: { x: number; y: number } }> = [];
    for (const conn of connections) {
      const pts = conn.points || [];
      for (let i = 0; i < pts.length - 1; i++) {
        wireSegments.push({ id: conn.id, a: pts[i], b: pts[i + 1] });
      }
    }
    for (let i = 0; i < wireSegments.length; i++) {
      for (let j = i + 1; j < wireSegments.length; j++) {
        const s1 = wireSegments[i];
        const s2 = wireSegments[j];
        const h1 = Math.abs(s1.a.y - s1.b.y) < 0.5;
        const h2 = Math.abs(s2.a.y - s2.b.y) < 0.5;
        const v1 = Math.abs(s1.a.x - s1.b.x) < 0.5;
        const v2 = Math.abs(s2.a.x - s2.b.x) < 0.5;
        if (h1 && h2 && Math.abs(s1.a.y - s2.a.y) < 0.5) {
          const overlapX =
            Math.min(Math.max(s1.a.x, s1.b.x), Math.max(s2.a.x, s2.b.x)) -
            Math.max(Math.min(s1.a.x, s1.b.x), Math.min(s2.a.x, s2.b.x));
          expect(overlapX, `Horizontal wire overlap between ${s1.id} and ${s2.id} at y=${s1.a.y}`).toBeLessThanOrEqual(1);
        }
        if (v1 && v2 && Math.abs(s1.a.x - s2.a.x) < 0.5) {
          const overlapY =
            Math.min(Math.max(s1.a.y, s1.b.y), Math.max(s2.a.y, s2.b.y)) -
            Math.max(Math.min(s1.a.y, s1.b.y), Math.min(s2.a.y, s2.b.y));
          expect(overlapY, `Vertical wire overlap between ${s1.id} and ${s2.id} at x=${s1.a.x}`).toBeLessThanOrEqual(1);
        }
      }
    }

    const topo = buildWireVisualTopology(connections, 6);
    expect(topo.junctionDots.length).toBeGreaterThanOrEqual(18);

    const rebuilt = rebuildConnections(components, connections, 20);
    expect(rebuilt.map((c) => c.points)).toEqual(connections.map((c) => c.points));
  });
});

