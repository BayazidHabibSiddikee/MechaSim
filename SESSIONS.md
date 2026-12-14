# SESSIONS.md — Engineering Progress & Decision Log

## Session 1 — Migration from Python/PySide6 to React + Vite Web App
- **Problem**: Imported repository (`BayazidHabibSiddikee/Fluidsim-Linux`) failed to start in Node.js 22 web runtime because it was a Python/PySide6 desktop app without `package.json`.
- **Actions**:
  - Rebuilt FluidSim Studio in React 19, TypeScript, Vite 6, and Tailwind CSS v4 serving on `0.0.0.0:3000`.
  - Implemented 60+ ISO 1219 / IEC symbols across Hydraulic, Pneumatic, Electrical, and Digital domains with synchronized port rotation, orthogonal wire routing, circuit validator, 4 starter presets, sound FX, and JSON/SVG export.
  - Deleted obsolete Python launcher scripts (`main.py`, `launcher.py`, `requirements.txt`, `install.sh`, `run.sh`, `bin/`).
- **Verification**: `tsc --noEmit` and `vite build` passed; dev server started cleanly on port `3000`.

---

## Session 2 — Recharts Real-Time Telemetry Oscilloscope
- **Actions**:
  - Installed `recharts` and built `src/components/TelemetryGraph.tsx` as a collapsible bottom oscilloscope dock.
  - Implemented dual Y-axis live plotting of Pressure (`bar`) and Flow Rate (`L/min`) for selected components at `12.5 Hz` with a 160-point rolling window.
- **Verification**: Lint and build passed cleanly.

---

## Session 3 — Technical Audit Integration & Phases 1–4 Implementation
- **Context**: Integrated the full external Technical Repository Audit into `MISSION.md` and executed Phases 1–4 end-to-end.
- **Key Decisions**:
  - Established lean, modular project documentation (`MISSION.md`, `AGENTS.md`, `PLAN.md`, `BACKLOG.md`, `SESSIONS.md`, `DESIGN.md`, `SCHEMA.md`, `SKILL.md`).
  - Kept `vite.config.ts` sandbox-compatible (`0.0.0.0:3000`, `allowedHosts: true` default) while supporting `VITE_HOST` and `VITE_ALLOWED_HOSTS` overrides for local lockdown.
  - Deferred Phase 5 (Tauri Linux packaging & 3D Digital Twin) until core solvers, architecture boundaries, and unit tests were solid.
- **Completed Work**:
  - Fixed `4x` speed clamp bug with `requestAnimationFrame` fixed-timestep accumulator (`src/hooks/useSimulation.ts`).
  - Centralized Undo/Redo covering property and coordinate edits (`src/hooks/useHistory.ts`).
  - Eliminated all React state updater side effects and extracted `useViewport.ts` out of `src/App.tsx`.
  - Added strict JSON schema validation (`src/core/validation/circuitSchema.ts`) and removed silent `ports[0]` fallback in `findPortOnComponent()`.
  - Built modular pure solvers (`fluidSolver.ts`, `mechanicalSolver.ts`, `electricalSolver.ts`) and updated `PropertiesPanel.tsx`.
  - Installed Vitest and wrote 20 unit tests across 4 suites.
- **Verification**: `npm test` (20/20 passed), `npm run lint` (0 errors), `npm run build` (succeeded).

---

## Session 4 — Hydraulic Network Topology Extraction & Project Management Alignment
- **Actions**:
  - Created pure, React-independent `src/engine/solver/networkSolver.ts` housing Union-Find manifold topology construction (`buildHydraulicTopology`), drain/accumulator capacitance mapping, directional/relief/check/reducer/throttle branch generation, nodal pressure-flow propagation (`propagateNetworkSubstep`), and compressible pressure integration (`integrateNetPressures`).
  - Refactored `src/engine/fluidSolver.ts` to delegate topology and pressure propagation cleanly to `src/engine/solver/networkSolver.ts`.
  - Added `src/__tests__/networkSolver.test.ts` validating manifold merging, drain pinning, accumulator capacitance boost, exact analytical pressure ramping at `0.5s` (`~69 bar`), full `120 bar` convergence at `1.0s`, and smooth orifice flow symmetry.
  - Aligned `AGENTS.md` (explicit AI role definitions & ownership boundaries), `PLAN.md` (goals, blueprint, non-goals, success criteria), `BACKLOG.md` (explicit Phases 1–5 roadmap), and `SESSIONS.md` with the architecture audit recommendations.
- **Verification**:
  - `npm test`: **5 test files passed, 23/23 tests passed**
  - `npm run lint` (`tsc --noEmit`): **0 errors**
  - `npm run build` (`vite build`): **Succeeded cleanly**
- **Next Focus**:
  - Phase 2 extensions (electro-hydraulic solenoid-to-valve tag coupling `Y1`, relay contact pairs `K1`), CSV telemetry export, and GitHub Actions CI setup.

---

## Session 5 — Phase 1 Deep Reliability Hardening Pass
- **Bugs Found & Fixed**:
  1. **3-Position Valve Atomic Update (`PropertiesPanel.tsx` + `App.tsx`)**: Clicking `Extend`/`Center`/`Retract` previously issued two sequential `onUpdateProperty` calls against a stale ref, dropping `valve_pos` and splitting undo frames. Added atomic `handleUpdateProperties` committing both `valve_pos` and `actuated` in one clean history entry.
  2. **Pure Undo/Redo State Updates (`src/hooks/useHistory.ts`)**: Removed outer-variable mutation (`changed = true`) inside `setHistory(prev => ...)` updater and synchronized `historyRef`/`presentRef` cleanly for React 19 batching safety.
  3. **Non-Passive Wheel Zoom & Spacebar Pan Guard (`src/components/CircuitCanvas.tsx`)**: Replaced passive React `onWheel` with native `{ passive: false }` wheel listener to eliminate passive-listener warnings; guarded Spacebar panning across `INPUT`, `TEXTAREA`, and `SELECT` with `preventDefault()`.
  4. **Accurate Flow Animation (`src/components/CircuitCanvas.tsx`)**: Gated moving flow pulses on `cState.flowing` so pressurized static/dead-headed lines render solid hydraulic blue while actively flowing lines animate.
  5. **Strict Validator Port Checks (`src/engine/validator.ts`)**: Added strict `findPortOnComponent()` validation inside `validateCircuit()` so invalid port labels surface immediately in Circuit Diagnostics.
- **Verification**: All unit tests, strict TypeScript lint, and production Vite build verified green.

---

## Session 6 — Phase 2 Completion (Cross-Domain Coupling, Relay Ladder Logic, Adiabatic Accumulators & Cavitation)
- **Completed Work**:
  1. **Electro-Hydraulic Solenoid Coupling (`src/engine/simulation.ts`)**: Reordered `FluidSimEngine.step()` to solve electrical/digital first so energized `solenoid` tags (`Y1`, `Y2`) actuate directional valves matching `solenoid_a`/`solenoid_b` with zero frame lag, followed by coupled fluid-mechanical solving and immediate pressure-switch feedback sync.
  2. **Relay NO/NC Contact Symbols & Latching (`src/symbols/catalog.ts`, `renderer.tsx`, `electricalSolver.ts`)**: Added `relay_contact_no` and `relay_contact_nc` symbols with live animated contact blades, driven dynamically by matching `relay` coil tags (`K1`) across multi-pass nodal sweeps to support industrial seal-in/latching ladder circuits.
  3. **Adiabatic Nitrogen Accumulator & Cavitation Detection (`src/engine/solver/networkSolver.ts`, `fluidSolver.ts`, `renderer.tsx`)**: Implemented $P V^{1.4} = \text{const}$ gas compression (`computeAccumulatorState`), dynamic pressure-dependent hydraulic capacitance $C_{\text{acc}}(P)$, live oil/bladder rendering, sub-atmospheric suction lift down to the `-0.85 bar` vapor-pressure floor, and suction/chamber cavitation alerts.
  4. **Inspector Controls & Starter Preset #5 (`PropertiesPanel.tsx`, `src/presets/circuits.ts`)**: Added Solenoid A/B tags, Relay/Solenoid coil tags, Accumulator $V_0$ & pre-charge controls, live charge/cavitation readouts, and Preset #5 (`Electro-Hydraulic Solenoid Control`).
  5. **Automated Tests (`src/__tests__/phase2Coupling.test.ts`, `networkSolver.test.ts`)**: Added tests for Preset #5 full electro-hydraulic chain, dual-solenoid `4/3` control, industrial relay seal-in latching, adiabatic accumulator formulas, and blocked-suction pump cavitation.
- **Verification**:
  - `npm test`: **6 test files passed, 28/28 tests passed**
  - `npm run lint` (`tsc --noEmit`): **0 errors**
  - `npm run build` (`vite build`): **Succeeded cleanly**
- **Next Focus**:
  - Phase 3 polish (CSV telemetry export, marquee multi-selection, legacy artifact cleanup).

---

## Session 7 — Engineering Audit Stabilization, Parametric 3D Digital Twin, Calibrated Hydraulics & Phases 3–4 Completion
- **Context**: Addressed every P0–P3 engineering defect identified in the November 21, 2026 repository audit while completing Phase 3 (CSV export, marquee multi-select, procedural working music/audio, legacy cleanup) and Phase 4 (GitHub Actions CI + Playwright E2E + expanded Vitest suite).
- **Key Fixes Delivered**:
  1. **P0 — Modern Linux Installation (`install.sh`, `run.sh`)**: Replaced obsolete Python/PySide6 scripts with executable Node.js 20+ / Vite installer and strict-loopback (`127.0.0.1:3000`) launcher; removed legacy `releases/` tarballs, `CHANGES.txt`, and `doc/component_catalog.txt`.
  2. **P1 — Parametric 3D Geometry & Port-to-Port Hose Routing (`src/components/digitalTwin/componentBuilders.ts`, `DigitalTwinView.tsx`, `PropertiesPanel.tsx`)**: Replaced hardcoded cylinder/valve/pump geometry with real parametric scaling (`bore`, `rod_diameter`, `stroke`, `flow_rate`, `pressure_max`, `volume`, `displacement`), exposed `Rod Diameter (mm)` in Inspector, built per-port 3D anchor maps (`portAnchors`) with full world-transform rotation (`resolveWorldPortAnchor`), and routed 3D hoses directly between connected physical ports. Added 3D spatial collision detection (`collisionDetection.ts`) highlighting overlapping components, extending piston-rod collisions, and invalid hoses in red.
  3. **P1 — Calibrated Lumped-Parameter Hydraulics (`fluidProperties.ts`, `networkSolver.ts`, `hydraulicSolver.ts`)**: Removed artificial universal leakage (`netP[i] * 0.002`), derived manifold volume & bulk-modulus compliance from real pipe dimensions, added analytical Darcy-Weisbach laminar/turbulent pipe pressure drops & resistive pipe branches, calibrated CETOP valve $K_v$, and added pump volumetric efficiency $\eta_v$.
  4. **P2 — Per-Network & Per-Branch Electrical Current Isolation (`src/engine/electricalSolver.ts`)**: Replaced global `totalLoadCurrentA` sum with KCL per-net source outflow and post-order spanning-tree DFS per-wire current accounting, eliminating cross-circuit telemetry contamination and false `flowing` flags on open branches.
  5. **P2 — Timing Robustness & Automated Verification**: Raised fixed-timestep accumulator step budget (`25` steps/frame with bounded carryover) so `4x` playback holds exact speed under heavy 3D GPU load; added `.github/workflows/ci.yml`, `playwright.config.ts`, `e2e/smoke.spec.ts`, and `src/__tests__/auditFixesAnd3D.test.ts`.
  6. **P3 & Phase 3 Polish**: Upgraded workspace to synchronized `2D | Split | 3D` view switcher (`App.tsx`), added CSV telemetry export (`telemetryCsv.ts`), marquee multi-select & batch drag/delete (`CircuitCanvas.tsx`), and procedural component/connection working audio + generative ambient music (`sound.ts`).

---

## Session 8 — Release-Candidate UX Reliability (PR pending)
- **Context**: Reproduced the reported wire-to-SPICE misrouting, unreliable Actuate interactions across views, awkward PCB placement/validation language, and poor FFT summary hierarchy in a clean UX worktree based on release candidate `10ce73b`.
- **Key Fixes Delivered**:
  1. **Wire/SPICE interaction contract (`App.tsx`, `CircuitCanvas.tsx`)**: SPICE probe mode now starts off and component, pin, and wire probe handlers only intercept clicks while Select is active. The Wire tool can start a route without opening SPICE traces.
  2. **Single-click actuation (`CircuitCanvas.tsx`, `DigitalTwinView.tsx`)**: Added full-component 2D hit targets, Actuate-mode hover affordance and accessible guidance, unsupported-target status feedback, 3D actuation hit proxies, and a collapsed-by-default 3D control dock that had covered clickable machines.
  3. **Split view framing (`App.tsx`, `DigitalTwinView.tsx`)**: Refit the 2D viewport after split layout and scale the 3D camera distance for narrow panes, including camera animation targets, so both views remain usable at split width.
  4. **PCB design safety (`PcbWorkbenchModal.tsx`, `ultiboardPcbEngine.ts`, `kicadBridge.ts`)**: Added snapped drag placement with pointer capture, pad-aware board bounds, attached trace endpoint updates and DRC recomputation. Disabled unverified arbitrary footprint swaps that could desynchronize symbol pin maps. Validation text now clarifies that net-name agreement does not prove copper continuity.
  5. **FFT readability (`PowerElectronicsModal.tsx`)**: Added a spectrum summary strip for fundamental reference, record-limited resolution, effective sample rate, and Nyquist limit.
  6. **Browser regressions**: Added Playwright interaction coverage for wire routing, single-click 2D/3D/split actuation, running simulation, active-tool persistence, unsupported targets, PCB drag/recalculation, and FFT readouts.
- **Verification**: `npm run lint`, `npm test -- --run` (84 files / 640 tests), `npm run build`, pinned ngspice 45.2 validation (4 fixtures), and Playwright Chromium (14/14) pass. A 1280×720 walkthrough produced no page errors, console errors, or failed requests.
- **Known Scope Limits**: The app-wide control/context-menu/accessibility audit is not complete. PCB autorouting remains a limited router, and visual placement plus geometric DRC do not prove manufacturable connectivity. Desktop code signing and clean-machine installation lifecycle checks remain external release gates.

## Session 9 — Release UX and Desktop Lifecycle Follow-up (PR pending)
- **Context**: Continued the user-facing release audit on the MechaSim UX branch and inspected the actual MCP demo, first-launch workspace, FFT screen, PCB inspection screen, and desktop packaging workflow.
- **Findings and fixes**:
  1. Fresh workspaces previously opened eight pneumatic lab tabs at once. They now open one pneumatic starter circuit; all eight example labs remain available through the explicit Examples action.
  2. FFT peak tables displaced the spectrum chart below the initial viewport. Detailed spectral peaks are now an accessible collapsed disclosure, keeping the chart and frequency metadata in view.
  3. Windows NSIS installers were built and checksummed but not installed in CI. Added silent install, first-launch, and uninstall smoke coverage using the installer’s per-user uninstall registry entry; the workflow passed on GitHub.
  4. Re-recorded the promo asset from real MCP stdio calls. The demo asserts the exported circuit has three components and three wires, imports it in the app, and shows the 24 V / 0.50 A simulation. Updated current workbench, FFT, PCB, and circuit screenshots.
- **Responsive desktop fix**: A 1024×680 audit found the header and SPICE toolbar clipped and the design initially outside the viewport. Condensed header labels accessibly, wrapped SPICE controls, and fitted the 2D view when its viewport resizes until the user manually pans/zooms. Added a minimum-window browser regression and screenshot.
- **Verification**: TypeScript passed; Vitest passed (84 files / 640 tests); production build passed; pinned ngspice 45.2 passed (4 fixtures); Playwright Chromium passed (16/16). GitHub commit `255d13d` passed all checks on Node 22/24, Chromium, ngspice, GitGuardian, Tauri Rust on Ubuntu/Windows/macOS, and Linux/Windows/macOS bundle jobs. The Windows bundle job passed NSIS install/launch/uninstall. Reproducible MCP demo is 1600×900 H.264; screenshots include the 1024×680 minimum window.
- **Remaining release gates**: CI for the newest responsive follow-up is still pending. No organization signing secrets are configured; installers remain unsigned. Clean-machine Windows/Linux install, upgrade/data-preservation and uninstall qualification is still required. PCB sample inspection reports geometric DRC only and does not prove full copper connectivity or fabrication readiness. Broader accessibility and responsive-device audit remains incomplete.

## Session 10 — PCB Source Integrity and Release Evidence
- **Findings**: The PCB generator silently substituted a fictional six-component electronics circuit for empty or fully filtered schematics; when a circuit had no valid wire connections, it fabricated copper nets; unknown pin labels fell back to arbitrary pads; an empty board reported 100% routed; and the ECAD download path could bypass the PCB workbench's validation.
- **Fixes**: Removed synthetic footprints and synthetic wires. Unknown or filtered endpoints now appear as blocking DRC errors. Empty designs and designs with no connected nets fail validation, report 0% routed, and cannot download generated Gerber or KiCad PCB files through either UI path. The multi-format ECAD download omits an invalid PCB and reports that it was omitted. The fluid-only message now says no PCB was generated.
- **Regression coverage**: Added engine tests for empty/fluid-only designs, absent wires, unmapped pin connections, and routed completion; browser tests confirm an empty pneumatic source does not become a fake board and both PCB and ECAD export buttons are blocked. The existing placement test now loads a real electrical example explicitly.
- **Evidence**: Re-captured the UI screenshots and actual MCP-generated 24 V lamp demo. Demo file is 1600×900 H.264 at 25 fps, 21.64 seconds, SHA-256 `6561b9942601330fb47cb48acdcb360e3b7499168c57247e408d21e201282205`. The current worktree preview is available on port 4181.
- **Local validation**: TypeScript, production build, ngspice 45.2 (4 fixtures), 642 Vitest tests, 17/17 full Chromium tests, 19 related PCB/ECAD unit tests, and 2 targeted browser tests passed across the latest runs. The full Vitest and browser runs preceded the final small ECAD-export and 0%-completion refinements; the relevant focused unit and browser regressions passed after those changes.
- **Still outstanding**: The generated footprint library and pad mappings are incomplete and the router is limited, so generated PCB fabrication output is not release-ready. PR #46's latest GitHub workflows must validate the pushed revision. Desktop signing and clean-machine installation/upgrade/data-preservation checks remain external release gates.



## Session 11 — Same-Net PCB Branch Routing
- **Finding**: Interactive routing, route application, and saved-board validation all rejected connections unless the chosen endpoints were neighbors in the router's net chain. This blocked common PCB branch routing even when both pads belonged to the same validated schematic net.
- **Fix**: Allow route endpoints anywhere within one mapped net; preserve layer/pad validation, obstacle-aware pathfinding, route persistence, copper geometry checks, and the requirement to run DRC before fabrication export. UI guidance now explains that a route may replace a matching trace or add same-net copper.
- **Regression coverage**: Added unit coverage for non-adjacent branch routes, saved-document round trips for non-adjacent endpoints, and a Chromium interaction that selects the first and third pads on one net. Existing cross-net rejection remains covered.
- **Validation**: 657 Vitest tests, TypeScript, production build, ngspice 45.2 (4 fixtures), and both targeted PCB Chromium tests pass. Production build retains the existing >500 kB main-chunk warning.
- **Limitations**: A same-net branch adds copper; it does not prove that unrelated unrouted connections are resolved. Manufacturing readiness still depends on accurate footprint mappings, comprehensive DRC, and external CAM validation.

## Session 12 — Physical PCB Copper Connectivity DRC
- **Finding**: The DRC counted a net as routed when it had any trace and no failed route entry. This could report complete routing even when one or more pads were physically disconnected from the copper.
- **Fix**: Build a copper connectivity graph from pad contact, same-layer trace joins, plated vias, and copper-layer-compatible pads. DRC now reports disconnected copper groups per net, and routed completion counts only nets whose pads share one physical copper group.
- **Regression coverage**: Added cases for a trace that leaves a pad disconnected and for a front-to-back connection through a via and plated pads. Existing same-net intersections are exercised by the geometric DRC suite.
- **Validation**: 659 Vitest tests, TypeScript, production build, ngspice 45.2 (4 fixtures), and all 24 Chromium end-to-end tests pass. Production build retains the existing large-main-chunk warning.
- **Limitations**: This is a geometry model, not KiCad's full design-rule engine. Imported/rotated pad shapes and complex zone connectivity need external CAM/EDA validation; a passing internal connectivity check alone does not establish fabrication readiness.

## Session 13 — KiCad Pad Identifier Interoperability
- **Finding**: KiCad export used MechaSim port labels (for example, `positive` or `GND`) as pad numbers. KiCad expects the physical pad identifier there, with the symbol's function represented separately.
- **Fix**: Export unique positive numeric pad identifiers from `pinNumber`, preserve the semantic source port as KiCad `pinfunction`, and reject invalid or duplicate pad numbers rather than emitting ambiguous board data.
- **Regression / external validation**: Added tests for numeric pads, preserved pin functions, and duplicate-number rejection. KiCad CLI 10.0.8 parsed a generated MechaSim board and completed DRC; the only finding was the existing missing `MechaSim` footprint-library configuration warning.
- **Local checks**: ECAD interop tests (10), TypeScript, and production build pass.
- **Limitations**: `pinNumber` is still generated from the generic footprint template, not from a user-verified manufacturer/symbol pin map. This improves file semantics but does not establish package correctness; generated-board fabrication readiness remains blocked by the missing verified footprint/pin-map library.

## Session 14 — Desktop Candidate and Promotion Media Qualification
- **Candidate**: PR #58 head `07dcb362608a834599676efa5f8486500eb55697`, MechaSim `1.0.0`.
- **Verification**: Main CI run `49085636794` passed Node 22/24, Vitest, production builds, 27 Chromium workbench tests, ngspice 45.2, and GitGuardian. Desktop run `49085636803` passed Tauri checks on Ubuntu/Windows/macOS; Linux DEB install/launch/uninstall and AppImage launch; Windows MSI and NSIS install/launch/uninstall; and macOS app/DMG verification.
- **Artifacts**: Recorded archive digests and installer SHA-256 values in `docs/release/desktop-qualification.md`. The CI artifacts are unsigned and temporary, not public releases.
- **Promotion assets**: README now links to the MCP circuit-build and current-flow videos and shows 2D, FFT, and PCB screenshots. The separate Business PR adds both videos and a three-image screenshot gallery to the MechaSim site preview. The MCP tool-call panel is disclosed as a demo overlay, not a live ChatGPT session.
- **Open release gates**: Organization signing identities are not configured. Clean-machine install/first-launch/manual-upgrade/data-preservation/uninstall qualification remains unrecorded. No production deployment or PR merge was performed.

## Session 15 — Responsive PCB Canvas Recovery
- **Finding**: User-level inspection at an 843×900 viewport showed the guided PCB controls pushing the board workspace below the clipped application shell. The SVG board had a measured height of 0 px, leaving the design, placement, and routing canvas unusable even though the board data and DRC findings were present.
- **Fix**: Switch to a side-by-side guided-controls / CAD layout from the medium desktop breakpoint, constrain the small-screen sidebar to a scrollable share of the available height, and apply `min-h-0` to the flexing CAD viewport so the SVG receives real height.
- **Regression coverage**: Added a Chromium test asserting a visible PCB canvas with usable bounds at 844×900 and 1024×680. Tightened the example selector to target its button instead of ambiguous repeated text.
- **Verification**: Targeted layout regression passed; the complete PCB browser suite passed (12/12); Vitest passed (86 files / 662 tests); TypeScript and production build passed. `npm run build` retains the existing large-main-chunk warning.
- **Remaining release gates**: This only resolves the responsive canvas layout. Footprint/pin-map verification, robust fabrication routing, app-wide interaction audit, organization signing, and clean-machine install/upgrade/uninstall qualification remain open.

## Session 16 — Clear PCB Connectivity Scope
- **Finding**: The imported KiCad inspection screen could display “100% routed” alongside a warning that no schematic/netlist was linked. The percentage measures connected net groups on the PCB itself, not whether the PCB matches the source schematic; the wording could suggest a broader validation than was performed.
- **Fix**: Label imported-board percentages as “PCB nets connected,” mark the top status as “GEOMETRIC DRC PASS,” and export the same measure in the validation report as “PCB Copper Connectivity.” Generated boards retain “routed” wording and identify the denominator as schematic nets.
- **Regression coverage**: Chromium loads the imported ESP32 board without a netlist, verifies the geometric-only warning and board-net label, then downloads and inspects the report text.
- **Remaining limits**: The imported-board metric confirms board-copper connectivity only. A linked netlist cross-check and independent KiCad DRC are still required for broader validation; internal checks do not establish fabrication readiness.

## Session 17 — Windows/Linux Release Signing Gate
- **Finding**: The Tauri workflow built Windows/Linux desktop packages but had no signing stage. GitHub has no configured signing secrets, so current CI artifacts cannot be presented as authenticated public installers.
- **Fix**: On the trusted `release/v1-candidate` branch, the workflow now imports a Windows PFX, signs through Tauri with SHA-256 timestamping, and verifies the MSI/NSIS Authenticode signer. Linux candidate builds import a configured GPG key, require AppImage signing to succeed, and create and locally verify a detached signature for the SHA-256 manifest. PR and main builds stay unsigned and do not receive signing secrets.
- **Documentation**: Added the exact GitHub secret names and clean-machine verification steps to the signing runbook and desktop checklist. Updated the qualification report and backlog to state that keys are still missing.
- **Validation**: Pending GitHub Actions on this branch. No signing secret is present, so the credential-gated release path cannot be exercised here; no unsigned artifact is being represented as signed.
- **Remaining limits**: Configure organization keys, verify the Linux manifest with the publicly trusted fingerprint and AppImage validator, complete Windows/Linux clean-machine lifecycle checks, and separately sign/notarize macOS if that platform is in v1.

## Session 18 — MCP Component Catalog Pagination
- **Finding**: MCP `list_components` truncated results to 100 before calculating `total`, with no pagination parameters. An AI client could therefore miss catalog entries without knowing the result was incomplete.
- **Fix**: Return the full filtered total and add bounded page size (1–100), offset, `hasMore`, and `nextOffset` metadata. Validate the parameters in the MCP tool schema and normalize direct handler calls. Renamed the internal MCP factory from the stale FluidSim name to `createMechaSimMcpServer`.
- **Regression coverage**: Added checks that the catalog exceeds 100 entries, pages do not overlap, total is uncapped, and the final page has correct continuation metadata; added direct-input normalization checks.
- **Documentation**: Updated the MCP circuit-composer guide with page traversal instructions.
- **Validation**: TypeScript, full Vitest (89 files / 678 tests), production build, pinned ngspice 45.2 (4 fixtures), and full Chromium E2E (41 tests) passed locally. Re-ran the live Codex MCP workflow to build and import a 24 V / 48 Ω resistor circuit, then recorded the UI: 1600×900 H.264, 25 fps, 60.52 s.

## Session 19 — Domain-Scoped SPICE Controls
- **Finding**: A manual UI inspection showed the pneumatic workspace displaying the separate SPICE analysis toolbar alongside the general simulation controls. This exposed irrelevant SPICE run/graph controls in hydraulic and pneumatic designs and could make wire selection appear coupled to SPICE.
- **Reproduction**: On a fresh Chromium page in Pneumatic mode, clicking a wire selected it without opening the waveform window. The reported direct graph launch was not reproduced; SPICE probe mode is off by default and a probe must be explicitly armed. The unrelated SPICE toolbar was present on that same pneumatic screen.
- **Fix**: Render the SPICE analysis toolbar only for Electronics and All Systems modes. Hydraulic and Pneumatic still use their normal simulation controls.
- **Regression coverage**: Added a browser case that verifies toolbar absence in Pneumatic/Hydraulic and presence in Electronics/All Systems. Updated the SPICE viewport and empty-circuit SPICE browser cases to explicitly enter Electronics mode.
- **Validation**: TypeScript, production build, 89 Vitest files / 678 tests, the focused workspace-mode browser case, and 36 Chromium cases spanning wire selection, Actuate in 2D/3D/split, SPICE, PCB editing/DRC, text editing/right-drag pan, and ESP32-CAM-to-OLED preview all passed. Vite still emits its existing >500 kB entry-chunk advisory.

## Session 20 — Cross-Platform Public Desktop Release Pipeline
- **Release goal**: Provide official, signed download assets for Windows x64, Linux x64, macOS Intel, and Apple Silicon. Video and marketing-site work are outside this release task.
- **Pipeline changes**: Split macOS architecture builds onto native Intel/Apple Silicon runners; pass explicit Rust targets and use Tauri's target-specific bundle output paths. Add macOS Developer ID signing/notarization and verification, Windows Authenticode and Linux AppImage/manifest signatures for tagged release builds, checksums, and a GitHub release assembly job.
- **Fail-closed release controls**: A release tag must match the app version and exact tested `main` commit. Publish requires a configured independently verified Linux GPG fingerprint and `MECHASIM_PUBLIC_RELEASE_APPROVED=clean-machine-qualified`. No automatic updater is included.
- **Documentation**: Add v1.0.0 release notes and refresh signing/qualification docs against main `a9f0c43d`. Temporary CI bundles remain explicitly labeled unsigned test artifacts.
- **Validation**: Pending workflow lint, local project checks, and GitHub Actions on the focused branch. Organization signing credentials and clean-machine lifecycle evidence are unavailable in this worktree; public release remains blocked until the owner supplies/configures them and the qualification record is completed.

## Session 21 — Six-Cylinder MCP Promotion Media
- **Video**: Recorded a 1920×1080, 30 fps, 52.6-second H.264 clip showing the MTE 3205 example reconstructed through actual MechaSim MCP tool calls (61 components, 94 connections), schema-validated, imported into the workbench, and run in pneumatic mode. The call-progress panel is identified as a video overlay.
- **Screenshots and docs**: Added a frame from the validated/imported circuit to the release screenshot gallery, linked the video and screenshot from the repository README, and retained the separate live Codex AI/MCP 24 V demo.
- **Validation**: Six-cylinder MCP export reported `validated: true`; full Vitest passed (89 files / 679 tests); TypeScript passed; video verified at 1920×1080 / 30 fps / 52.6 seconds. Desktop runtime run 49236345454 and main CI run 49236345581 passed; GitHub reported Windows, Linux, macOS ARM, and macOS Intel package jobs successful.
- **Release status**: The repository has no configured Windows/macOS/Linux signing identities or Linux signing fingerprint variable. Public publishing is still correctly gated, and clean-machine data-persistence/lifecycle evidence remains pending.

## Session 22 — Post-Merge Desktop Release Evidence
- **Candidate**: `main` commit `83a664a1389210341825f0b9afc460710ffe9b5e`, after release-pipeline PR #90 and MCP/demo PR #91 were merged.
- **Verification**: Main CI run `49251146845`, cross-platform run `49251146838`, and desktop runtime run `49251147047` all passed. The desktop run produced Windows x64, Linux x64, macOS Apple Silicon, and Intel bundles. Linux `.deb` install/launch/purge, AppImage launch, and Windows MSI/NSIS install/launch/uninstall passed on GitHub-hosted runners.
- **Artifacts**: Recorded exact temporary artifact IDs, sizes, SHA-256 digests, and expiry in `docs/release/desktop-qualification.md`. They expire 2027-03-14 and are unsigned CI test artifacts, not official downloads.
- **Release blockers**: No repository-level Windows/macOS/Linux signing secrets or verified Linux signing variable are configured. macOS packages were built and checked but not clean-machine installed/launched. Project/settings persistence and manual upgrade behavior remain unqualified. No official MechaSim v1.0.0 release exists; the older `FluidSim_v1.0.0` release is unrelated legacy conversion material.
