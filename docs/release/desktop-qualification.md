# MechaSim desktop release qualification

Updated 2026-12-14. The current `main` application candidate is `9f9c0e60f857e3def8a1aec5137be0ec4c6d2337` (MechaSim PR #86), version `1.0.0`. This record distinguishes CI package checks from final public-release qualification.

## Current candidate

| Gate | Evidence / status |
| --- | --- |
| Source | Current application candidate: `9f9c0e60f857e3def8a1aec5137be0ec4c6d2337`, version `1.0.0`. It includes the 3D pneumatic hose-clearance fix in PR [#82](https://github.com/BayazidHabibSiddikee/MechaSim/pull/82), along with PR [#44](https://github.com/BayazidHabibSiddikee/MechaSim/pull/44) single-click actuation, PR [#72](https://github.com/BayazidHabibSiddikee/MechaSim/pull/72) single-click text annotation, PR [#74](https://github.com/BayazidHabibSiddikee/MechaSim/pull/74) ESP32-CAM webcam preview, PR [#75](https://github.com/BayazidHabibSiddikee/MechaSim/pull/75) first-run clarity and Codex/MCP demo, PR [#64](https://github.com/BayazidHabibSiddikee/MechaSim/pull/64) PCB mapped-symbol editing, PR [#77](https://github.com/BayazidHabibSiddikee/MechaSim/pull/77) pinned ngspice CI install, and PR [#86](https://github.com/BayazidHabibSiddikee/MechaSim/pull/86) MCP catalog pagination and refreshed demo media. |
| Main CI | [Run 49221049780](https://github.com/BayazidHabibSiddikee/MechaSim/actions/runs/49221049780) — success on exact current `main` commit `9f9c0e6`; Node 22, Node 24, Chromium browser tests, and pinned ngspice 45.2 reference validation passed. |
| Desktop runtime | [Run 49221049766](https://github.com/BayazidHabibSiddikee/MechaSim/actions/runs/49221049766) — success on exact current `main` commit `9f9c0e6`; Tauri Rust checks and Linux, Windows, and macOS bundle jobs passed. Linux `.deb` install/launch/uninstall and AppImage launch passed. Windows MSI and NSIS install/launch/uninstall passed. |
| Cross-platform compatibility | [Run 49221049682](https://github.com/BayazidHabibSiddikee/MechaSim/actions/runs/49221049682) — success on exact current `main` commit `9f9c0e6` for Ubuntu, Windows, and macOS. |
| Web deployments | `https://workbench.sim.swordhall.tech/` and `https://sim.swordhall.tech/` both return HTTP 200. Business PR [#15](https://github.com/BayazidHabibSiddikee/Business/pull/15) merged the refreshed Codex/MCP demo and screenshot at `c3aaec2`. However, Vercel marked both Business site deployments rate-limited for 24 hours. The live marketing URL still returns HTTP 200 but serves an older page/media revision. The Vercel build limit must clear before confirming the live page has refreshed; no deployment settings were changed. The workbench availability is separate from desktop installer qualification. |
| Linux CI artifact | `mechasim-Linux-bundle`, 282,407,775 bytes; GitHub SHA-256 archive digest `df7ad00994836e81f494bf54925f531f753a47f8256c008bf07ab7e8c5361ceb`; [download](https://api.github.com/repos/BayazidHabibSiddikee/MechaSim/actions/artifacts/16721612164/zip). |
| Windows CI artifact | `mechasim-Windows-bundle`, 9,308,723 bytes; GitHub SHA-256 archive digest `2b81d58cf36b342c0ad6065eea723983670291b7c304478a31ca7b94b0ac48d6`; [download](https://api.github.com/repos/BayazidHabibSiddikee/MechaSim/actions/artifacts/16721126723/zip). |
| macOS CI artifact | `mechasim-macOS-bundle`, 19,798,391 bytes; GitHub SHA-256 archive digest `e52a97a8329724754b04854e61142d9355046aecc169145694cda31227df9fc5`; [download](https://api.github.com/repos/BayazidHabibSiddikee/MechaSim/actions/artifacts/16720637860/zip). |
| Artifact expiry | 2027-03-14 05:39 UTC. These are temporary workflow artifacts; publish final release files from a tagged release, not from these archives. Each platform archive contains `SHA256SUMS.txt` for its installer files. |
| Signing | **Not qualified.** The desktop workflow now has a release-branch signing gate for Windows Authenticode installers and Linux AppImage/GPG checksum signatures. No signing secrets are configured, so main/PR artifacts remain unsigned and release-candidate jobs will fail until the organization keys are added. macOS signing/notarization is still separate. See [signing runbook](./signing-runbook.md). |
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
