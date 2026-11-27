# FluidSim Studio — Staged Delivery Record

**Repository:** `/home/bayazid/Documents/Fluidsim-Linux`
**Origin:** `https://github.com/BayazidHabibSiddikee/Fluidsim-Linux.git`
**Baseline `main` Commit:** `813bb681043f08613fd85796bd920f97db24cdde` (`feat(ui): add scope, learning, and parts list modules`)
**Backup Branch:** `backup/main-baseline` (`813bb681043f08613fd85796bd920f97db24cdde`, `main` preserved untouched)
**Working Branch:** `prod/release-readiness`

---

## Stage 0 — Baseline Audit (Pre-Modification State)

### Confirmed Problems
1. **Git State & Script Mode Bits (R1):**
   - `main` and `origin/main` matched identically at `813bb681043f08613fd85796bd920f97db24cdde`.
   - Local working tree had untracked `package-lock.json` and mode-bit changes (`100644 -> 100755`) on `install.sh` and `run.sh` (commit `e9e11eb` had accidentally stripped `100755` executable bits).
2. **CI Lockfile & Playwright Integration Gaps (R4):**
   - `.github/workflows/ci.yml` configured `actions/setup-node@v4` with `cache: npm`, which fails on clean runners (`Dependencies lock file is not found`) because `bun.lock` was tracked while `package-lock.json` was untracked.
   - `package.json` lacked `@playwright/test`, `@axe-core/playwright`, and a `"test:e2e": "playwright test"` script even though `playwright.config.ts` and `e2e/smoke.spec.ts` already existed.
   - `.github/workflows/ci.yml` ran `lint`, `test`, and `build` only — no Playwright Chromium install, `npm run test:e2e`, or failure artifact upload.
   - `.gitignore` did not ignore Playwright output directories (`playwright-report/`, `test-results/`, `blob-report/`, `playwright/.cache/`).
3. **Prior R1 Fix Regression Test Gaps (R1):**
   - `parametricGeometry3D.test.ts` covered `cylinder_double` scaling and `updateCylinderParametricMeshes` only on `cylinder_double`, lacking full rebuild/update tests for `cylinder_single`, `cylinder_telescopic` (dynamic stage changes), `cylinder_cushioned` (`cushionScrew` scaling), and numeric clamping invariants.
   - `portMapping3D.test.ts` tested physical 3D port fitting meshes on only 18 of 109 `SYMBOL_LIST` symbols, lacked combined `updateCylinderParametricMeshes` + rotation + explode-lift tube tracking checks, and lacked `resolveWorldPortAnchor` unknown/ambiguous port fallback tests.
   - `electricalSolver.test.ts` tested single/two-loop DC circuits but lacked 3-circuit isolation, parallel/daisy-chain KCL branch distribution with ammeters, and simultaneous DC + direct AC + Transformer tests.
   - `auditFixesAnd3D.test.ts` lacked trapped-pressure hold tests for `cylinder_double` behind a closed-center `4/3` valve under `load_force`, pre-charged `accumulator` behind closed `check_valve`/`valve_2_2`, pneumatic isolated chambers, and `internal_leakage` edge cases (`0`, `-5`, `NaN`, `fault_mode: 'leak'`).
4. **Deferred Backlog Logged for Subsequent Milestones (M2–M5):**
   - **M2 (Physics/Engine):** `computeCylinderGeometryParams` (`src/components/digitalTwin/portMapping.ts:221,235,237`) lacks `Number.isFinite` guards on `bore`, `stroke`, and `stages`; `mechanicalSolver.ts:40-43` uses `Math.min(boreMm - 4, Math.max(4, ...))` vs `portMapping.ts` `[Math.max(4, boreMm * 0.16), boreMm * 0.88]`; `electricalSolver.ts:2187-2205` spanning-tree DFS leaves same-net wire loop chord edges at `0 A`; `electricalSolver.ts:2001-2097` omits `current_source` from `activeSuppliesPerPosNet`/`returnSinksPerNet`; `electricalSolver.ts:410,434,2152-2158` couples `ground`/`rail_0v` via shared `GND_BUS`; `networkSolver.ts:347` bleeds only `def.ports[0]` for non-fault `internal_leakage`; `hydraulicSolver.ts:712,930` passes raw `'master'` mode instead of `effectiveFluidMode` to cylinder/pipe functions; plus R2 features (`counterbalance_valve`, `proportional_4_3`, `pressure_transducer`, `accumulator` `polytropic_n`, `circuitSchema.ts`/`scopeStream.ts` alignment, and analytical benchmarks).
   - **M3 (CAD):** Accurate `CadGeometryFidelity` classification in `cadImporter.ts` and `stepParser.ts`.
   - **M4 (Digital Twin, Wire UI & Workflows):** Missing `typeof document === 'undefined'` guard in `src/components/digitalTwin/componentBuilders.ts:2292` for the 9 OLED-equipped symbols in headless Node; `src/App.tsx:875-1075` header toolbar responsive overflow at `1280x720` (discovered when `...devices['Desktop Chrome']` in `playwright.config.ts` forced `1280x720`, causing `<div class="hidden md:flex items-center gap-1">` to overlap `Split`/`3D Twin`/`PLC` buttons, corroborated by `test-results/.../test-failed-1.png`); unified `SimulationSnapshot` consumption in `wireVisuals.ts`/`CircuitCanvas.tsx`/`DigitalTwinView.tsx`; selected-wire `length_m`/`diameter_mm` UI; guided labs, live formulas, troubleshooting, validation gate, replay, BOM fix, and WCAG accessibility.
   - **M5 (Packaging & Release):** Offline font self-hosting (`index.html`), native Linux packaging (Tauri/`.deb`/AppImage/desktop entry/icons), `LICENSE`, `THIRD_PARTY_NOTICES.md`, comprehensive `README.md`.

### Baseline Verification Commands & Results
- `npm run lint` (`tsc --noEmit`): **exit 0**
- `npm test` (`vitest run`): **exit 0** — `18` test files passed, `142` tests passed in `2.01s`
- `npm run build` (`vite build`): **exit 0** — `2282` modules transformed, built in `5.38s` (`dist/index.html` `1.29 kB`, `dist/assets/index-B6ruVWk5.css` `68.94 kB`, `dist/assets/index-fkMw57mh.js` `2,444.59 kB`)

---

## Stage 1 — Milestone M1 (Baseline, CI & R1 Verification)

### Confirmed Problems Addressed
- Safe git backup (`backup/main-baseline`) and working branch (`prod/release-readiness`) created at `813bb681043f08613fd85796bd920f97db24cdde`, preserving `main` untouched.
- Restored and committed `100755` executable permissions on `install.sh` and `run.sh`.
- Resolved CI npm lockfile mismatch (`package-lock.json` generated and committed with `@playwright/test` and `@axe-core/playwright`) and integrated Playwright E2E + failure artifact upload into `.github/workflows/ci.yml`.
- Expanded regression test suites across all 4 prior R1 fixes (`parametricGeometry3D`, `portMapping3D`, `electricalSolver`, `auditFixesAnd3D`).

### Files Changed
- `install.sh` (mode `100644 -> 100755`, content unchanged)
- `run.sh` (mode `100644 -> 100755`, content unchanged)
- `package.json` (`test:e2e` script; `@playwright/test: ^1.65.1`, `@axe-core/playwright: ~4.13.0` devDependencies)
- `package-lock.json` (generated & tracked authoritative npm lockfile)
- `.gitignore` (Playwright report/cache output directories ignored)
- `playwright.config.ts` (`forbidOnly`, `workers`, `screenshot: 'only-on-failure'`, `webServer.timeout: 60_000`, `--enable-unsafe-swiftshader`, explicit `viewport: { width: 1440, height: 900 }` placed after `...devices['Desktop Chrome']` so Desktop Chrome's `1280x720` default does not override it)
- `.github/workflows/ci.yml` (`matrix.node-version: ['22.x', '24.x']`, `npm ci`, `npm run lint`, `npm test`, `npm run build`, `npx playwright install --with-deps chromium`, `npm run test:e2e`, matrix-unique failure artifacts)
- `src/__tests__/parametricGeometry3D.test.ts` (expanded)
- `src/__tests__/portMapping3D.test.ts` (expanded)
- `src/__tests__/electricalSolver.test.ts` (expanded)
- `src/__tests__/auditFixesAnd3D.test.ts` (expanded)
- `docs/STAGED_DELIVERY_RECORD.md` (this record)

### Engineering Decisions
1. **Branch-Only Backup (`backup/main-baseline`):** Created `backup/main-baseline` as a Git branch at `main` (`813bb681043f08613fd85796bd920f97db24cdde`) rather than creating both a branch and tag of the same name, avoiding ambiguous refname warnings.
2. **Authoritative Lockfile (`package-lock.json` vs `bun.lock`):** Committed `package-lock.json` because both `install.sh` and `.github/workflows/ci.yml` run `npm` (`npm ci` / `cache: npm`) and `bun` is not part of the active runtime/CI toolchain. `bun.lock` remains tracked in the repo as a legacy artifact superseded by `package-lock.json`.
3. **CI Node Matrix Alignment (`['22.x', '24.x']` for `vitest@5.1.2`):** Initial M1 configured `node-version: [20.x, 22.x]` and pinned `@axe-core/playwright@~4.13.0` (`engines: undefined`), overlooking that `main`'s `package.json` already specifies `"vitest": "^5.1.1"` (resolved to `vitest@5.1.2` in `package-lock.json`), whose `engines.node` is `^22.12.0 || ^24.0.0 || >=26.0.0` and whose compiled bundles invoke Node 21+/22+ APIs (`Object.groupBy`, `Promise.withResolvers`, `module.findPackageJSON`). Additionally, `@tailwindcss/oxide-wasm32-wasi@4.3.5` requires `^20.19.0 || ^22.13.0 || >=23.5.0`. Updating `.github/workflows/ci.yml` `matrix.node-version` from `[20.x, 22.x]` to `['22.x', '24.x']` satisfies all `122/122` `engines.node` declarations in `package-lock.json` (on Node `22.14+`/`22.21+` and `24.x`, including `vitest@5.1.2`, `vite@6.4.6`, `@playwright/test@1.65.1`, `@axe-core/playwright@4.13.0`, and `@tailwindcss/oxide-wasm32-wasi@4.3.5`) while preserving `main`'s `vitest@^5.1.1` stack intact per R4.
4. **Executable Mode Bits (`install.sh`, `run.sh`):** Preserved `100755` without modifying script contents, reversing the accidental permission strip in commit `e9e11eb`.
5. **No Production Source Edits in M1:** Left `src/engine/**`, `src/core/**`, `src/components/**`, `src/symbols/**`, `src/App.tsx`, and `e2e/smoke.spec.ts` untouched; documented discovered solver/component/UI edge cases (`portMapping.ts` NaN guards, `componentBuilders.ts:2292` OLED `document.createElement('canvas')`, `electricalSolver.ts` chord/`current_source`/`GND_BUS`, `networkSolver.ts:347` single-port bleed, `src/App.tsx:875-1075` `1280x720` header toolbar overflow) for M2/M4.
6. **Playwright `Desktop Chrome` Viewport Override (`playwright.config.ts`):** Initial `npm run test:e2e` failed at `e2e/smoke.spec.ts:32` because `...devices['Desktop Chrome']` silently overrode top-level `use.viewport` (`1440x900`) to `1280x720`, exposing the `src/App.tsx:875-1075` header toolbar overlap at `1280px`. Overriding `viewport: { width: 1440, height: 900 }` inside `projects[0].use` after `...devices['Desktop Chrome']` restores the intended `1440x900` desktop viewport cleanly while logging the `1280px` responsive overflow defect for M4.

### Tests Added
- **`src/__tests__/parametricGeometry3D.test.ts` (+2 tests, 7 -> 9):**
  - `builds and updates cylinder_single, cylinder_telescopic, and cylinder_cushioned via buildComponentAssembly3D and updateCylinderParametricMeshes` (verifies `A`/`T` ports, dynamic stage count `3 -> 5` with extension preservation, and `cushionScrew` scaling).
  - `enforces parametric clamping invariants on bore, rod_diameter vs bore, stroke, stages, and extension`.
- **`src/__tests__/portMapping3D.test.ts` (+2 tests, 7 -> 9; expanded 18-symbol check -> all 109 symbols):**
  - Expanded `renders physical 3D port fitting meshes in exact geometric coincidence with internal port specs across all 109 catalog symbols` (with localized `finally`-restored Canvas2D stub for the 9 OLED symbols).
  - Added `falls back safely to rig.portAnchor and +Y normal in resolveWorldPortAnchor for unknown or ambiguous port references`.
  - Added `keeps port anchors and connected tubes coincident after updateCylinderParametricMeshes, rotation, and explode lift`.
- **`src/__tests__/electricalSolver.test.ts` (+3 tests, 8 -> 11):**
  - `isolates supply and wire currents across three simultaneous independent DC circuits without global cross-talk`.
  - `distributes KCL currents accurately across parallel branches and daisy-chained bus feeders` (star parallel branches with ammeters + daisy-chained trunk bus).
  - `solves isolated DC, direct AC, and step-down Transformer AC networks simultaneously without current bleed`.
- **`src/__tests__/auditFixesAnd3D.test.ts` (+4 tests, 9 -> 13):**
  - `holds trapped pressure with zero bleed on a double-acting cylinder behind a closed 4/3 center-closed valve under external load_force` (verifies zero bleed hold, then load retraction & depressurization when explicit `internal_leakage` is enabled).
  - `holds pre-charged accumulator pressure and fluid volume behind a closed check_valve and closed 2/2 valve with zero phantom leakage`.
  - `holds pneumatic pressure in an isolated chamber with zero phantom decay`.
  - `treats internal_leakage 0, negative, and NaN as zero bleed while decaying on positive internal_leakage and fault_mode leak`.

### Commands Executed & Actual Results
Verification commands executed sequentially on branch `prod/release-readiness` after updating `.github/workflows/ci.yml` (and re-verified clean after the final `docs/STAGED_DELIVERY_RECORD.md` edit):
1. `.github/workflows/ci.yml` YAML validation (`python3 -c "import yaml; ..."`): **exit 0** (`YAML valid; matrix: {'node-version': ['22.x', '24.x']}`)
2. `package-lock.json` `engines.node` audit across all 227 package entries (122 with `engines.node`): **exit 0**
   - Node `20.19.0`: `121/122` compatible; `1` incompatible (`node_modules/vitest@5.1.2 (^22.12.0 || ^24.0.0 || >=26.0.0)`)
   - Node `22.14.0`: `122/122` compatible; `0` incompatible
   - Node `22.21.0`: `122/122` compatible; `0` incompatible
   - Node `24.0.0`: `122/122` compatible; `0` incompatible
3. `npm run lint` (`tsc --noEmit`) -> **exit 0**
4. `npm test` (`vitest run`) -> **exit 0** (`Test Files 18 passed (18)`, `Tests 153 passed (153)`, `Duration 1.34s`)
   - `src/__tests__/parametricGeometry3D.test.ts`: `9 passed (9)`
   - `src/__tests__/portMapping3D.test.ts`: `9 passed (9)` (including all 109 `SYMBOL_LIST` symbols)
   - `src/__tests__/electricalSolver.test.ts`: `11 passed (11)`
   - `src/__tests__/auditFixesAnd3D.test.ts`: `13 passed (13)`
5. `npm run build` (`vite build`) -> **exit 0** (`2282 modules transformed`, `built in 3.58s`; `dist/index.html 1.29 kB`, `dist/assets/index-B6ruVWk5.css 68.94 kB`, `dist/assets/index-fkMw57mh.js 2,444.59 kB`)
6. `npm run test:e2e` (`playwright test`) -> **exit 0** (`3 passed (11.4s)` in headless Chromium with SwiftShader WebGL)

### Remaining Risks & Limitations
- `install.sh` enforces a Node `>=20` runtime/build floor (`NODE_MAJOR -lt 20`), which suffices for `npm run lint` and `vite build` (`vite@6.4.6` accepts `^20.0.0`, `@tailwindcss/oxide-wasm32-wasi` accepts `^20.19.0`), whereas running the test suite (`npm test` / `vitest@5.1.2`) requires Node `^22.12.0 || ^24.0.0 || >=26.0.0` (`22.14+` for `module.findPackageJSON` automocking). This gap between `install.sh` (`>=20`) and `vitest@5.1.2` (`22.x`/`24.x`/`>=26.0.0`) is documented for M5 installer alignment.
- `src/App.tsx:875-1075` header toolbar overflows horizontally at `1280x720` (`hidden md:flex` controls overlap `Split`/`3D Twin`/`PLC`), requiring responsive layout fixes in M4 before supporting `1280px` desktop/laptop viewports.
- `tsconfig.json` includes `["src"]` only, so `npm run lint` (`tsc --noEmit`) does not typecheck `playwright.config.ts` or `e2e/*.ts` (queued for `E2E_TRACK` / `tsconfig.e2e.json`).
- `bun.lock` is superseded by `package-lock.json` and no longer synced to `package.json`.
- Newly surfaced R1 edge cases (`portMapping.ts` `NaN` guards on `bore`/`stroke`/`stages`, `componentBuilders.ts:2292` unguarded `document.createElement('canvas')`, `electricalSolver.ts` same-net chord `0 A` / `current_source` / `GND_BUS` coupling, `networkSolver.ts:347` single-port non-fault bleed) plus R2/R3/R5 features remain queued for M2–M5.

---

## Subsequent Stages (Roadmap)
- **Stage 2 — Milestone M2:** Engine Physics & Analytical Benchmarks *(Planned)*
- **Stage 3 — Milestone M3:** CAD Geometry Fidelity *(Planned)*
- **Stage 4 — Milestone E2E_TRACK:** Independent Opaque-Box E2E Test Suite *(Planned)*
- **Stage 5 — Milestone M4:** Unified State, Wire UI, Workflows & A11y *(Planned)*
- **Stage 6 — Milestone M5:** Linux Native Packaging & Release Readiness *(Planned)*
- **Stage 7 — Milestone M6:** Final E2E Pass, Tier 5 Hardening & Forensic Audit *(Planned)*
