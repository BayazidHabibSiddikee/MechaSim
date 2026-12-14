# MechaSim desktop release qualification

Updated 2026-12-14. This record separates GitHub runner checks from public
release qualification. The current `main` candidate is commit
`83a664a1389210341825f0b9afc460710ffe9b5e` (PRs #90 and #91), version `1.0.0`.

## Current main candidate

| Gate | Evidence / status |
| --- | --- |
| Source | `83a664a1389210341825f0b9afc460710ffe9b5e`, MechaSim `1.0.0`; includes the gated release pipeline and MCP six-cylinder demo. |
| Main CI | [Run 49251146845](https://github.com/BayazidHabibSiddikee/MechaSim/actions/runs/49251146845) — Node 22, Node 24, Chromium, pinned ngspice 45.2, and GitGuardian passed on this exact commit. |
| Desktop runtime | [Run 49251147047](https://github.com/BayazidHabibSiddikee/MechaSim/actions/runs/49251147047) — Rust checks and target-specific bundle/lifecycle checks passed for Windows x64, Linux x64, macOS Apple Silicon, and macOS Intel. The signed publish job was skipped because this was a main-branch validation run, not a release tag. |
| Cross-platform compatibility | [Run 49251146838](https://github.com/BayazidHabibSiddikee/MechaSim/actions/runs/49251146838) — Windows, Linux, and macOS checks passed on this exact commit. |
| Linux x64 CI archive | 282,525,249 bytes; GitHub artifact SHA-256 `d57515d039b71d7cfd123b862302d55c69fc85ffe087f6f8085752fec7af393d`; [temporary artifact 16734403005](https://api.github.com/repos/BayazidHabibSiddikee/MechaSim/actions/artifacts/16734403005/zip). Contains unsigned `.deb` and AppImage test packages. |
| Windows x64 CI archive | 9,338,928 bytes; GitHub artifact SHA-256 `ac19127fd4842ac902ed7214ca54ac5c952ebc9b0b11a23a236c2a636ef93715`; [temporary artifact 16733702812](https://api.github.com/repos/BayazidHabibSiddikee/MechaSim/actions/artifacts/16733702812/zip). Contains unsigned MSI and NSIS test packages. |
| macOS Apple Silicon archive | 19,825,003 bytes; GitHub artifact SHA-256 `149bf2ab806118171adfdf7609f52a04b75273e9f3cabbffb50fefe27cc5ded2`; [temporary artifact 16733892607](https://api.github.com/repos/BayazidHabibSiddikee/MechaSim/actions/artifacts/16733892607/zip). Contains an unsigned Apple Silicon app/DMG bundle. |
| macOS Intel archive | 19,852,075 bytes; GitHub artifact SHA-256 `72066838aaf1374ada434d5ef7e7d3cadd34ef017b83c64dc0afe4ae35595fcb`; [temporary artifact 16735225616](https://api.github.com/repos/BayazidHabibSiddikee/MechaSim/actions/artifacts/16735225616/zip). Contains an unsigned Intel app/DMG bundle. |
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
