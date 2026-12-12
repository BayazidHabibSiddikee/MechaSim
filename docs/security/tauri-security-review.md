# Tauri desktop security review

Review scope: static read-only inspection of the current `src-tauri/` tree and web-to-native integration. No security behavior was changed.

## Architecture and threat model

The repository currently contains a Tauri v2 configuration but no Rust application entrypoint, capability files, commands, updater configuration, or native IPC implementation. The deployed surface is therefore primarily the Vite web application running in a Tauri webview. The relevant threats are:

- A malicious circuit/project file or imported ECAD/netlist payload reaching parser, export, or persistence code.
- A compromised or injected web asset gaining native privileges through future Tauri commands.
- External links, downloaded artifacts, or Web Serial devices being used for data exfiltration or unsafe device actions.
- Packaging/update metadata being trusted without provenance or signature checks.
- Secrets or sensitive project data being retained in browser storage or logs.

## Findings

### High — CSP is disabled

`src-tauri/tauri.conf.json` sets `app.security.csp` to `null`. This removes a defense-in-depth boundary against injected script, unsafe remote content, and accidental third-party resource loading. The current app also uses Google Fonts from the network.

Recommendation: define an explicit CSP after inventorying required local assets and font endpoints. Keep `default-src 'self'`; restrict scripts, connections, images, styles, fonts, and workers individually. Add a regression test that rejects `null` CSP and verifies the generated policy contains no `*` or `unsafe-eval`.

### Medium — No capability/permission policy is present

No `src-tauri/capabilities/*.json` files or Rust commands were found. This is safe only because no native API is currently exposed; it is not a release-ready permission model. Future filesystem, shell, dialog, serial, or updater plugins must be allowlisted per window and command.

Recommendation: add the minimum capability file when native functionality is introduced, with explicit plugin permissions and a deny-by-default review test.

### Medium — Desktop identifier is stale

The product is branded MechaSim, but the identifier remains `io.github.bayazidhabibsiddikee.fluidsim`. This can cause package identity collisions and ambiguous OS permission/update state.

Recommendation: change it in a separately reviewed packaging PR and verify migration/update behavior for existing installations.

### Medium — Native application boundary is incomplete

There is no checked-in `src-tauri/src/main.rs`, `Cargo.toml`, command handler, or IPC validation layer. Linux packaging metadata exists, but the repository cannot demonstrate process isolation, command authorization, or native error handling from static inspection.

Recommendation: treat desktop security as incomplete until the native entrypoint and capability policy are present and tested in CI.

### Low — External URL and secret-storage policy is undocumented

The web app uses browser storage for settings, snapshots, exports, and project fallback data. No native secret store or explicit external-URL allowlist was found. This is not evidence of secret leakage, but the policy is implicit.

Recommendation: document that browser storage is non-secret; restrict external navigation to an allowlist; add tests for URL scheme filtering and redaction of tokens/credentials from logs and exports.

### Low — Updater signature validation is not configured

No updater endpoint, public key, or signature policy appears in the Tauri configuration. This means update authenticity cannot be assessed from this repository.

Recommendation: do not enable updates until signed artifacts, pinned public keys, rollback behavior, and a tamper-failure test are defined.

## Regression-test plan

1. Parse Tauri config and fail if CSP is null, wildcarded, or permits `unsafe-eval`.
2. Enumerate capability files and assert every native plugin permission is explicit and window-scoped.
3. Exercise IPC commands with malformed, oversized, and unauthorized payloads; assert structured errors and no side effects.
4. Test external URL handling for `https` allowlist entries and rejection of `file:`, `javascript:`, custom schemes, and untrusted hosts.
5. Scan packaged files and logs for API keys, OAuth tokens, project secrets, and absolute developer paths.
6. Verify updater signatures, wrong-key failures, downgrade rejection, and interrupted-update recovery.
7. Build AppImage/deb in CI and inspect file permissions, bundled resources, and executable locations.

## Release assessment

The web application validation is strong, but the desktop security gate is **not complete**. The highest-priority remediation is an explicit CSP, followed by a real Tauri native boundary and least-privilege capability policy. No deployment or custom-domain changes were made.
