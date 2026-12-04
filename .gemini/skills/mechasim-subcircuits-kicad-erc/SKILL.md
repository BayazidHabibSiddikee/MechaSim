---
name: mechasim-subcircuits-kicad-erc
description: Hierarchical subcircuits, KiCad (.kicad_sch) import/export, and SKiDL-style ERC & analytical benchmark validation in MechaSim / Fluidsim-Linux.
---

# MechaSim Subcircuits, KiCad & ERC Validation

Grounded in Chapters 6, 7 & 8 of `docs/MechaSim_Complete_Manual.pdf`.

## 1. Hierarchical Subcircuits
- Build reusable custom logic blocks in `src/engine/subcircuit.ts` with explicit input/output ports and nested `SUBCIRCUIT` instances.
- Reference milestone: four Full Adder subcircuits compose a 4-bit ripple-carry adder verified exhaustively across all 512 input combinations.

## 2. KiCad Interoperability
- **Export**: Use `exportCircuitToKiCadSch(circuit)` in `src/core/ecad/kicadBridge.ts` to generate valid KiCad 8 S-expression (`.kicad_sch`) schematics.
- **Import**: Use `importKiCadSchematic()` to parse KiCad schematics back into MechaSim components and nets while flagging unmapped ICs.

## 3. Validation & ERC Lab
- Run `runCircuitErc()` (SKiDL-style ERC) to detect:
  - 3.3V / 5V / 24V ESP32 GPIO overvoltage
  - Output-vs-output drive contention
  - GPIO overcurrent
  - Floating MOSFET gates
  - Missing `GND` reference
- Run `runReferenceValidationSuite()` to verify the 7 live solver benchmarks against closed-form analytical truth.
