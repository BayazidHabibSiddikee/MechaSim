# MechaSim desktop release qualification

Use this record for the exact candidate installers that would be published.
CI bundle creation and runner smoke tests are supporting evidence. A public
release needs clean-machine installation and signature verification recorded
against the final artifact hashes.

## Candidate record

### Current release-candidate head — unsigned

| Field | Value |
| --- | --- |
| Git commit and version | 1ee62e43c11b16d9d4bc1d5fb0f3038ee278c694, application 1.0.0; PR #45 targets main and remains open, draft, and unmerged. |
| Main CI | [Run 49138274280](https://github.com/BayazidHabibSiddikee/MechaSim/actions/runs/49138274280) — Node 22, Node 24, Chromium workbench tests, and independent ngspice reference validation all passed. |
| Desktop validation | [Run 49138274308](https://github.com/BayazidHabibSiddikee/MechaSim/actions/runs/49138274308) — all six jobs passed: Rust checks and bundle builds on Ubuntu, Windows, and macOS. Linux .deb install/launch/uninstall and AppImage launch passed; Windows MSI install/launch/uninstall passed; macOS app and DMG formats were verified. |
| Linux bundle | 281,874,329-byte GitHub artifact archive; SHA-256 1751103f53885dfc0f2157be2d9dd9394933adf6013c19f4623c0d542cfc4f1b; [download artifact](https://api.github.com/repos/BayazidHabibSiddikee/MechaSim/actions/artifacts/16686631989/zip). |
| Windows bundle | 9,172,571-byte GitHub artifact archive; SHA-256 420e71bbc1bce85d6c9fb673928c89dc2e6d9798668e68942acc93aa7696a05e; MSI SHA-256 `b583ea83b8fadf5f4252add689e4d368663db1b572927c733346481b29c40e8b`; NSIS SHA-256 `43b47e4921d8cd8d0c104e09f402dae197459ee2a19aebb8c40b1cc88c36bd10`; [download artifact](https://api.github.com/repos/BayazidHabibSiddikee/MechaSim/actions/artifacts/16686333605/zip). |
| macOS bundle | 19,655,843-byte GitHub artifact archive; SHA-256 d192b44e2e058fc366d374db9fb1cb0a7630e1f082910d38fb4e5753199688d4; [download artifact](https://api.github.com/repos/BayazidHabibSiddikee/MechaSim/actions/artifacts/16686129708/zip). |
| Artifact expiry | March 13, 2027. Archive digests identify GitHub ZIP artifacts; each archive includes SHA256SUMS.txt for its individual installers. |
| Signing identity and verification evidence | Not configured. Windows installers and Linux packages are unsigned; do not publish these as final public installers. |
| Clean-machine install, manual upgrade, data preservation, and uninstall | Not run on clean-machine snapshots. CI runner install/launch/uninstall checks passed, but do not verify upgrade over an earlier release or project/settings preservation. |

The candidate remains open and unmerged. PR #45 and PR #58 are drafts; this
artifact set is release evidence, not a public release.

### Previous runtime-validated candidate — superseded

| Field | Value |
| --- | --- |
| Git commit and version | `07dcb362608a834599676efa5f8486500eb55697`, application `1.0.0` |
| Desktop validation | [Run 49085636803](https://github.com/BayazidHabibSiddikee/MechaSim/actions/runs/49085636803) — all six Rust and package jobs passed on Ubuntu, Windows, and macOS. Linux `.deb` install/launch/uninstall and AppImage launch passed; Windows MSI and NSIS install/launch/uninstall passed; macOS app/DMG verification passed. |
| Main CI | [Run 49085636794](https://github.com/BayazidHabibSiddikee/MechaSim/actions/runs/49085636794) — Node 22/24 type checks, Vitest, production builds, dependency audit, 27 Chromium workbench tests, and pinned ngspice validation passed. |
| Windows bundle | 9,293,330 bytes; GitHub artifact archive SHA-256 `30de8af8c880718e76ef79a8ad0c2fcfcb72992ebd9e881edbd5dd5c8a4837d7`; [download artifact](https://api.github.com/repos/BayazidHabibSiddikee/MechaSim/actions/artifacts/16664407499/zip). |
| Linux bundle | 282,321,676 bytes; GitHub artifact archive SHA-256 `049aa4e0309df365a75548faa8e1332643a36b2acd9adf5f70612daf7f06f6d2`; [download artifact](https://api.github.com/repos/BayazidHabibSiddikee/MechaSim/actions/artifacts/16665055058/zip). |
| macOS bundle | 19,773,955 bytes; GitHub artifact archive SHA-256 `15a4aa4c1e187356f3415110b7e3f7d993b47199fa3d76fecc546ecaf378dc8d`; [download artifact](https://api.github.com/repos/BayazidHabibSiddikee/MechaSim/actions/artifacts/16664167114/zip). |
| Installer-file SHA-256 | Windows MSI `a5971c628e06b3e6b802ae864e07f0394c708d237bc09b4fbcfb603681f51bad`; NSIS `ff2df5fd766f0b3bba5b4f4ec71ecfa8c3c71f7491e7de5481eedbf8d365b6bf`. Linux DEB `9c94024354009956af4672cefd8713fa7524077e225162ed6c4cc686ef66df7b`; AppImage `9fc3e2625718c8a8cb3e066eecb252ee047535f8fe42e9f11084ed367653c075`. macOS DMG `6b4743e27d834602d6895eecc84d7e761f1e5fc3fee42da0012419419c808ef6`. Each runner's checksum manifest verification passed. |
| Signing identity and verification evidence | Not configured; no organization signing secrets are present. This candidate is unsigned and must not be distributed as a final public release. |
| Clean-machine OS, architecture, snapshot ID; tester and date | Not run. CI runner smoke checks do not qualify clean-machine installation, manual upgrade, or project/settings preservation. |

The workflow artifacts for this previous runtime candidate are temporary CI evidence, not public release files. They
expire March 13, 2027. The desktop workflow's 90-minute job limit and verbose
build output prevent indefinite no-output builds; this run completed within
the limit.

| Field | Value |
| --- | --- |
| Git commit and version | `4b0d24b88eecc06ca545c4d7c2bf4c20310b35c6`, application `1.0.0` |
| Windows MSI/NSIS SHA-256 | MSI `1ed307cb0fa9d50ad0dfd03151b563561dbeb12b4c5608a476bafefa79c984c5`; NSIS `21ee7dc86ebc5677f0f9a43515802efe0f0840436239493ed90354694bf8a6fd` |
| Linux DEB/AppImage SHA-256 | DEB `ccf66108c9080a4c92183ad0433112edde271df049fb5f30d7d75b3710bd980a`; AppImage `c59ceef21eaf02b2b4aa3fe69a754f53166c6adb25e4c91222d4661a57dce5ea` |
| macOS DMG SHA-256, if shipped | DMG `da071e86ebdadb150d14910e2f497b764383d11617ba3df556e42fffebc4f755` |
| CI workflow run and conclusion | [Desktop Runtime Validation 49027984368](https://github.com/BayazidHabibSiddikee/MechaSim/actions/runs/49027984368) and [main CI 49027984392](https://github.com/BayazidHabibSiddikee/MechaSim/actions/runs/49027984392) — all required jobs passed; manifests were printed and verified on each runner |
| Signing identity and verification evidence | Not configured; no signing secrets are present. Release signing remains an external gate. |
| Test machine OS, architecture and clean snapshot ID | |
| Tester and date | |

## CI artifact evidence

The integrated candidate's workflow and artifact digests are recorded above.
The older candidate records below are retained as historical evidence; their
hashes do not describe the current `9c8ca3d` artifacts.

## Combined release-candidate verification

The combined candidate at commit `7357738164907ded06a389f0bf134c996065661f`
passed both required workflows. [CI — Lint, Test & Build
49035583271](https://github.com/BayazidHabibSiddikee/MechaSim/actions/runs/49035583271)
passed Node 22/24 type checking, Vitest, production builds, dependency audit,
Chromium workbench tests, and pinned ngspice validation. [Desktop Runtime
Validation 49035583285](https://github.com/BayazidHabibSiddikee/MechaSim/actions/runs/49035583285)
passed Tauri checks on Ubuntu, Windows, and macOS; Linux package install,
launch, AppImage launch, and uninstall; Windows MSI install, launch, and
uninstall; and macOS application/DMG verification. The workflow's uploaded
artifact manifests are the authoritative hashes for this candidate. Signing
and clean-machine fields below remain intentionally unfilled.

The checksum-corrected packaging workflow passed all six Rust and bundle jobs
at commit `9241a8e` in run [49020315641](https://github.com/BayazidHabibSiddikee/MechaSim/actions/runs/49020315641).
The workflow creates and checks artifact-relative manifests on Linux, Windows,
and macOS before upload. A downloaded Windows bundle from run
[49020103599](https://github.com/BayazidHabibSiddikee/MechaSim/actions/runs/49020103599)
was independently checked after extraction: both the MSI and NSIS entries in
`SHA256SUMS.txt` returned `OK`. This is CI artifact evidence only; it does not
fill the signed-artifact or clean-machine fields above.

## Clean-machine procedure

Run each platform test from a fresh OS snapshot with no previous MechaSim
installation. Keep the terminal output, screenshots, and any installer logs
with the record above.

1. Verify the downloaded artifact hash against the release manifest and verify
   the installer signature with the platform's trusted verification tool.
2. Install without a development runtime or repository checkout. Launch from
   the application menu or Start menu and confirm the bundled workbench opens
   without opening a hosted website or a browser tab.
3. Import a `.ct` circuit and save a project and a changed setting. Quit and
   relaunch; verify both are available and the workbench runs offline for
   local-only workflows.
4. Install the newer candidate manually over a previously installed MechaSim
   version with the same application identifier. Verify the project, setting,
   application version, and first launch after upgrade. Record the two exact
   installer hashes. This is a manual upgrade check; v1 has no auto-updater.
5. Uninstall through the normal OS mechanism. Verify the executable and menu
   entry are gone. Record whether user projects and settings remain, then
   compare with the published data-retention policy.

For Linux, test the `.deb` lifecycle and launch the AppImage independently on
a clean snapshot. For Windows, test the MSI and NSIS formats independently.
For macOS, if included in the release, verify Gatekeeper/notarization and the
DMG application lifecycle on a clean machine.

Mark a platform qualified only when install, first launch, offline local use,
manual upgrade, data preservation, uninstall, and signature checks pass on
the final signed artifacts. Record failures with reproduction steps and rerun
the affected platform after a changed installer is built.
