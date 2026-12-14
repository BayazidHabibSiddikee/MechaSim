# MechaSim desktop release qualification

Updated 2026-12-14 after PR #92 merged. This record separates GitHub runner
checks from public release qualification. The current `main` candidate is
commit `9455e4db8d042b893f927c346c0f4fe57e237793`, version `1.0.0`.

## Current main candidate

| Gate | Evidence / status |
| --- | --- |
| Source | `9455e4db8d042b893f927c346c0f4fe57e237793`, MechaSim `1.0.0`; includes PR #92's MCP demo documentation, screenshots, videos, and recording-script corrections. The PR did not change the Tauri application source. |
| Main CI | [Run 49269561704](https://github.com/BayazidHabibSiddikee/MechaSim/actions/runs/49269561704) — Node 22, Node 24, Chromium, and pinned ngspice 45.2 passed on this exact main commit. |
| Desktop runtime | [Run 49260256231](https://github.com/BayazidHabibSiddikee/MechaSim/actions/runs/49260256231) — Rust checks and target-specific bundle/lifecycle checks passed for Windows x64, Linux x64, macOS Apple Silicon, and macOS Intel on `224d938e1389e2c84670b377c6034cde9c0de7d4`. PR #92 changed no Tauri or frontend application files, so this package validation still covers the current app code. The signed publish job was skipped because this was not an approved release-tag run. |
| Cross-platform compatibility | [Run 49269561658](https://github.com/BayazidHabibSiddikee/MechaSim/actions/runs/49269561658) — Windows, Linux, and macOS checks passed on the current main commit. |
| Linux x64 CI archive | 282,525,596 bytes; GitHub artifact SHA-256 `dc9801fb27375895b11d6eab4bc7043836076344a9ac47fc1bd1e8cf9637d241`; [temporary artifact 16737363722](https://api.github.com/repos/BayazidHabibSiddikee/MechaSim/actions/artifacts/16737363722/zip). Contains unsigned `.deb` and AppImage test packages. |
| Windows x64 CI archive | 9,339,083 bytes; GitHub artifact SHA-256 `9e53c0cd2ba266916a02ae7ef5f9c61ddcc08145abec3f88512f5736503af3b8`; [temporary artifact 16737944861](https://api.github.com/repos/BayazidHabibSiddikee/MechaSim/actions/artifacts/16737944861/zip). Contains unsigned MSI and NSIS test packages. |
| macOS Apple Silicon archive | 19,824,990 bytes; GitHub artifact SHA-256 `0b2507664cfe27bfdae22afe6f5047bd015f0365d438a29a610e94168ed4676b`; [temporary artifact 16739325381](https://api.github.com/repos/BayazidHabibSiddikee/MechaSim/actions/artifacts/16739325381/zip). Contains an unsigned Apple Silicon app/DMG bundle. |
| macOS Intel archive | 19,852,061 bytes; GitHub artifact SHA-256 `0e3c4f4b0288b709a1357558d970709ed5d4203199d37f48b115bb2014b86f88`; [temporary artifact 16736984527](https://api.github.com/repos/BayazidHabibSiddikee/MechaSim/actions/artifacts/16736984527/zip). Contains an unsigned Intel app/DMG bundle. |
| Artifact expiry | 2027-03-14. These temporary CI artifacts are build/test evidence, not official downloads. |
| Signing | **Not qualified.** No repository-level Windows, Apple, or Linux signing secrets or verified Linux fingerprint variable are configured. These bundles are unsigned and are not authenticated for public distribution. |
| Runner lifecycle | Linux `.deb` install/launch/purge, AppImage launch, and Windows MSI/NSIS install/launch/uninstall passed on fresh GitHub-hosted runners. macOS app/DMG artifacts were built and checked, but not installed/launched on clean macOS machines. Runner checks do not verify saved project/settings persistence or manual upgrade behavior. |
| Public release | **No official MechaSim v1.0.0 release exists.** The repository’s older `FluidSim_v1.0.0` release is legacy conversion material, not a MechaSim desktop release. The signed tag-release path remains fail-closed until signing and qualification gates pass. |

## Release decision

The tested CI bundles are useful for internal evaluation and demos. They are
not yet suitable to present as official public downloads: they are unsigned,
and project/settings persistence across first install and manual upgrade has
not been verified on clean machines. Windows, Linux, Apple Silicon, and Intel
macOS bundle generation now passes CI.

MechaSim v1 does not include automatic in-app updates. Users will install later
versions manually. The web workbench and marketing site are separate from the
desktop packages and do not satisfy desktop qualification.

## Clean-machine qualification record

Complete against the final signed release assets using fresh OS snapshots.
Record exact installer hashes, OS build, architecture, snapshot, tester, date,
logs, and screenshots. Test installation without a repository checkout, first
launch, save/reopen of a project and setting, uninstall behavior, and documented
retention of user data.

| Platform / format | CI evidence | Clean first install and persistence | Manual upgrade | Signature / notarization |
| --- | --- | --- | --- | --- |
| Windows x64 MSI | Install/launch/uninstall on GitHub runner | Pending | N/A for v1; no prior desktop release | Pending |
| Windows x64 NSIS | Install/launch/uninstall on GitHub runner | Pending | N/A for v1; no prior desktop release | Pending |
| Linux x64 `.deb` | Install/launch/uninstall on GitHub runner | Pending | N/A for v1; no prior desktop release | Pending |
| Linux x64 AppImage | Launch on GitHub runner; install/uninstall not applicable | Pending | N/A for v1; no prior desktop release | Pending |
| macOS Apple Silicon DMG | Bundle check only | Pending | N/A for v1; no prior desktop release | Pending |
| macOS Intel DMG | Bundle built and checked on GitHub runner; clean-machine install/launch not performed | Pending | N/A for v1; no prior desktop release | Pending |

Do not set `MECHASIM_PUBLIC_RELEASE_APPROVED=clean-machine-qualified` until all
applicable clean-machine checks and signatures are recorded for the exact final
assets.
