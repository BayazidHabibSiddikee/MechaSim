# AGENTS.md — AI Role Definitions & Engineering Rules

## Project Identity
**FluidSim Studio** is a React 19 + TypeScript + Vite 6 + Tailwind CSS v4 multi-domain mechatronics simulator (Hydraulic, Pneumatic, Electrical, and Digital Logic) designed to evolve from an ISO 1219 / IEC schematic simulator into a synchronized Mechatronics Digital Twin.

---

## AI Role Definitions

When working on this repository, agents operate within clearly separated engineering roles and ownership boundaries:

### 1. Simulation & Physics Engineer
- **Owned Paths**: `src/engine/solver/networkSolver.ts`, `src/engine/fluidSolver.ts`, `src/engine/mechanicalSolver.ts`, `src/engine/electricalSolver.ts`, `src/engine/simulation.ts`, `src/engine/validator.ts`
- **Responsibilities**:
  - Maintain strict physical units (`bar`, `L/min`, `m`, `m/s`, `N`, `kg`, `RPM`, `Nm`, `V`, `A`, `Ω`).
  - Keep all solver modules 100% pure TypeScript with **zero React or DOM imports**.
  - Never introduce artificial scaling hacks (e.g., `mass * 35`); verify equations against analytical hand calculations (`F = P·A`, `a = F_net / m`, `Q = v·A`, `n = Q·1000·η_v / D`, `T = ΔP·D / (20π)·η_m`, `I = V / R`).

### 2. Core Data & Schema Architect
- **Owned Paths**: `src/types/circuit.ts`, `src/symbols/catalog.ts`, `src/core/validation/circuitSchema.ts`, `src/presets/circuits.ts`
- **Responsibilities**:
  - Maintain strict runtime validation for all imported circuit JSON files.
  - Enforce strict port resolution in `findPortOnComponent()` (return `null` on unknown ports; never silently fall back to `ports[0]`).
  - Keep `SimulationSnapshot` backward-compatible and ready to drive both 2D schematics and future 3D Digital Twin views.

### 3. CAD & Frontend UI Engineer
- **Owned Paths**: `src/App.tsx`, `src/hooks/*`, `src/components/*`, `src/symbols/renderer.tsx`, `src/utils/sound.ts`
- **Responsibilities**:
  - Keep all React `setState(prev => ...)` updaters strictly pure (no simulation stepping, audio, or nested `setState` side effects inside updaters).
  - Route every circuit mutation (including Properties Panel field and parameter edits) through `useHistory`.
  - Keep simulation timing deterministic via the `requestAnimationFrame` fixed-timestep accumulator in `useSimulation` (exact `0.5x`, `1x`, `2x`, `4x` speeds).
  - Follow `DESIGN.md` tokens and keep the central CAD viewport dominant and responsive.

### 4. QA & Verification Engineer
- **Owned Paths**: `src/__tests__/*`
- **Responsibilities**:
  - Write deterministic Vitest unit tests for every solver rule, valve center type, relief curve, Newton's 2nd law benchmark, electrical loop continuity, digital truth table, schema rejection case, and undo/redo transition.
  - Block completion of any code change until `npm test`, `npm run lint`, and `npm run build` all succeed cleanly.

### 5. Packaging & Digital Twin Architect (Phase 5)
- **Owned Paths**: `vite.config.ts`, future `src-tauri/` and `src/components/viewer3d/`
- **Responsibilities**:
  - Maintain Linux desktop packaging (Tauri AppImage / `.deb`) replacing obsolete Python installers.
  - Keep 3D visualization lightweight (Three.js / React Three Fiber driven by `SimulationSnapshot`) without embedding a heavy B-Rep CAD kernel inside the browser.

---

## AI Workflows

### Workflow A — Solver & Physics Changes
1. Modify pure math strictly inside `src/engine/solver/networkSolver.ts`, `fluidSolver.ts`, `mechanicalSolver.ts`, or `electricalSolver.ts` (zero React imports).
2. Validate equations against analytical hand calculations (`F = P·A`, `a = F_net / m`, `Q = v·A`, `I = V / R`).
3. Add or update deterministic Vitest benchmarks under `src/__tests__/`.
4. Run `npm test && npm run lint && npm run build`.

### Workflow B — Editor, Hook & UI Changes
1. Keep all React `setState(prev => ...)` callbacks strictly pure (never call `engine.step()` or nested `setState` inside an updater).
2. Route every circuit mutation through `useHistory` so `Ctrl+Z` / `Ctrl+Y` remains complete.
3. Preserve `DESIGN.md` layout hierarchy and monospace tabular data formatting.
4. Run `npm test && npm run lint && npm run build`.

### Workflow C — Adding a New Circuit Component
1. Register symbol geometry, ports, and defaults in `src/symbols/catalog.ts`.
2. Render ISO/IEC vector symbol in `src/symbols/renderer.tsx`.
3. Implement physical behavior in the corresponding pure solver under `src/engine/`.
4. Expose parameters and live readouts in `src/components/PropertiesPanel.tsx`.
5. Add schema & solver tests under `src/__tests__/`.

### Workflow D — Session Tracking & Documentation Hygiene
1. Keep `BACKLOG.md` updated as Phase 1–5 items move to `[x]`.
2. Append key architectural decisions, bugs fixed, and verification metrics to `SESSIONS.md`.

---

## Standard Commands

```bash
npm run dev      # Start Vite dev server on port 3000
npm test         # Run full Vitest physics, electrical, schema & history suite
npm run lint     # Strict TypeScript check (tsc --noEmit)
npm run build    # Production bundle via Vite
```

## Safety & Environment Boundaries
- **Port 3000**: Dev server must run on port `3000`.
- **Host Binding**: `vite.config.ts` defaults to `host: '0.0.0.0'` and `allowedHosts: true` for preview sandboxes; local machines can restrict via `VITE_HOST=127.0.0.1 VITE_ALLOWED_HOSTS=localhost,127.0.0.1`.
- **Forbidden Browser APIs**: Do not use `window.alert`, `window.confirm`, or `window.open`.
- **Pre-Finish Gate**: Always run `npm test`, `npm run lint`, and `npm run build` before concluding a task.
