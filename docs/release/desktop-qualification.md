# MechaSim desktop release qualification

Updated 2026-12-14 for the current `main` head. This record distinguishes CI
package checks from final public-release qualification.

## Current candidate

| Gate | Evidence / status |
| --- | --- |
| Source | `main` at `76c288ae0695e254aee0fdd5cc41ac72fd5626a1`, application version `1.0.0`. PR [#74](https://github.com/BayazidHabibSiddikee/MechaSim/pull/74) adds the ESP32-CAM webcam preview behavior; PR [#75](https://github.com/BayazidHabibSiddikee/MechaSim/pull/75) improves first-run clarity and adds the Codex/MCP demo. Both are merged. |
| Main CI | [Run 49186806606](https://github.com/BayazidHabibSiddikee/MechaSim/actions/runs/49186806606) — success on this commit; Node 22, Node 24, Chromium browser tests, and pinned ngspice reference validation passed. |
| Desktop runtime | [Run 49186806629](https://github.com/BayazidHabibSiddikee/MechaSim/actions/runs/49186806629) — success on this commit; Tauri Rust checks and Linux, Windows, and macOS bundle jobs passed. Linux `.deb` install/launch/uninstall and AppImage launch passed. Windows MSI and NSIS install/launch/uninstall passed. |
| Cross-platform compatibility | [Run 49186806705](https://github.com/BayazidHabibSiddikee/MechaSim/actions/runs/49186806705) — success on this commit. |
| Workbench deployment | The `Vercel` check for this commit is successful: [deployment](https://vercel.com/2208053mteruet-8609/mechasim/2pBwCwxrPrLVz2c5jknJ9kmcWBFT). At the 2026-12-14 check, `https://workbench.sim.swordhall.tech/` returned HTTP 200. This confirms the web workbench is reachable; it is separate from desktop installer qualification. |
| Linux CI artifact | `mechasim-Linux-bundle`, 282,405,137 bytes; SHA-256 archive digest `a4490b2dae15fb6637a396f865c77b508b78def56b9dcb9e3f61ea4a02678fb7`; [download](https://api.github.com/repos/BayazidHabibSiddikee/MechaSim/actions/artifacts/16707196537/zip). |
| Windows CI artifact | `mechasim-Windows-bundle`, 9,309,743 bytes; SHA-256 archive digest `82d9de5084ef447bb67a171f9ba8c7793cc02aad4c67c62d433071c1f68297d6`; [download](https://api.github.com/repos/BayazidHabibSiddikee/MechaSim/actions/artifacts/16706831726/zip). |
| macOS CI artifact | `mechasim-macOS-bundle`, 19,798,184 bytes; SHA-256 archive digest `be2e9ca7c06eeac747a36bf249d9f1388452233e6c3f8f39f4aa0ff57722d51a`; [download](https://api.github.com/repos/BayazidHabibSiddikee/MechaSim/actions/artifacts/16706827156/zip). |
| Artifact expiry | 2027-03-14. These are temporary workflow artifacts; publish final release files from a tagged release, not from these archives. Each platform archive contains `SHA256SUMS.txt` for its installer files. |
| Signing | **Not qualified.** The repository workflow has no signing configuration, and the current Windows installers and Linux packages are unsigned. Organization certificates and secure CI configuration are still required if signed distribution is the release requirement. See [signing runbook](./signing-runbook.md). |
| Clean-machine lifecycle | **Not qualified.** CI tested installation/launch/uninstall on runners, but did not test an upgrade over an earlier public version or preservation of real user projects/settings on clean Windows/Linux machines. |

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

| Platform / format | Install and first launch | Manual upgrade and data preservation | Uninstall and expected data retention | Signature verification |
| --- | --- | --- | --- | --- |
| Windows MSI | Pending | Pending | Pending | Pending |
| Windows NSIS | Pending | Pending | Pending | Pending |
| Linux `.deb` | Pending | Pending | Pending | Pending |
| Linux AppImage | Pending | Pending | Pending | Pending |

The CI runner checks do not fill these rows. For each format, install without a
repository checkout, launch the bundled workbench offline for local-only use,
save a project and setting, upgrade manually, verify they survive, then uninstall
and compare remaining user data with the documented retention policy.
