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

On `release/v1-candidate`, the desktop workflow imports the certificate into the
Windows runner's current-user store, configures Tauri's signing thumbprint and
SHA-256 timestamping, then verifies both MSI and NSIS installers with
Authenticode. It fails if the expected certificate is unavailable or either
installer is unsigned or signed by another identity. Ordinary main and PR builds
remain unsigned and do not receive signing secrets.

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
GPG signature. For the release candidate configure these repository secrets:

- `APPIMAGE_GPG_PRIVATE_KEY` — armored private key for the release signer
- `APPIMAGE_GPG_KEY_ID` — exact signing key ID or fingerprint
- `APPIMAGE_GPG_PASSPHRASE` — private-key passphrase

The workflow imports this key only on the trusted `release/v1-candidate`
branch, sets `APPIMAGETOOL_FORCE_SIGN=1`, embeds the AppImage signature, and
creates a detached GPG signature for `SHA256SUMS.txt` (covering both `.deb` and
AppImage). It fails if signing inputs or signature outputs are missing. Publish
the corresponding public-key fingerprint over an authenticated channel, verify
the detached manifest signature against that trusted key, and run the AppImage
validator before release. AppImage does not check its embedded signature
automatically. Ordinary main and PR builds remain unsigned.

## Release procedure

1. Confirm the candidate commit, application version, and clean CI status.
2. Confirm the required Windows and Linux signing secrets exist without
   printing their values. The `release/v1-candidate` workflow enforces them.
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
