---
name: mechasim-mcp-multidomain
description: MechaSim workspace basics, the local MCP server, and multi-domain PLC + MCU + Pneumatic + Hydraulic circuit integration.
---

# MechaSim MCP Server & Multi-Domain Integration

Grounded in the MechaSim repository documentation and supported simulator APIs.

## 1. Workspace & Schematic Basics
- Start the dev server: \`npm run dev\` on \`http://127.0.0.1:3000\`.
- Canvas navigation: drag-and-drop from the Symbol Library Panel, \`Space\` or middle-mouse to pan, scroll to zoom, and toggle snap-to-grid.
- Annotations: press \`T\` to place \`text_label\` boxes; double-click to edit inline.
- Wire layers: toggle visibility by domain (\`pneumatic\`, \`hydraulic\`, \`electrical\`, \`plc\`).

## 2. MCP Server for AI Agents
- Install dependencies: \`npm ci\`.
- Start the local stdio MCP server: \`npm run mcp\`.
- Client configuration and tool contracts: \`docs/MCP_SERVER.md\`.
- Exposed tools: \`get_mechasim_info\`, \`list_components\`, \`validate_circuit\`, \`run_simulation\`, \`run_erc_and_coverage\`, and \`run_validation_suite\`.
- The stdio process is intended to be spawned by an MCP client. Do not write normal logs to stdout.
- This release does not yet expose SPICE, PCB fabrication, or remote HTTP tools. Do not claim those capabilities are available through MCP.

## 3. Merging PLC + MCU + Pneumatic + Hydraulic Systems
1. **Control-to-Actuator Drive**: Connect PLC digital outputs (\`Q0.0–Q0.7\`) and ESP32 GPIO/PWM pins through suitable optocouplers or MOSFET drivers to 24V solenoid directional valves.
2. **Closed-Loop Feedback**: Cylinders actuate mechanical loads and trip \`limit_switch_no\`/\`limit_switch_nc\` or pressure sensors, feeding back into PLC inputs (\`I0.0–I0.7\`) and ESP32 ADC pins.
3. **End-to-End Verification**: Use the schematic ERC tool to inspect supported electrical conflicts, then run the multi-domain simulator. Treat behavioral model limitations as part of every engineering conclusion.
