# PLC Follow-up Branch Plan

All branches below were created from the same parent revision:

`feat/shared-plc-runtime` at `3227b70b50335a8f7114d89f72fced1d63b3a16b`

Parent pull request: [PR #6](https://github.com/BayazidHabibSiddikee/MechaSim/pull/6), currently open and draft.

## Created branches

| Branch | Purpose | Initial base |
|---|---|---|
| `feat/plc-controller-io-mapping` | Finish per-PLC I/O mapping, hardware capacity limits, and solver integration | `feat/shared-plc-runtime` |
| `feat/plc-physical-force-overrides` | Add per-physical-PLC force overrides, diagnostics, and safe clearing | `feat/shared-plc-runtime` |
| `feat/plc-physical-scan-telemetry` | Add bounded per-scan timing samples and physical PLC timing UI | `feat/shared-plc-runtime` |
| `docs/plc-follow-up-roadmap` | Track current PLC status, acceptance criteria, and branch plan | `feat/shared-plc-runtime` |

The first three are implementation branches. The fourth is the documentation branch containing this plan and the roadmap.

## Recommended implementation order

1. **Controller-scoped I/O mapping** — establishes each physical PLC's own channel assignments and capacity-aware mapping.
2. **Physical force overrides** — uses the same controller identity and hardware channel model, so implementing it before the mapping contract is stable risks a second incompatible addressing layer.
3. **Physical scan telemetry** — can be developed independently, but final UI integration should use the same controller identity and selected-target lifecycle.
4. **Cross-workstream integration** — run full CI and multi-PLC end-to-end tests against the merged feature stack.

## Pull-request stacking rules

- Do not merge these feature branches directly into `main`.
- Keep PR #6 as the parent integration PR until its stack on PR #5 / PR #4 is resolved.
- Follow-up PRs should target `feat/shared-plc-runtime` while PR #6 remains the parent. Merge or cherry-pick one workstream at a time, then update/rebase the other branches onto the new parent head.
- Once PR #6 is merged into its intended integration base, retarget/rebase follow-ups to that same integration base.
- Do not close or merge sibling branches merely because another branch has overlapping files. Reconcile the shared files and preserve controller ownership, fail-safe behavior, and tests.
- Keep follow-up PRs draft until focused tests, complete Node 22 / Node 24 CI, and production build pass.

## Definition of done for every branch

- Tests cover success, invalid input, boundary conditions, and interaction with multiple physical PLCs.
- STOP, RESET, and 24V power loss have explicit tested behavior.
- No duplicate scan execution or cross-controller memory/force/mapping leakage.
- Documentation and the implementation status in `docs/PLC-ROADMAP.md` are updated.
- Full CI is green on the actual branch head.
