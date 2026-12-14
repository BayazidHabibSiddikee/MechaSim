# MechaSim v1 desktop signing and publishing

This runbook covers signed direct downloads for Windows, macOS, and Linux.
Never commit certificates, private keys, passwords, or notarization tokens. Store
signing credentials only as GitHub Actions secrets or in the platform signing
service. MechaSim v1 does not include automatic in-app updates.

## Signing identities

### Windows

Configure repository secrets:

- `WINDOWS_CERTIFICATE` — base64-encoded organization-issued `.pfx`
- `WINDOWS_CERTIFICATE_PASSWORD` — PFX export password

The tagged release workflow imports the certificate, signs both MSI and NSIS
installers through Tauri with SHA-256 timestamping, and verifies that both
Authenticode signatures are valid and belong to the imported certificate.

### macOS

Direct downloads require an Apple Developer `Developer ID Application`
certificate and notarization credentials. Configure:

- `APPLE_CERTIFICATE` — base64-encoded `.p12`
- `APPLE_CERTIFICATE_PASSWORD`
- `KEYCHAIN_PASSWORD` — temporary CI keychain password
- `APPLE_ID`, `APPLE_PASSWORD`, and `APPLE_TEAM_ID`

The workflow builds separate Apple Silicon (`aarch64-apple-darwin`) and Intel
(`x86_64-apple-darwin`) DMGs on native macOS runners. It verifies the binary
architecture, Developer ID team, strict code signature, Gatekeeper assessment,
and stapled notarization tickets for both the app and DMG. Do not distribute a
macOS build if any of those checks fail.

### Linux

Configure repository secrets:

- `APPIMAGE_GPG_PRIVATE_KEY` — armored release-signing private key
- `APPIMAGE_GPG_KEY_ID` — exact signing key ID or fingerprint
- `APPIMAGE_GPG_PASSPHRASE` — private-key passphrase

Configure repository variable:

- `APPIMAGE_GPG_KEY_FINGERPRINT` — independently verified full public-key fingerprint

Tagged builds require the AppImage's embedded GPG signature and a detached
signature for the platform SHA-256 manifest. The publish job verifies the
configured full fingerprint and each Linux manifest signature before it copies
any installers into the public release. It also publishes the public key and
fingerprint and signs the final cross-platform checksum manifest.

## Release gate

The public publish job also requires repository secret
`MECHASIM_PUBLIC_RELEASE_APPROVED` to equal `clean-machine-qualified`. Set it
only after the exact signed artifacts pass the clean-machine lifecycle record
in [`desktop-qualification.md`](./desktop-qualification.md). It is a release
operator gate, not a substitute for the recorded evidence.

The tag must match the application version and point exactly to the tested
`main` commit. For v1.0.0, the release tag is `v1.0.0`; matching notes must exist
at `docs/release/notes/v1.0.0.md`. A release run builds and validates all six
installers: Windows MSI and NSIS, Linux `.deb` and AppImage, and Intel and Apple
Silicon macOS DMGs. It then publishes installers, a signed checksum manifest,
the Linux public key/fingerprint, and release notes as GitHub release assets.

## Operator procedure

1. Confirm the candidate source, version, release notes, and required CI are
   complete on `main`.
2. Confirm signing secrets and the public GPG fingerprint variable are present;
   do not print or expose secret values.
3. Complete clean-machine install, first-launch, local project/settings
   persistence, and uninstall checks for the final signed Windows/Linux/macOS
   artifacts. Record exact hashes, OS builds, architecture, snapshot, tester,
   and date in the qualification record.
4. Only after that evidence exists, set
   `MECHASIM_PUBLIC_RELEASE_APPROVED=clean-machine-qualified` and create the
   version tag on that exact `main` commit.
5. Verify the published signatures and checksums from a separate machine before
   sharing the download page.

A CI artifact is temporary build evidence. Do not present unsigned PR/main
artifacts as a public release or as equivalent to signed, clean-machine tested
downloads.

## References

- [Tauri distribution overview](https://v2.tauri.app/distribute/)
- [Tauri Windows code signing](https://v2.tauri.app/distribute/sign/windows/)
- [Tauri macOS signing and notarization](https://v2.tauri.app/distribute/sign/macos/)
- [Tauri Linux AppImage signing](https://v2.tauri.app/distribute/sign/linux/)
