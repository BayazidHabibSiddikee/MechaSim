# SKILL.md — Repeatable Engineering Workflows

## Workflow 1: Adding a New Circuit Component
1. **Register Symbol**: Add a `SymbolDefinition` entry to `SYMBOL_LIST` in `src/symbols/catalog.ts` with unique `id`, `domain`, `category`, explicit `ports` (`side`, `label`, `offset`), `defaults`, and `defaultSize`.
2. **Add Classification Sets**: If the component is a source, actuator, valve, gauge, drain, electrical, or digital part, add its `id` to the corresponding `Set` in `src/symbols/catalog.ts`.
3. **Render SVG**: Implement crisp ISO/IEC vector rendering in `src/symbols/renderer.tsx` using pure component geometry (`w`, `h`) and optional `simState`.
4. **Implement Physics**: Add its mathematical behavior in the appropriate pure solver (`src/engine/fluidSolver.ts`, `src/engine/mechanicalSolver.ts`, or `src/engine/electricalSolver.ts`).
5. **Expose Inspector Controls**: Add editable parameters and live readouts in `src/components/PropertiesPanel.tsx`.
6. **Add Tests**: Write deterministic Vitest assertions in `src/__tests__/` verifying expected physical behavior and schema acceptance.

## Workflow 2: Verifying Fluid & Mechanical Solvers Against Hand Calculations
Always validate solver changes against analytical hand formulas:
- **Cylinder Extension Force**: $F_{\text{ext}} = P_A \cdot 10^5 \cdot \frac{\pi D_{\text{bore}}^2}{4}$
- **Cylinder Retraction Force**: $F_{\text{ret}} = P_B \cdot 10^5 \cdot \frac{\pi (D_{\text{bore}}^2 - D_{\text{rod}}^2)}{4}$
- **Piston Acceleration**: $a = \frac{F_A - F_B - F_{\text{load}} - F_{\text{friction}}}{m}$
- **Piston Flow Rate**: $Q_{\text{L/min}} = |v| \cdot A \cdot 60{,}000$
- **Hydraulic Motor Speed**: $n_{\text{rpm}} = \frac{Q_{\text{L/min}} \cdot 1000 \cdot \eta_v}{D_{\text{cc/rev}}}$
- **Hydraulic Motor Torque**: $T_{\text{Nm}} = \frac{\Delta P_{\text{bar}} \cdot D_{\text{cc/rev}}}{20\pi} \cdot \eta_m$
- **Ohm's Law**: $I = \frac{V}{R}$ (requires continuous path from `+` through load to `-`/`0V GND`).

Run `npm test` after every solver edit to verify all analytical assertions pass.

## Workflow 3: Safe Editing & Undo/Redo Invariants
- Every user action that mutates `components` or `connections` (including Properties Panel field/parameter edits) must record a history snapshot via `useHistory`.
- Never call `engine.step()`, `setSimSnapshot()`, or `setConnections()` inside `setComponents(prev => ...)`. Compute next state outside or via refs, then apply state updates cleanly.

## Workflow 4: Pre-Commit / Release Verification Checklist
```bash
npm test      # All Vitest unit & physics tests pass
npm run lint  # Zero TypeScript diagnostics
npm run build # Clean Vite production bundle
```
