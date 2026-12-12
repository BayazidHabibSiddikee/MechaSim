# MechaSim desktop release checklist

The desktop validation workflow proves that the Tauri application compiles and produces
the expected Linux and Windows installer formats. Those CI artifacts are release
candidates, not signed public installers.

## Verified in CI

- Tauri Rust checks on Ubuntu and Windows.
- Linux `.deb` and `.AppImage` output with non-empty files.
- Windows `.msi` and NSIS `.exe` output with non-empty files.
- Branded product identity: `MechaSim - Simulation to Creation`.
- Explicit restrictive CSP and a `core:default` capability policy.

## Required before public distribution

1. Sign Windows installers with the organization's Authenticode certificate and
   verify the publisher identity on a clean Windows machine.
2. Sign Linux packages according to the chosen distribution channel (for example,
   repository signing for `.deb` or a trusted release-signature workflow for
   AppImage) and verify installation on a clean Linux machine.
3. Record SHA-256 checksums for every published installer.
4. Test install, launch, upgrade, uninstall, and refresh behavior on supported
   Windows and Linux versions.
5. Automatic updates are explicitly deferred from the v1 desktop release. Do not
   add updater metadata or publish updater artifacts until a separately reviewed
   updater-signing workflow exists.

Until those steps are completed, CI artifacts must remain release candidates and
must not be advertised as trusted production installers.
