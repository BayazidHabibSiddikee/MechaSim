# SCHEMA.md — Circuit JSON & Simulation State Contracts

## 1. Circuit File Schema (`CircuitData` v1)
Validated strictly on import by `src/core/validation/circuitSchema.ts`.

```json
{
  "name": "Double-Acting Hydraulic Cylinder",
  "mode": "hydraulic",
  "components": [
    {
      "id": "cyl1",
      "type": "cylinder_double",
      "name": "Double-Acting Cylinder 1",
      "x": 360,
      "y": 120,
      "width": 140,
      "height": 64,
      "rotation": 0,
      "properties": {
        "bore": 50,
        "stroke": 200,
        "rod_diameter": 20,
        "mass": 4,
        "load_force": 0,
        "friction": 40
      }
    }
  ],
  "connections": [
    {
      "id": "conn_1",
      "from_component": "val1",
      "from_port": "A",
      "to_component": "cyl1",
      "to_port": "A",
      "points": [{ "x": 408, "y": 260 }, { "x": 408, "y": 222 }, { "x": 395, "y": 222 }, { "x": 395, "y": 184 }]
    }
  ]
}
```

### Validation Rules
- `components`: Required array. Each component must have:
  - `id`: Non-empty unique string.
  - `type`: Must exist in `SYMBOL_MAP`.
  - `name`: Non-empty string.
  - `x`, `y`: Finite numbers.
  - `width`, `height`: Finite numbers `> 0`.
  - `rotation`: Must be `0 | 90 | 180 | 270`.
  - `properties`: Plain object whose values are `number | string | boolean`.
- `connections`: Required array. Each connection must have:
  - `id`: Non-empty unique string.
  - `from_component`, `to_component`: Must reference existing component IDs in `components`.
  - `from_port`, `to_port`: Must resolve via strict `findPortOnComponent()` (NO fallback to `ports[0]`).
  - `points`: Optional array of `{ x: number, y: number }` finite points (recomputed cleanly on load).
- `mode`: Optional `'hydraulic' | 'pneumatic'`.

## 2. Port Resolution Contract
- Every symbol in `SYMBOL_LIST` declares explicit `PortDef[]` with `{ side: 'top'|'right'|'bottom'|'left', label: string, offset?: number }`.
- `findPortOnComponent(comp, portRef)` matches:
  1. Exact port `label` (e.g. `'P'`, `'A'`, `'B'`, `'T'`, `'+'`, `'-'`, `'G'`)
  2. Exact port `key` (`${side}:${label}`)
  3. Exact unique `side` (for legacy single-port-per-side compatibility)
  4. Otherwise returns `null`. Never falls back to `ports[0]`.

## 3. Unified Simulation State Contract (`SimulationSnapshot`)
Designed to drive both the 2D SVG Canvas / Recharts Oscilloscope today and a future 3D Digital Twin viewport without breaking changes:

```ts
interface ComponentSimState {
  // Mechanical actuators
  position?: number;        // 0..1 normalized extension
  velocity?: number;        // m/s signed linear velocity
  forceNetN?: number;       // N net axial force
  speed?: number;           // RPM (motors)
  torque?: number;          // Nm (motors)
  angle?: number;           // degrees 0..360 (motors)

  // Fluid state
  portPressures: Record<string, number>; // Gauge pressure in bar per port
  pressureA?: number;       // bar
  pressureB?: number;       // bar
  reading?: number;         // Primary gauge / meter reading
  flowRate?: number;        // L/min volumetric flow
  reliefFlowLpm?: number;   // L/min bypass flow through relief valve
  valvePos?: number;        // 0 | 1 | -1
  actuated?: boolean;
  open?: boolean;
  level?: number;           // 0..1 tank fill ratio
  tankVolumeL?: number;     // Current fluid volume in liters

  // Electrical & Digital state
  voltage?: number;         // V across component / terminal
  currentA?: number;        // A branch current via Ohm's law
  shortCircuit?: boolean;   // True if zero-resistance fault path exists
  blown?: boolean;          // True if fuse exceeded rating_a
  energized?: boolean;      // True only with complete closed loop
  logicOut?: boolean;       // Digital gate output
  portVoltages?: Record<string, number>;
  portLogic?: Record<string, boolean>;
  timerAcc?: number;
}
```
