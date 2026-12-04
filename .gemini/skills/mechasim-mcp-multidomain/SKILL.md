---
name: mechasim-mcp-multidomain
description: Workspace basics, MCP Server for AI agents (src/mcp/server.ts), and unified multi-domain PLC + MCU + Pneumatic + Hydraulic system integration in MechaSim / Fluidsim-Linux.
---

# MechaSim MCP Server & Multi-Domain Integration

Grounded in Chapters 1, 9 & 10 of `docs/MechaSim_Complete_Manual.pdf`.

## 1. Workspace & Schematic Basics
- Start dev server: `npm run dev` on `http://127.0.0.1:3000`.
- Canvas navigation: drag-and-drop from Symbol Library Panel, `Space` or middle-mouse to pan, scroll to zoom, toggle snap-to-grid.
- Annotations: press `T` to place `text_label` boxes; double-click to edit inline.
- Wire layers: toggle visibility by domain (`pneumatic`, `hydraulic`, `electrical`, `plc`).

## 2. MCP Server for AI Agents
- Start the stdio JSON-RPC MCP server:
  ```bash
  npx tsx src/mcp/server.ts
  ```
- Exposed tools: `list_components`, `validate_circuit`, `run_simulation`, `run_erc_and_coverage`, `run_validation_suite`.

## 3. Merging PLC + MCU + Pneumatic + Hydraulic Systems
1. **Control-to-Actuator Drive**: Connect PLC digital outputs (`Q0.0–Q0.7`) and ESP32 GPIO/PWM pins through optocouplers or MOSFET drivers (`IRLZ44N`) to 24V solenoid directional valves.
2. **Closed-Loop Feedback**: Cylinders actuate mechanical loads and trip `limit_switch_no`/`limit_switch_nc` or pressure sensors, feeding back into PLC inputs (`I0.0–I0.7`) and ESP32 ADC pins.
3. **End-to-End Verification**: Run `runCircuitErc()` to verify voltage levels (3.3V MCU vs 24V PLC/Solenoid) before running live co-simulation across all domains.
