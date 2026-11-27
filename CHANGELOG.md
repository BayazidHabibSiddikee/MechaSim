# Changelog

All notable changes to FluidSim Studio are documented here.  
Format: [Keep a Changelog](https://keepachangelog.com/en/1.0.0/) · Versioning: [Semantic Versioning](https://semver.org/).

---

## [Unreleased] — `prod/release-readiness` (active)

### Added
- **Hose/pipe dimension editor in Properties Panel** — selecting a wire now shows editable Inner Diameter (mm) and Length (m) fields; values feed directly into the Darcy–Weisbach pressure-drop solver via the new `updateConnection` history action (with undo/redo support)
- **22 independent analytical physics benchmarks** in `src/__tests__/physicsBenchmarks.test.ts` — Darcy–Weisbach laminar & turbulent, Hagen–Poiseuille proportionality, orifice Q–ΔP, accumulator polytropic gas law, ISO VG 46 & compressed air physical constants; all validated against hand calculations
- **MIT LICENSE** file — required for public release
- **First-run onboarding modal** — shown once to new users with quick-start steps and a "Load Sample Circuit" button; dismissed via localStorage
- **Keyboard focus-visible ring** — global CSS `*:focus-visible` outline using `--fs-accent` colour for all themes; improves keyboard navigation accessibility
- **Simulation Start/Pause button aria-label and title attributes** — screen-reader and tooltip support
- **Header `overflow-x-auto`** — prevents toolbar button overlap at viewport widths below 1280 px
- **Updated README.md** — full feature documentation, requirements table, development commands, branch strategy, and known limitations
- **CHANGELOG.md** (this file)
- **THIRD_PARTY_LICENSES.md** — production dependency license inventory
- **TODO_REMAINING_WORK.txt** — detailed task guide for remaining M4–M6 and E2E milestones

### Fixed
- **CI lockfile mismatch** — `.github/workflows/ci.yml` now uses `npm ci` with `package-lock.json`; previously failed because the CI cache expected an npm lockfile while the repo had `bun.lock`
- **CI Node matrix** — updated to Node.js 22.x / 24.x (required by `vitest@5.1.2`); Node 20.x removed
- **STEP CAD fidelity label** — `cadImporter.ts` now correctly reports `parametric_envelope` when geometry is synthesised from CARTESIAN_POINT cloud (curved NURBS faces only), instead of falsely claiming `step_brep_tessellated`

### Tests
- **Playwright E2E integrated** — `@playwright/test` added to `package.json`, `npm run test:e2e` script added, `playwright.config.ts` updated with Chromium viewport settings; 3/3 E2E smoke tests pass
- **Expanded R1 regression tests** — `auditFixesAnd3D.test.ts`, `portMapping3D.test.ts`, `electricalSolver.test.ts`, `parametricGeometry3D.test.ts` expanded to cover previously addressed fixes (parametric-cylinder, incorrect-port-anchor, global electrical-current, phantom-leakage)
- **Test count**: 142 → 175 passing tests across 19 test files

---

## [1.0.0-dev] — `813bb68` (main branch baseline, November 2026)

### Added
- Parametric 3D geometry and per-port hose routing
- 2D Schematic, Split 2D+3D, and 3D Digital Twin workspace modes
- CAD import and assembly management (FreeCAD, Fusion 360, SolidWorks, STEP, STL, OBJ, GLB, 3MF, DXF)
- Hydraulic pipe resistance and fluid properties (ISO VG 46, compressed air)
- Industrial sensors, PLC Ladder Logic editor, I/O mapping, MCU IDE
- Simulation scope (4-channel oscilloscope), telemetry graph, parts list
- Learning modules and guided experiments
- Collision detection and diagnostic mode
- GitHub Actions CI pipeline
- Playwright smoke-test scaffolding
