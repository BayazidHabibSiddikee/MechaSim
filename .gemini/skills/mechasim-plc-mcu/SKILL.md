---
name: mechasim-plc-mcu
description: PLC Ladder/Structured Text and Microcontroller (ESP32, Arduino Uno, STM32) co-simulation workflows in MechaSim / Fluidsim-Linux.
---

# MechaSim PLC & Microcontroller Co-Simulation

Grounded in Chapters 4 & 5 of `docs/MechaSim_Complete_Manual.pdf`.

## 1. PLC Ladder & Structured Text
- Write Ladder Logic or Structured Text in `PlcEditorDrawer`.
- Map digital inputs `I0.0–I0.7` to physical/fluid sensors (e.g., `limit_switch_no`, `limit_switch_nc`, pressure sensors).
- Map digital outputs `Q0.0–Q0.7` to solenoids and actuators.
- Inspect scan-cycle timing, timers (`TON`/`TOF`), counters (`CTU`/`CTD`), and interlocks in `PlcTimingDiagramView`.

## 2. Microcontrollers (ESP32, Arduino Uno, STM32)
- Edit C++/Arduino sketches in `McuIdeDrawer`.
- Compile and flash virtual firmware to `ESP32`, `Arduino Uno`, or `STM32` targets.
- GPIO, PWM, and ADC pins couple directly to electrical circuit nodes.
- Inspect live serial output in `SimSerialMonitorPanel`.
