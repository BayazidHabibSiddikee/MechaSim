# MechaSim desktop release qualification

Use this record for the exact candidate installers that would be published.
CI bundle creation and runner smoke tests are supporting evidence. A public
release needs clean-machine installation and signature verification recorded
against the final artifact hashes.

## Candidate record

| Field | Value |
| --- | --- |
| Git commit and version | `5fa8f3a74ced1e11e66d96b2b9cdde667edcfef6`, application `1.0.0` |
| Windows MSI/NSIS SHA-256 | CI-generated `SHA256SUMS.txt` in desktop run `49024588340`; external artifact download not completed in this environment |
| Linux DEB/AppImage SHA-256 | CI-generated `SHA256SUMS.txt` in desktop run `49024588340`; external artifact download not completed in this environment |
| macOS DMG SHA-256, if shipped | CI-generated `SHA256SUMS.txt` in desktop run `49024588340`; external artifact download not completed in this environment |
| CI workflow run and conclusion | [Desktop Runtime Validation 49024588340](https://github.com/BayazidHabibSiddikee/MechaSim/actions/runs/49024588340) — success; Linux 281,868,686 bytes, Windows 9,168,860 bytes, macOS 19,654,536 bytes |
| Signing identity and verification evidence | Not configured; no signing secrets are present. Release signing remains an external gate. |
| Test machine OS, architecture and clean snapshot ID | |
| Tester and date | |

## CI artifact evidence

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
