# MechaSim desktop release qualification

Updated 2026-12-14 after PR #96 merged. This record separates GitHub runner
checks from public release qualification. The validated application source
revision is `ad562d9d0d9c196e21863f6ee7c1f871f7ae2a9a`, version `1.0.0`.
PR #96 changed only the desktop validation workflow; PRs #95 and #97 changed
only this evidence record. No application source changed after the cited
workflows ran.

## Validated application candidate

| Gate | Evidence / status |
| --- | --- |
| Source | `ad562d9d0d9c196e21863f6ee7c1f871f7ae2a9a`, MechaSim `1.0.0`; PR #96 adds a fresh macOS DMG install/launch check. No application source changed. |
| Main CI | [Run 49285191629](https://github.com/BayazidHabibSiddikee/MechaSim/actions/runs/49285191629) — Node 22, Node 24, Chromium, and pinned ngspice 45.2 passed on this exact main commit. |
| Desktop runtime | [Run 49285191716](https://github.com/BayazidHabibSiddikee/MechaSim/actions/runs/49285191716) — Rust checks, Windows/Linux lifecycle checks, macOS bundle checks, and macOS install/first-launch smoke tests passed on this exact main commit. The signed publish job was skipped because this was not an approved release-tag run. |
| Cross-platform compatibility | [Run 49285191676](https://github.com/BayazidHabibSiddikee/MechaSim/actions/runs/49285191676) — Windows, Linux, and macOS checks passed on this exact main commit. |
| Linux x64 CI archive | 282,525,199 bytes; GitHub artifact SHA-256 `bf225c13cd52d20c64b08fca39f8dac9362d3c22d7cfee0cd1d410e85796ae9c`; [temporary artifact 16750413056](https://api.github.com/repos/BayazidHabibSiddikee/MechaSim/actions/artifacts/16750413056/zip). Contains unsigned `.deb` and AppImage test packages. |
| Windows x64 CI archive | 9,337,153 bytes; GitHub artifact SHA-256 `51897e0d4758792c4da92966854783d77c8a79cad3b1d358a51eb2aa6d2a637d`; [temporary artifact 16751476863](https://api.github.com/repos/BayazidHabibSiddikee/MechaSim/actions/artifacts/16751476863/zip). Contains unsigned MSI and NSIS test packages. |
| macOS Apple Silicon archive | 19,824,990 bytes; GitHub artifact SHA-256 `2b690ac76340d820e4db073431e58e0c27ba2527231594f5cec1ea1b9151571d`; [temporary artifact 16750737645](https://api.github.com/repos/BayazidHabibSiddikee/MechaSim/actions/artifacts/16750737645/zip). Contains an unsigned Apple Silicon app/DMG bundle. |
| macOS Intel archive | 19,852,047 bytes; GitHub artifact SHA-256 `26488fcdf8fd839996610ea729f829dfad048e6ab116eda71642ac7706a96cbb`; [temporary artifact 16752245824](https://api.github.com/repos/BayazidHabibSiddikee/MechaSim/actions/artifacts/16752245824/zip). Contains an unsigned Intel app/DMG bundle. |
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
