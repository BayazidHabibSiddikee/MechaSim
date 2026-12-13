# MechaSim desktop release qualification

Use this record for the exact candidate installers that would be published.
CI bundle creation and runner smoke tests are supporting evidence. A public
release needs clean-machine installation and signature verification recorded
against the final artifact hashes.

## Candidate record

### Current integrated unsigned candidate

| Field | Value |
| --- | --- |
| Git commit and version | `9c8ca3dae0420b255f1617036d56676cbc3f2b37`, application `1.0.0`; PR #69 stacked on PR #58 and PR #45 |
| Main CI | [Run 49133266827](https://github.com/BayazidHabibSiddikee/MechaSim/actions/runs/49133266827) — all four jobs passed: Node 22, Node 24, Chromium workbench tests, and ngspice reference validation. |
| Desktop validation | [Run 49133266879](https://github.com/BayazidHabibSiddikee/MechaSim/actions/runs/49133266879) — all six jobs passed across Ubuntu, Windows, and macOS. Linux `.deb` install/launch/uninstall and AppImage launch passed; Windows MSI and NSIS install/launch/uninstall passed; macOS app and DMG validation passed. |
| Linux bundle | 282,337,782-byte GitHub artifact archive; SHA-256 `f28b88674d5f312a3707e4200518355204437cdf637970ef16bf444a6b810422`; [download artifact](https://api.github.com/repos/BayazidHabibSiddikee/MechaSim/actions/artifacts/16684496867/zip). |
| Windows bundle | 9,296,413-byte GitHub artifact archive; SHA-256 `24a19882aa790e9f252d2b321280b976783e4bee77c354354529b35c3a5ff7ce`; [download artifact](https://api.github.com/repos/BayazidHabibSiddikee/MechaSim/actions/artifacts/16684542355/zip). |
| macOS bundle | 19,778,895-byte GitHub artifact archive; SHA-256 `2559fe0c96025f5e484694f2d0f43ac94ad94be8656a1886e6bb0e778dba6678`; [download artifact](https://api.github.com/repos/BayazidHabibSiddikee/MechaSim/actions/artifacts/16684527349/zip). |
| Artifact expiry | March 13, 2027. Archive digests above identify GitHub ZIP artifacts; the included `SHA256SUMS.txt` files identify individual installers. |
| Signing identity and verification evidence | Not configured. The Windows installers are unsigned; Linux package/app signatures are not configured. Do not publish these as final installers. |
| Clean-machine install, manual upgrade, data preservation, and uninstall | Not run on clean-machine snapshots. CI runner install/launch/uninstall checks passed, but do not verify upgrade over an earlier release or project/settings preservation. |

The candidate remains open and unmerged. PR #45, PR #58, and PR #69 are
drafts; this artifact set is release evidence, not a public release.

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
