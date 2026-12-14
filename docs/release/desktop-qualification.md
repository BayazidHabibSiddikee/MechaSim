# MechaSim desktop release qualification

Updated 2026-12-14 after PR #94 merged. This record separates GitHub runner
checks from public release qualification. The current `main` commit is
`1fb609e7ee860511ba20951a2029175bb4bb7c5b`, version `1.0.0`. The application
source is unchanged from the validated PR #92 release candidate; PRs #93 and
#94 updated release evidence and desktop workflow scheduling.

## Current main candidate

| Gate | Evidence / status |
| --- | --- |
| Source | `1fb609e7ee860511ba20951a2029175bb4bb7c5b`, MechaSim `1.0.0`; PR #94 makes platform package jobs independent while public publishing still waits for every Rust check and package. The PR changed no application source. |
| Main CI | [Run 49278174011](https://github.com/BayazidHabibSiddikee/MechaSim/actions/runs/49278174011) — Node 22, Node 24, Chromium, and pinned ngspice 45.2 passed on this exact main commit. |
| Desktop runtime | [Run 49278174005](https://github.com/BayazidHabibSiddikee/MechaSim/actions/runs/49278174005) — Rust checks and target-specific bundle/lifecycle checks passed for Windows x64, Linux x64, macOS Apple Silicon, and macOS Intel on this exact main commit. The signed publish job was skipped because this was not an approved release-tag run. |
| Cross-platform compatibility | [Run 49278174146](https://github.com/BayazidHabibSiddikee/MechaSim/actions/runs/49278174146) — Windows, Linux, and macOS checks passed on this exact main commit. |
| Linux x64 CI archive | 282,524,984 bytes; GitHub artifact SHA-256 `35cc049202e901e45351ec8add32f443752b086c4b3873ce1ddf627a3dc05df4`; [temporary artifact 16748017437](https://api.github.com/repos/BayazidHabibSiddikee/MechaSim/actions/artifacts/16748017437/zip). Contains unsigned `.deb` and AppImage test packages. |
| Windows x64 CI archive | 9,336,085 bytes; GitHub artifact SHA-256 `b19efafed97b2e2b054d545f56a5628e10f83daf96c1607bc6d06340dbec7a47`; [temporary artifact 16748631390](https://api.github.com/repos/BayazidHabibSiddikee/MechaSim/actions/artifacts/16748631390/zip). Contains unsigned MSI and NSIS test packages. |
| macOS Apple Silicon archive | 19,824,997 bytes; GitHub artifact SHA-256 `a717f301649840c9f365d9d4a2c6737ba8eab3f210ccd8be185240722ff91f3c`; [temporary artifact 16748035957](https://api.github.com/repos/BayazidHabibSiddikee/MechaSim/actions/artifacts/16748035957/zip). Contains an unsigned Apple Silicon app/DMG bundle. |
| macOS Intel archive | 19,852,056 bytes; GitHub artifact SHA-256 `ef4fa826e0d762310244609d61c8a400d16be1bab0912c9259f66fbc15882838`; [temporary artifact 16746478813](https://api.github.com/repos/BayazidHabibSiddikee/MechaSim/actions/artifacts/16746478813/zip). Contains an unsigned Intel app/DMG bundle. |
| Artifact expiry | 2027-03-14. These temporary CI artifacts are build/test evidence, not official downloads. |
| Signing | **Not qualified.** The repository has no Windows, Apple, or Linux signing secrets and no verified Linux fingerprint variable. These bundles are unsigned and are not authenticated for public distribution. |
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
