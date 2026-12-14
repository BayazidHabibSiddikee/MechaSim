# MechaSim desktop release qualification

Updated 2026-12-14. This record separates GitHub runner checks from public
release qualification. The current `main` candidate is commit
`a9f0c43d776faa7b6d52c68e7957995f1610a0e8` (PR #89), version `1.0.0`.

## Current main candidate

| Gate | Evidence / status |
| --- | --- |
| Source | `a9f0c43d776faa7b6d52c68e7957995f1610a0e8`, MechaSim `1.0.0`. |
| Main CI | [Run 49231175579](https://github.com/BayazidHabibSiddikee/MechaSim/actions/runs/49231175579) — Node 22, Node 24, Chromium, and pinned ngspice 45.2 checks passed on this exact commit. |
| Desktop runtime | [Run 49231175500](https://github.com/BayazidHabibSiddikee/MechaSim/actions/runs/49231175500) — Tauri checks and Linux/Windows/macOS package/lifecycle checks passed on this exact commit. |
| Cross-platform compatibility | [Run 49231175498](https://github.com/BayazidHabibSiddikee/MechaSim/actions/runs/49231175498) — passed on this exact commit. |
| Linux x64 CI archive | 282,516,803 bytes; archive SHA-256 `de8143d9cbb7c94757da4cb3f501c7925eb79d9cce5281bebdec23b1cb91385f`; [temporary artifact 16725641686](https://api.github.com/repos/BayazidHabibSiddikee/MechaSim/actions/artifacts/16725641686/zip). Contains unsigned `.deb` and AppImage test packages. |
| Windows x64 CI archive | 9,337,932 bytes; archive SHA-256 `7202853ac44aadb9c10dd71232a378a107f16636cc18493ffd7bc5534feae055`; [temporary artifact 16726065251](https://api.github.com/repos/BayazidHabibSiddikee/MechaSim/actions/artifacts/16726065251/zip). Contains unsigned MSI and NSIS test packages. |
| macOS CI archive | 19,824,818 bytes; archive SHA-256 `98391bd446ceeaa418755890954709060601e9eec3544a34d45e11f9d0d50365`; [temporary artifact 16725483711](https://api.github.com/repos/BayazidHabibSiddikee/MechaSim/actions/artifacts/16725483711/zip). Current workflow built the default macOS architecture; it does not yet provide separate Intel and Apple Silicon public DMGs. |
| Artifact expiry | 2027-03-14. These are temporary CI artifacts, not official downloads. |
| Signing | **Not qualified.** No organization signing identities were configured when these artifacts were created. Windows and macOS are unsigned; Linux is not authenticated for public distribution. |
| Clean-machine lifecycle | Linux `.deb` install/launch/uninstall, AppImage launch, and Windows MSI/NSIS install/launch/uninstall passed on GitHub runners. These checks do not establish clean-machine user-data persistence. macOS app/DMG bundle checks passed but no clean-machine installation qualification exists. |
| Public release | **No official MechaSim v1.0.0 release exists yet.** The current workflow changes add a gated, signed tag-release path; a GitHub release is created only after signing and qualification gates pass. |

## Release decision

The tested CI bundles are useful for internal evaluation and demos. They are
not yet suitable to present as official public downloads: they are unsigned,
macOS does not yet have a separate Intel package, and first-install
project/settings persistence has not been verified on clean machines.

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
| macOS Intel DMG | Not yet built in the current pipeline | Pending | N/A for v1; no prior desktop release | Pending |

Do not set `MECHASIM_PUBLIC_RELEASE_APPROVED=clean-machine-qualified` until all
applicable clean-machine checks and signatures are recorded for the exact final
assets.
