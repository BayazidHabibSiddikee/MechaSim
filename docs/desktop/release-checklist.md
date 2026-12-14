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

1. Sign Windows installers with the organization's Authenticode certificate and
   verify the publisher identity on a clean Windows machine.
2. Sign Linux packages according to the chosen distribution channel (for example,
   repository signing for `.deb` or a trusted release-signature workflow for
   AppImage) and verify installation on a clean Linux machine.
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

Until those steps are completed, CI artifacts must remain release candidates and
must not be advertised as trusted production installers.
