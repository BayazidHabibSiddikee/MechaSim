# AGENTS.md — AI Coding Agent Handbook

## Project Overview
**FluidSim Studio** is a React 19 + TypeScript + Vite 6 + Tailwind CSS v4 multi-domain mechatronics simulator (Hydraulic, Pneumatic, Electrical, and Digital Logic) with ISO 1219 / IEC schematic drafting, modular physics solvers, and real-time Recharts telemetry.

## Build, Lint & Test Commands
```bash
npm run dev      # Start Vite dev server on port 3000 (host 0.0.0.0 for AI Studio preview)
npm run build    # Production bundle via Vite
npm run lint     # TypeScript strict type-check (tsc --noEmit)
npm test         # Run Vitest unit & physics verification suite (vitest run)
```

> **Verification Requirement**: Before finishing any code change, always run `npm test`, `npm run lint`, and `npm run build` and confirm zero errors.

## Architecture Rules
1. **Strict Solver Separation** (`src/engine/`):
   - `fluidSolver.ts` — Hydraulic & pneumatic pressure-flow network solver (pure TypeScript, zero React imports).
   - `mechanicalSolver.ts` — Cylinder Newton's 2nd law dynamics & motor displacement/torque physics (pure TypeScript, zero React imports).
   - `electricalSolver.ts` — Closed-loop DC electrical solver (continuity, Ohm's law, short-circuit/fuse protection) & digital logic evaluator (pure TypeScript, zero React imports).
   - `simulation.ts` — `FluidSimEngine` orchestrator combining the three solvers into a single `SimulationSnapshot`.
   - `validator.ts` — O(V + E) bidirectional circuit topology diagnostics.
2. **Strict Schema & Port Validation**:
   - All external circuit JSON files MUST pass `validateCircuitData()` in `src/core/validation/circuitSchema.ts` before entering React state.
   - `findPortOnComponent()` in `src/symbols/catalog.ts` MUST return `null` on unknown ports — never silently fall back to `ports[0]`.
3. **Pure React State & Hook Boundaries** (`src/hooks/`):
   - Never invoke simulation steps, audio side effects, or other `setState` calls inside a React `setState(prev => ...)` updater callback.
   - Keep history management in `useHistory.ts`, fixed-timestep simulation loop in `useSimulation.ts`, and zoom/pan viewport math in `useViewport.ts`.
4. **No Fake Physics Constants**:
   - Do not introduce arbitrary scaling hacks (e.g., `mass * 35`). Derive actuator acceleration from $a = (F_{\text{net}} - F_{\text{friction}} - F_{\text{load}}) / m$ and keep units consistent: pressure in `bar` ($1\text{ bar} = 10^5\text{ Pa}$), flow in `L/min`, length in `mm`/`m`, force in `N`, current in `A`, resistance in `Ω`.

## Runtime & Environment Constraints
- **Port 3000**: Dev server must serve on port `3000`.
- **Host Policy**: `vite.config.ts` defaults to `host: '0.0.0.0'` and `allowedHosts: true` so the AI Studio preview iframe works. Local developers can tighten this via `VITE_HOST=127.0.0.1` and `VITE_ALLOWED_HOSTS=localhost,127.0.0.1`.
- **HMR**: Disabled (`hmr: false`) in sandboxed preview environments.
- **Browser APIs**: Avoid `window.alert`, `window.confirm`, and `window.open`.

## Documentation Map
- `README.md` — Human onboarding and quick start
- `MISSION.md` — Full technical audit and long-term vision
- `PLAN.md` — Product scope, non-goals, and phased milestones
- `BACKLOG.md` — Prioritized task tracker (`Now`, `Next`, `Later`, `Done`)
- `SESSIONS.md` — Chronological engineering log & decisions
- `DESIGN.md` — Visual tokens, typography, and layout discipline
- `SCHEMA.md` — Circuit JSON schema and simulation state contracts
- `SKILL.md` — Repeatable step-by-step workflows for contributors/agents
