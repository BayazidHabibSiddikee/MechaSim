# MechaSim desktop release qualification

Updated 2026-12-14. The current `main` application candidate is `783b2ad56500f0b0faf1ec07fb3c030a82aab490` (PR #82), version `1.0.0`. This record distinguishes CI package checks from final public-release qualification.

## Current candidate

| Gate | Evidence / status |
| --- | --- |
| Source | Current application candidate: `783b2ad56500f0b0faf1ec07fb3c030a82aab490`, version `1.0.0`. It includes the 3D pneumatic hose-clearance fix in PR [#82](https://github.com/BayazidHabibSiddikee/MechaSim/pull/82), along with PR [#44](https://github.com/BayazidHabibSiddikee/MechaSim/pull/44) single-click actuation, PR [#72](https://github.com/BayazidHabibSiddikee/MechaSim/pull/72) single-click text annotation, PR [#74](https://github.com/BayazidHabibSiddikee/MechaSim/pull/74) ESP32-CAM webcam preview, PR [#75](https://github.com/BayazidHabibSiddikee/MechaSim/pull/75) first-run clarity and Codex/MCP demo, PR [#64](https://github.com/BayazidHabibSiddikee/MechaSim/pull/64) PCB mapped-symbol editing, and PR [#77](https://github.com/BayazidHabibSiddikee/MechaSim/pull/77) pinned ngspice CI install. |
| Main CI | [Run 49208819331](https://github.com/BayazidHabibSiddikee/MechaSim/actions/runs/49208819331) — success on exact current `main` commit `783b2ad`; Node 22, Node 24, Chromium browser tests, and pinned ngspice 45.2 reference validation passed. |
| Desktop runtime | [Run 49208819465](https://github.com/BayazidHabibSiddikee/MechaSim/actions/runs/49208819465) — success on exact current `main` commit `783b2ad`; Tauri Rust checks and Linux, Windows, and macOS bundle jobs passed. Linux `.deb` install/launch/uninstall and AppImage launch passed. Windows MSI and NSIS install/launch/uninstall passed. |
| Cross-platform compatibility | [Run 49208819467](https://github.com/BayazidHabibSiddikee/MechaSim/actions/runs/49208819467) — success on exact current `main` commit `783b2ad` for Ubuntu, Windows, and macOS. |
| Web deployments | `https://workbench.sim.swordhall.tech/` and `https://sim.swordhall.tech/` both return HTTP 200. The Business PR [#14](https://github.com/BayazidHabibSiddikee/Business/pull/14) merged the current landing page and Codex/MCP video, but its Vercel production deployment was rate-limited. The live marketing page still serves an older deployment; Vercel dashboard access is required to retry or inspect that deployment. The workbench availability is separate from desktop installer qualification. |
| Linux CI artifact | `mechasim-Linux-bundle`, 282,408,050 bytes; SHA-256 archive digest `9e58abf02d2f0dd12b2e672ffa6a1d2843b11f575f9a5f5174d65d2d970e7662`; [download](https://api.github.com/repos/BayazidHabibSiddikee/MechaSim/actions/artifacts/16715872563/zip). |
| Windows CI artifact | `mechasim-Windows-bundle`, 9,312,511 bytes; SHA-256 archive digest `2d310b95444e7ec99117d838d71bef1eb4699e2fed2baf2bab09c8c68df1a947`; [download](https://api.github.com/repos/BayazidHabibSiddikee/MechaSim/actions/artifacts/16715563212/zip). |
| macOS CI artifact | `mechasim-macOS-bundle`, 19,798,380 bytes; SHA-256 archive digest `f3b5f5b13ffff4bf91b9ac8d3142a39b2e57581f93c6cf4b835d2253d77e86b7`; [download](https://api.github.com/repos/BayazidHabibSiddikee/MechaSim/actions/artifacts/16715639970/zip). |
| Artifact expiry | 2027-03-14. These are temporary workflow artifacts; publish final release files from a tagged release, not from these archives. Each platform archive contains `SHA256SUMS.txt` for its installer files. |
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
