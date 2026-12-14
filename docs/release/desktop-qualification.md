# MechaSim desktop release qualification

Updated 2026-12-14 for repository `main` at `ddf2ea25f67fb726e5e5a235d4ca4a9063a383df`. The last application-code change is `018fca021cd5ce2a642fe443c5812e3759c1ac1f`; the only newer commit refreshed release evidence. This record distinguishes CI package checks from final public-release qualification.

## Current candidate

| Gate | Evidence / status |
| --- | --- |
| Source | Repository `main` is `ddf2ea25f67fb726e5e5a235d4ca4a9063a383df`; application code is `018fca021cd5ce2a642fe443c5812e3759c1ac1f`, version `1.0.0`. Merged application work includes PR [#44](https://github.com/BayazidHabibSiddikee/MechaSim/pull/44) for single-click actuation, PR [#72](https://github.com/BayazidHabibSiddikee/MechaSim/pull/72) for single-click text annotation, PR [#74](https://github.com/BayazidHabibSiddikee/MechaSim/pull/74) for ESP32-CAM webcam preview, PR [#75](https://github.com/BayazidHabibSiddikee/MechaSim/pull/75) for first-run clarity and the Codex/MCP demo, PR [#64](https://github.com/BayazidHabibSiddikee/MechaSim/pull/64) for mapped-symbol editing through PCB Studio, and PR [#77](https://github.com/BayazidHabibSiddikee/MechaSim/pull/77) for the pinned ngspice CI install. |
| Main CI | [Run 49197869609](https://github.com/BayazidHabibSiddikee/MechaSim/actions/runs/49197869609) — success on repository head `ddf2ea25`; Node 22, Node 24, Chromium browser tests, and pinned ngspice 45.2 reference validation passed. |
| Desktop runtime | [Run 49195620197](https://github.com/BayazidHabibSiddikee/MechaSim/actions/runs/49195620197) — success on application commit `018fca02`; Tauri Rust checks and Linux, Windows, and macOS bundle jobs passed. Linux `.deb` install/launch/uninstall and AppImage launch passed. Windows MSI and NSIS install/launch/uninstall passed. |
| Cross-platform compatibility | [Run 49197869568](https://github.com/BayazidHabibSiddikee/MechaSim/actions/runs/49197869568) — success on repository head `ddf2ea25` for Ubuntu, Windows, and macOS. |
| Workbench deployment | The PR #64 `Vercel` preview check passed: [deployment](https://vercel.com/2208053mteruet-8609/mechasim/ErKJ9inKRs4sUHCJ7922JTyrxftv). `https://workbench.sim.swordhall.tech/` returns HTTP 200. This confirms the web workbench is reachable; it is separate from desktop installer qualification. |
| Linux CI artifact | `mechasim-Linux-bundle`, 282,408,545 bytes; SHA-256 archive digest `d0b4d6d9cfeb66a9895a437d5ebe3728b33ec923be16f4f8489f3fbbf55995e1`; [download](https://api.github.com/repos/BayazidHabibSiddikee/MechaSim/actions/artifacts/16710194831/zip). |
| Windows CI artifact | `mechasim-Windows-bundle`, 9,311,488 bytes; SHA-256 archive digest `b3856ead6895bbe940ee4e355cda7d1cfabcede8b7626b76e32e543367587a9d`; [download](https://api.github.com/repos/BayazidHabibSiddikee/MechaSim/actions/artifacts/16709619612/zip). |
| macOS CI artifact | `mechasim-macOS-bundle`, 19,798,816 bytes; SHA-256 archive digest `f1d02f65dcf2192b99e122b3d9ed3122b26e07621f8c6fef1604d1a8577fe0b1`; [download](https://api.github.com/repos/BayazidHabibSiddikee/MechaSim/actions/artifacts/16710607181/zip). |
| Artifact expiry | 2027-03-14. These are temporary workflow artifacts; publish final release files from a tagged release, not from these archives. Each platform archive contains `SHA256SUMS.txt` for its installer files. |
| Signing | **Not qualified.** The repository workflow has no signing configuration, and the current Windows installers and Linux packages are unsigned. Organization certificates and secure CI configuration are still required if signed distribution is the release requirement. See [signing runbook](./signing-runbook.md). |
| Clean-machine lifecycle | **Partially qualified in CI only.** Single-run install/launch/uninstall smoke checks passed on GitHub runners. Manual upgrade over an earlier public version, project/settings preservation, and qualification on clean real-machine images remain untested. |

## Release decision

The merged application is suitable for a competition walkthrough and its
current CI packages are useful for internal evaluation. Do not describe these
unsigned CI artifacts as a signed public desktop release. The v1 scope defers
automatic updates; upgrade qualification means manually installing a newer
release over an older installation.

## Clean-machine qualification record

Complete this section against the final signed artifacts on fresh OS snapshots.
Retain screenshots, logs, exact installer hashes, OS build, architecture,
snapshot ID, tester, and test date.

| Platform / format | CI install and first launch | Manual upgrade and data preservation | CI uninstall | Signature verification |
| --- | --- | --- | --- | --- |
| Windows MSI | Pending | Pending | Pending | Pending |
| Windows NSIS | Pending | Pending | Pending | Pending |
| Linux `.deb` | Pending | Pending | Pending | Pending |
| Linux AppImage | Pending | Pending | Pending | Pending |

The CI runner checks do not fill these rows. For each format, install without a
repository checkout, launch the bundled workbench offline for local-only use,
save a project and setting, upgrade manually, verify they survive, then uninstall
and compare remaining user data with the documented retention policy.
