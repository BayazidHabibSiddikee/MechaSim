# MechaSim desktop release qualification

Updated 2026-12-15 after the MCP demo evidence merge. This record separates GitHub runner
checks from public release qualification. The validated application source
revision is `cc26e8a` (desktop workflow head `62978a6`), version `1.0.0`.
PR #99 changed the MCP simulation validation and its regression coverage;
the workflows below ran against that exact merged source revision.

## Validated application candidate

| Gate | Evidence / status |
| --- | --- |
| Source | `1c4370e7d19d61fb061bed5534cf27e5c9beeba7`, MechaSim `1.0.0`; PR #99 is merged and adds bounded MCP simulation input validation and regression coverage. |
| Main CI | Existing green main validation remains recorded in [Run 49293969428](https://github.com/BayazidHabibSiddikee/MechaSim/actions/runs/49293969428) — Node 22, Node 24, Chromium, and pinned ngspice 45.2 passed. |
| Desktop runtime | [Run 49363277227](https://github.com/BayazidHabibSiddikee/MechaSim/actions/runs/49363277227) — all Rust checks and all four Windows/Linux/macOS bundle jobs passed on the current main head. The signed publish job was skipped because signing secrets and public-release approval are not configured. |
| Linux x64 CI archive | 282,525,621 bytes; [temporary artifact 16798445094](https://api.github.com/repos/BayazidHabibSiddikee/MechaSim/actions/artifacts/16798445094/zip). Contains unsigned `.deb` and AppImage test packages. |
| Windows x64 CI archive | 9,335,498 bytes; [temporary artifact 16794689681](https://api.github.com/repos/BayazidHabibSiddikee/MechaSim/actions/artifacts/16794689681/zip). Contains unsigned MSI and NSIS test packages. |
| macOS Apple Silicon archive | 19,824,991 bytes; [temporary artifact 16793824755](https://api.github.com/repos/BayazidHabibSiddikee/MechaSim/actions/artifacts/16793824755/zip). Contains an unsigned Apple Silicon app/DMG bundle. |
| macOS Intel archive | 19,852,062 bytes; [temporary artifact 16797750823](https://api.github.com/repos/BayazidHabibSiddikee/MechaSim/actions/artifacts/16797750823/zip). Contains an unsigned Intel app/DMG bundle. |
| Artifact expiry | 2027-03-14. These temporary CI artifacts are build/test evidence, not official downloads. |
| Signing | **Not qualified.** The repository has no Windows, Apple, or Linux signing secrets and no verified Linux fingerprint variable. These bundles are unsigned and are not authenticated for public distribution. |
| Runner lifecycle | Linux `.deb` install/launch/purge, AppImage launch, Windows MSI/NSIS install/launch/uninstall, and macOS DMG mount/copy/install/launch/quit passed on fresh GitHub-hosted runners. These runner tests do not verify user-data persistence or manual upgrade behavior on real clean machines. |
| Public release | **No official MechaSim v1.0.0 release exists.** The repository’s older `FluidSim_v1.0.0` release is legacy conversion material, not a MechaSim desktop release. The signed tag-release path remains fail-closed until signing and qualification gates pass. |

## Release decision

The tested CI bundles are useful for internal evaluation and demos. They are
not yet suitable to present as official public downloads: they are unsigned,
and project/settings persistence across first install and manual upgrade has
not been verified on clean machines. Windows, Linux, Apple Silicon, and Intel
macOS bundle generation passes CI; macOS first launch is also smoke-tested on
GitHub-hosted runners.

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
| macOS Apple Silicon DMG | DMG mount/copy/install/launch/quit smoke test on GitHub runner | Pending | N/A for v1; no prior desktop release | Pending |
| macOS Intel DMG | DMG mount/copy/install/launch/quit smoke test on GitHub runner | Pending | N/A for v1; no prior desktop release | Pending |

Do not set `MECHASIM_PUBLIC_RELEASE_APPROVED=clean-machine-qualified` until all
applicable clean-machine checks and signatures are recorded for the exact final
assets.
