# MechaSim desktop release qualification

Use this record for the exact candidate installers that would be published.
CI bundle creation and runner smoke tests are supporting evidence. A public
release needs clean-machine installation and signature verification recorded
against the final artifact hashes.

## Candidate record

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
