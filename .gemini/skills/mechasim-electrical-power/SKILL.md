---
name: mechasim-electrical-power
description: Electrical, electronics, and power electronics workflows in MechaSim / Fluidsim-Linux: nodal electrical solver, SPWM inverters & FFT spectra, and SPICE/PCB workbench.
---

# MechaSim Electrical, Electronics & Power

Grounded in Chapter 3 of `docs/MechaSim_Complete_Manual.pdf`.

## 1. Nodal Electrical Solver
- Solves DC/AC circuits, voltage dividers, RC/RLC transients, diodes, MOSFETs, op-amps, and controlled sources (`src/engine/electricalSolver.ts`).
- Always include a ground (`GND`) reference node to avoid singular matrices and ERC errors.

## 2. Power Electronics & FFT
- Use the **Power Electronics Modal** to analyze:
  - Single-phase and three-phase inverters
  - SPWM modulation index
  - Dead-time compensation
  - Harmonic FFT spectra

## 3. SPICE & PCB Workbench
- Launch `SpicePcbWorkbenchModal` for:
  - Monte Carlo parameter sweeps
  - SPICE netlist export
  - PCB layout inspection
