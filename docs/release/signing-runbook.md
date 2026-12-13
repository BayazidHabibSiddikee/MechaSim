# MechaSim signing runbook

This document turns the remaining release gate into a repeatable, auditable
operation. Never commit certificates, private keys, passwords, or notarization
tokens. Store them only as GitHub Actions secrets or in the platform's signing
service.

## Required release inputs

### Windows

Use an organization-issued `.pfx` certificate and configure these repository
secrets:

- `WINDOWS_CERTIFICATE` — base64-encoded `.pfx`
- `WINDOWS_CERTIFICATE_PASSWORD` — export password

The certificate must be imported into the Windows runner's current-user store
before `tauri build`. Verify both the MSI and NSIS outputs with `signtool
verify /pa /v` and record the signer subject, thumbprint, timestamp, and exact
SHA-256 hashes.

### macOS

For direct-download DMGs, use a paid Apple Developer account with a
`Developer ID Application` certificate. The CI keychain import requires:

- `APPLE_CERTIFICATE` — base64-encoded `.p12`
- `APPLE_CERTIFICATE_PASSWORD`
- `KEYCHAIN_PASSWORD`
- `APPLE_ID`, `APPLE_PASSWORD`, and `APPLE_TEAM_ID` for notarization

Verify with `codesign --verify --deep --strict --verbose=2` and
`spctl --assess --type execute --verbose`, then record the notarization result
and staple status. Do not ship a DMG that only has an ad-hoc signature.

### Linux

Linux does not require a platform certificate, but the AppImage can carry a
GPG signature. If used, configure the signing key only in CI, set
`APPIMAGETOOL_FORCE_SIGN=1`, publish the public key fingerprint through the
authenticated release site, and validate the final AppImage with the AppImage
validator. The SHA-256 manifest remains mandatory for every format.

## Release procedure

1. Confirm the candidate commit, application version, and clean CI status.
2. Confirm all required signing secrets exist without printing their values.
3. Build on the native runner for each platform.
4. Fail the release if any expected signature, notarization result, or checksum
   is missing.
5. Run the clean-machine procedure in
   [`desktop-qualification.md`](./desktop-qualification.md) against the final
   signed artifacts.
6. Publish installers, manifests, signatures, qualification records, and
   release notes together. Keep unsigned CI artifacts labelled as test-only.

## References

- [Tauri distribution overview](https://v2.tauri.app/distribute/)
- [Tauri Windows code signing](https://v2.tauri.app/distribute/sign/windows/)
- [Tauri macOS signing and notarization](https://v2.tauri.app/distribute/sign/macos/)
- [Tauri Linux AppImage signing](https://v2.tauri.app/distribute/sign/linux/)
