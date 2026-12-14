# BACKLOG.md — Phased Engineering Roadmap (Phases 1–5)

Tracked directly against the Technical Repository Audits and stabilization roadmap in `MISSION.md`.

---

## Phase 1 — Reliability & Core Bug Fixes (Complete)
- [x] Fix simulation speed timing bug (`4x` clamped to `2.5x`) and preserve elapsed time under heavy 3D GPU load via deterministic `requestAnimationFrame` accumulator (`src/hooks/useSimulationLifecycle.ts`)
- [x] Fix Undo/Redo gaps so `handleUpdateField`, `handleUpdateProperty`, and batch moves/deletes are fully undoable (`src/hooks/useHistoryManager.ts`)
- [x] Remove all side effects from React `setState` updaters
- [x] Implement strict JSON circuit import schema validation (`src/core/validation/circuitSchema.ts`)
- [x] Remove silent `ports[0]` fallback from `findPortOnComponent()` in `src/symbols/catalog.ts`
- [x] Support strict local host hardening (`VITE_HOST` / `VITE_ALLOWED_HOSTS`) in `vite.config.ts` while preserving preview sandbox defaults
- [x] Replace obsolete legacy Python/PySide6 installer scripts with modern Node.js/Vite Linux `install.sh` and `run.sh`

---

## Phase 2 — Modular Calibrated Simulation Engine (Complete)
- [x] Extract pure hydraulic/pneumatic topology builder into `src/engine/solver/networkSolver.ts` and coupled pressure-flow conservation solver into `src/engine/solver/hydraulicSolver.ts`
- [x] Add calibrated fluid properties (`src/engine/solver/fluidProperties.ts`): ISO VG 46 hydraulic oil & compressed air constants, pipe-volume bulk-modulus compliance, Hagen-Poiseuille / Blasius Darcy-Weisbach pipe pressure drop, CETOP/ISO 4411 valve $K_v$, and pump volumetric efficiency
- [x] Eliminate phantom universal leakage (strictly zero leak unless explicit `internal_leakage` is configured)
- [x] Implement dynamic pressure-dependent relief valve poppet dynamics, override slope, reseat hysteresis, return-line backpressure sensitivity, and conserved tank return flow
- [x] Implement configurable `4/3` & `5/3` directional valve center types (`closed`, `open`, `tandem`, `float`)
- [x] Implement dynamic reservoir fluid volume and fill-level balance (`tankVolumeL`, `level`)
- [x] Extract pure mechanical dynamics into `src/engine/mechanicalSolver.ts` with Newton's Second Law ($a = (F_A - F_B - F_{\text{spring}} - F_{\text{load}} - F_{\text{friction}}) / m$)
- [x] Implement displacement-governed hydraulic/air motor speed ($n = Q \cdot 1000 \cdot \eta_v / D$) and torque ($T = \Delta P \cdot D / (20\pi) \cdot \eta_m$)
- [x] Extract closed-loop electrical & digital solver (`src/engine/electricalSolver.ts`) with exact per-network KCL supply current isolation and per-wire branch current accounting
- [x] Add electro-hydraulic solenoid coupling (`Y1`/`Y2`), relay NO/NC latching (`K1`), adiabatic nitrogen accumulators ($P V^{1.4} = \text{const}$), and cavitation detection

---

## Phase 3 — Frontend Architecture Refactor & UX Polish (Complete)
- [x] Refactor `src/App.tsx` using dedicated `useHistoryManager.ts`, `useSimulationLifecycle.ts`, `useCircuitValidation.ts`, and `useViewport.ts` hooks
- [x] Expose cylinder bore, rod diameter, stroke, external load force, seal friction, `4/3`/`5/3` center type, load resistance, fuse rating, and live physics readouts in `PropertiesPanel.tsx`
- [x] Integrate Recharts real-time dual-axis Pressure (bar) & Flow Rate (L/min) telemetry oscilloscope (`TelemetryGraph.tsx`)
- [x] Add CSV telemetry export (`src/utils/telemetryCsv.ts` + `TelemetryGraph.tsx`)
- [x] Add multi-component marquee selection & atomic batch drag/delete on `CircuitCanvas.tsx`
- [x] Add procedural Web Audio working sounds & generative ambient music responding to active component connections (`src/utils/sound.ts`)
- [x] Clean up obsolete legacy repository artifacts (`releases/`, `CHANGES.txt`, old Python `doc/component_catalog.txt`)

---

## Phase 4 — Automated Verification & Testing (Complete)
- [x] Configure Vitest (`npm test`) with unit test suites covering `networkSolver`, `hydraulicSolver`, `fluidSolver`, `mechanicalSolver`, `electricalSolver`, `phase2Coupling`, `schemaAndHistory`, and `auditFixesAnd3D`
- [x] Add GitHub Actions CI workflow (`.github/workflows/ci.yml`) running `npm run lint`, `npm test`, and `npm run build` on push and pull requests
- [x] Add Playwright E2E smoke test suite (`playwright.config.ts`, `e2e/smoke.spec.ts`) covering 2D schematic, simulation playback, Split/3D Digital Twin WebGL view switching, Collision Guard, and presets

---

## Phase 5 — Native Desktop Distribution & CAD-Integrated 3D Digital Twin (In Progress)
- [x] Package MechaSim with Tauri for Linux (`.deb`, AppImage), Windows (MSI, NSIS), and macOS (`.app`, DMG) in platform-native CI.
- [x] Run Linux `.deb` install/launch/uninstall, AppImage launch, and Windows MSI install/launch/uninstall smoke checks on CI runners.
- [x] Run Windows NSIS install/launch/uninstall smoke checks on CI runners.
- [x] Add release-branch CI signing gates for Windows Authenticode installers and Linux AppImage/checksum signatures.
- [ ] Configure organization signing keys and complete clean-machine install/upgrade/uninstall qualification before public distribution.
- [x] Implement synchronized `2D | Split | 3D` Digital Twin workspace powered by Three.js driven live by `SimulationSnapshot` (`src/components/DigitalTwinView.tsx`)
- [x] Build parametric 3D procedural component models (cylinders scaled by `bore`, `rod_diameter`, `stroke`; valves, pumps, motors, tanks, accumulators scaled by properties) with exact per-port 3D anchor maps & rotated port-to-port hose routing (`src/components/digitalTwin/componentBuilders.ts`)
- [x] Implement real-time 3D spatial collision detection & invalid hose routing diagnostics (`src/components/digitalTwin/collisionDetection.ts`)
- [ ] Support independent 3D physical component placement (3D transform gizmos decoupled from 2D schematic layout)
- [ ] Support external CAD assembly mesh import (`GLB / GLTF` native + STL/GLTF export + optional headless FreeCAD `STEP → GLB` pipeline)

---

## Release-candidate UX follow-up (review pending)
- [x] Keep SPICE probing opt-in and subordinate to the Select tool so Wire clicks start routing instead of opening traces.
- [x] Make single-click actuation work in 2D, 3D, and Split views, including while the simulation is running, with clear active-tool and unsupported-target feedback.
- [x] Refit the 2D viewport and 3D camera when entering Split view so the schematic and digital twin remain visible and clickable.
- [x] Allow safe PCB footprint placement by drag; synchronize attached copper routes and rerun geometric DRC after placement.
- [x] Multi-select generated PCB footprints with Shift-click and move the selected group together on the grid.
- [x] Add selected electronic symbols from PCB Studio through the source schematic, then show the estimated generated footprint and keep Gerber export blocked.
- [x] Duplicate or remove selected PCB parts through the source schematic; remove connected wires together and expose working undo/redo controls inside PCB Studio.
- [x] Make PCB validation wording distinguish geometric DRC and name-level schematic matching from proven copper connectivity.
- [x] Improve FFT spectrum metadata hierarchy with a compact summary for fundamental reference, record resolution, sample rate, and Nyquist limit.
- [x] Open one starter circuit by default and keep the eight pneumatic labs available as an explicit Examples action.
- [x] Keep detailed FFT peak tables expandable so the spectrum chart remains visible in the initial viewport.
- [x] Generate reproducible MCP demonstration video and current workbench, minimum-window, FFT, PCB, and running-circuit screenshots.
- [x] Keep the MechaSim toolbar, SPICE Run action, and fitted schematic visible at the desktop minimum window size (1024×680).
- [x] Prevent PCB creation from silently inventing electronics, copper nets, or pad matches when the source schematic is empty, unwired, or uses unsupported pin mappings; block generated fabrication exports in those cases.
- [x] Block Gerber export from generated layouts that still use estimated package footprints; keep KiCad review/export available.
- [x] Allow users to add obstacle-aware copper branches between any two pads mapped to the same schematic net; preserve route intent and DRC checks.
- [x] Verify electrical continuity across routed PCB pad, track, and via geometry; block boards with disconnected copper groups.
- [x] Export numeric KiCad pad identifiers separately from MechaSim port labels; reject invalid duplicate pad numbering.
- [x] Preserve logic-gate outputs, all four shared-rail terminals, and the complete Arduino catalog pin set in routed PCB review footprints.
- [x] Keep the PCB board canvas visible and editable beside guided controls at compact desktop widths and the 1024×680 minimum window.
- [ ] Replace approximate generated PCB packages with a validated footprint/pin-map library and obstacle-aware autorouting before presenting generated boards as fabrication-ready.
- [ ] Complete the broader app-wide interaction audit, including context menus, all toolbar and panel controls, keyboard focus, and responsive breakpoints beyond the tested Chromium workflows.
- [ ] Configure organization signing keys and complete clean-machine desktop install/upgrade/uninstall qualification before public desktop release.

## MCP catalog pagination follow-up
- [x] Report the uncapped filtered catalog size and add bounded `limit`/`offset` pagination to `list_components`.
- [x] Add regression coverage for a catalog larger than 100 entries, non-overlapping pages, final-page metadata, and safe normalization of direct handler inputs.
- [x] Rename the internal MCP server factory to the current MechaSim product name and document how MCP clients page through the catalog.
- **Verification**: TypeScript, full Vitest (89 files / 678 tests), production build, pinned ngspice 45.2 (4 fixtures), and full Chromium E2E (41 tests) passed locally. The updated AI-assisted MCP circuit demo recorded successfully as 1600×900 H.264 at 25 fps (60.52 s); its imported circuit screenshot was refreshed.
