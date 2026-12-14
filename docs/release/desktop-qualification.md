# MechaSim desktop release qualification

Updated 2026-12-14. The application-code baseline is `018fca021cd5ce2a642fe443c5812e3759c1ac1f`; subsequent commits on `main` have only refreshed release evidence. This record distinguishes CI package checks from final public-release qualification.

## Current candidate

| Gate | Evidence / status |
| --- | --- |
| Source | Application source baseline: `018fca021cd5ce2a642fe443c5812e3759c1ac1f`, version `1.0.0`. No application-code changes have landed since this build. Merged application work includes PR [#44](https://github.com/BayazidHabibSiddikee/MechaSim/pull/44) for single-click actuation, PR [#72](https://github.com/BayazidHabibSiddikee/MechaSim/pull/72) for single-click text annotation, PR [#74](https://github.com/BayazidHabibSiddikee/MechaSim/pull/74) for ESP32-CAM webcam preview, PR [#75](https://github.com/BayazidHabibSiddikee/MechaSim/pull/75) for first-run clarity and the Codex/MCP demo, PR [#64](https://github.com/BayazidHabibSiddikee/MechaSim/pull/64) for mapped-symbol editing through PCB Studio, and PR [#77](https://github.com/BayazidHabibSiddikee/MechaSim/pull/77) for the pinned ngspice CI install. |
| Main CI | [Run 49200037889](https://github.com/BayazidHabibSiddikee/MechaSim/actions/runs/49200037889) — success on the documentation-only PR that refreshed this record; Node 22, Node 24, Chromium browser tests, and pinned ngspice 45.2 reference validation passed. |
| Desktop runtime | [Run 49195620197](https://github.com/BayazidHabibSiddikee/MechaSim/actions/runs/49195620197) — success on application commit `018fca02`; Tauri Rust checks and Linux, Windows, and macOS bundle jobs passed. Linux `.deb` install/launch/uninstall and AppImage launch passed. Windows MSI and NSIS install/launch/uninstall passed. |
| Cross-platform compatibility | [Run 49200755031](https://github.com/BayazidHabibSiddikee/MechaSim/actions/runs/49200755031) — success on main after the previous documentation-only merge, for Ubuntu, Windows, and macOS. |
| Workbench deployment | The PR #64 `Vercel` preview check passed: [deployment](https://vercel.com/2208053mteruet-8609/mechasim/ErKJ9inKRs4sUHCJ7922JTyrxftv). `https://workbench.sim.swordhall.tech/` returns HTTP 200. This confirms the web workbench is reachable; it is separate from desktop installer qualification. |
| Linux CI artifact | `mechasim-Linux-bundle`, 282,408,545 bytes; SHA-256 archive digest `d0b4d6d9cfeb66a9895a437d5ebe3728b33ec923be16f4f8489f3fbbf55995e1`; [download](https://api.github.com/repos/BayazidHabibSiddikee/MechaSim/actions/artifacts/16710194831/zip). |
| Windows CI artifact | `mechasim-Windows-bundle`, 9,311,488 bytes; SHA-256 archive digest `b3856ead6895bbe940ee4e355cda7d1cfabcede8b7626b76e32e543367587a9d`; [download](https://api.github.com/repos/BayazidHabibSiddikee/MechaSim/actions/artifacts/16709619612/zip). |
| macOS CI artifact | `mechasim-macOS-bundle`, 19,798,816 bytes; SHA-256 archive digest `f1d02f65dcf2192b99e122b3d9ed3122b26e07621f8c6fef1604d1a8577fe0b1`; [download](https://api.github.com/repos/BayazidHabibSiddikee/MechaSim/actions/artifacts/16710607181/zip). |
| Artifact expiry | 2027-03-14. These are temporary workflow artifacts; publish final release files from a tagged release, not from these archives. Each platform archive contains `SHA256SUMS.txt` for its installer files. |
| Signing | **Not qualified.** The repository workflow has no signing configuration, and the current Windows installers and Linux packages are unsigned. Organization certificates and secure CI configuration are still required if signed distribution is the release requirement. See [signing runbook](./signing-runbook.md). |
| Clean-machine lifecycle | **Partially qualified in CI only.** Windows MSI/NSIS and Linux `.deb` install/launch checks passed on GitHub runners; Windows uninstall and `.deb` uninstall also passed. AppImage launch passed. No earlier MechaSim desktop release exists, so upgrade-over-previous-MechaSim-release testing is **not applicable to v1**. Project/settings persistence and qualification on clean real-machine images remain untested. |

## Release decision

The merged application is suitable for a competition walkthrough and its
current CI packages are useful for internal evaluation and recording a
competition walkthrough. Do not describe these unsigned CI artifacts as a
signed public desktop release. The v1 scope defers automatic updates. Since
there is no earlier MechaSim desktop release, upgrade-over-previous-MechaSim
qualification is not a v1 gate; first-install project/settings persistence,
clean real-machine lifecycle checks, and any required signing remain open.

## Clean-machine qualification record

Complete this section against the final signed artifacts on fresh OS snapshots.
Retain screenshots, logs, exact installer hashes, OS build, architecture,
snapshot ID, tester, and test date.

| Platform / format | CI lifecycle evidence | First-install project/settings persistence on clean machine | Upgrade over prior MechaSim release | Signature verification |
| --- | --- | --- | --- | --- |
| Windows MSI | Install/launch/uninstall passed on GitHub runner | Pending | N/A for v1 | Pending |
| Windows NSIS | Install/launch/uninstall passed on GitHub runner | Pending | N/A for v1 | Pending |
| Linux `.deb` | Install/launch/uninstall passed on GitHub runner | Pending | N/A for v1 | Pending |
| Linux AppImage | Launch passed on GitHub runner; install/uninstall not applicable to this format | Pending | N/A for v1 | Pending |

The CI runner checks do not establish clean-machine persistence or signing. For
each installable format, install without a repository checkout on a clean real
machine, launch the bundled workbench offline for local-only use, save a project
and setting, restart and verify they survive, then uninstall and compare
remaining user data with the documented retention policy. No prior MechaSim
desktop version is available for an upgrade test; revisit that gate after the
first release if a v1.0.x-to-v1.1 upgrade is planned.
