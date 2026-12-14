# MechaSim desktop release checklist

The desktop validation workflow proves that the Tauri application compiles and produces
the expected Linux, Windows, and macOS installer formats. Those CI artifacts are release
candidates, not signed public installers.

## Verified in CI

- Tauri Rust checks on Ubuntu, Windows, and macOS.
- Linux `.deb` and `.AppImage` output with non-empty files.
- Windows `.msi` and NSIS `.exe` output with non-empty files.
- macOS `.app` and `.dmg` output with non-empty files.
- Linux `.deb` install and headless first-launch smoke test on the CI runner.
- Linux AppImage extract-and-run first-launch smoke test on the CI runner.
- Windows `.msi` install, first-launch, and uninstall smoke test on the CI runner.
- Windows NSIS install, first-launch, and uninstall smoke test on the CI runner.
- Branded product identity: `MechaSim - Simulation to Creation`.
- Explicit restrictive CSP and a `core:default` capability policy.

## Required before public distribution

1. Add the Windows signing secrets and build from `release/v1-candidate`; that
   workflow signs and verifies both MSI and NSIS installers. Verify the publisher
   identity again on a clean Windows machine.
2. Add the Linux AppImage GPG secrets and build from `release/v1-candidate`; that
   workflow signs the AppImage and detached-signs the SHA-256 manifest covering
   both Linux packages. Verify the manifest against the published trusted key,
   run the AppImage validator, and test installation on a clean Linux machine.
3. Sign and notarize the macOS application and disk image with the organization's
   Apple Developer identity, then verify Gatekeeper acceptance on a clean Mac.
4. Record SHA-256 checksums for every published installer.
5. On clean Windows, Linux, and macOS machines, test installation and first launch.
6. There is no earlier MechaSim desktop release, so an upgrade-over-previous-
   release test is not applicable to v1. On a later update, install the new signed
   version over the immediately previous MechaSim release and verify that projects,
   settings, and expected configuration data are preserved. Do not describe this
   manual install as an in-app updater test.
7. Uninstall on each platform and verify expected application cleanup without
   deleting user data that the product promises to preserve.
8. Automatic updates are explicitly deferred from the v1 desktop release. Do not
   add updater metadata or publish updater artifacts until a separately reviewed
   updater-signing workflow exists.

Until the signing secrets are configured and clean-machine qualification is
complete, main-branch CI artifacts remain unsigned release candidates and must
not be advertised as trusted production installers. macOS signing and
notarization remain a separate gate.
