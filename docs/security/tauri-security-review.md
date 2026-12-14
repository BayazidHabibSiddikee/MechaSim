# MechaSim Tauri Security Review

Review refreshed 2026-12-14 against `main` commit `a55e3f9`. This is a static
review of the checked-in Tauri configuration and web-to-native boundary; it is
not a penetration test or a substitute for signed, clean-machine qualification.

## Threat model

The application opens user-controlled circuit, project, CAD, firmware, and
fabrication files. A malformed import or compromised frontend must not gain
unnecessary filesystem, shell, process, or network privileges. Desktop
packages must also preserve product identity and user data through manual
upgrades and uninstall.

## Current controls

- Tauri v2 has a minimal Rust entry point at `src-tauri/src/main.rs`; it
  registers no application commands or native plugins.
- `src-tauri/capabilities/default.json` is scoped to the `main` window and
  declares `core:default`. No filesystem, shell, updater, or serial plugin
  permissions are declared.
- The native permission callback allows camera capture only in the `main`
  workbench window. Other permission types retain their platform defaults.
- The application identifier is
  `io.github.bayazidhabibsiddikee.mechasim`.
- CSP is explicitly configured. It denies objects and non-self scripts,
  allows no wildcard sources or `unsafe-eval`, and limits workers, images,
  media, fonts, and connections. It currently permits inline styles, Google
  Fonts endpoints, and localhost Vite development connections.
- External URL validation in `src/utils/externalUrlPolicy.ts` accepts HTTPS
  URLs only on `github.com` and `p.redotpay.com`; tests reject executable,
  local-file, malformed, and deceptive destinations. About and support links
  are source-controlled constants and use `rel="noopener noreferrer"`.
- Browser persistence stores projects, settings, notes, snapshots, and export
  presets. `serializeBrowserStorageValue` recursively removes fields with
  credential-like names on the persistence paths that call it. This is
  accidental-field filtering, not encryption or a secret store.
- No updater endpoint, updater key, shell plugin, filesystem plugin, or native
  IPC command handler is configured.

## Findings and actions

### Medium — packaged CSP retains development and remote font sources

The production Tauri CSP still permits `http://localhost:3000`,
`ws://localhost:3000`, and Google Fonts. The app can therefore request those
origins when packaged. Google Fonts also means typography can differ or fall
back when offline.

**Action:** bundle the required font files locally and split the development
HMR policy from the packaged CSP. Keep production `connect-src` self-only unless
a named product feature requires another origin. Add a regression test for the
production policy.

### Medium — external links are not qualified in the native WebView

Support and About links are safe static destinations in the web UI, but native
Windows/Linux behavior for `target="_blank"` has not been demonstrated. The
native app has no opener plugin, so do not assume those links launch the system
browser.

**Action:** test each approved link in packaged Windows and Linux builds. If a
native opener is needed, add it with exact HTTPS host/URL capabilities and keep
scheme/host validation at the UI boundary. Do not add generic shell execution.

### Low — native camera capture needs package-level qualification

The Tauri runtime now grants camera capture only to the `main` workbench window,
because the ESP32-CAM sample and Hardware Lab use the PC webcam. The app requests
capture from an explicit Run or Start PC Camera action. Browser automation
confirms the UI flow, but the Windows WebView2 and Linux WebKitGTK permission
paths have not yet been exercised in signed, installed packages.

**Action:** verify the camera prompt/permission state, live OLED preview, and
camera shutdown in packaged Windows and Linux builds. Keep microphone and all
other webview permissions on the platform default.

### Low — browser storage is recoverable state, not protected storage

Projects and notes may include user-entered text. The serializer filters
credential-like object keys on selected persistence paths, but it cannot detect
secrets embedded in free text and does not encrypt stored data.

**Action:** continue to avoid credential-entry features in the webview, document
the storage boundary, and test that any future credential field uses a native
secure store rather than project or browser storage.

### Release blocker — Windows/Linux installers are unsigned

The repository has no configured signing secrets. CI bundle and install smoke
tests establish that unsigned packages can be produced and launched; they do
not establish a trusted publisher identity or a public-release signature.

**Action:** obtain organization signing material, configure it only as CI
secrets, sign Windows MSI/NSIS installers, publish a verifiable Linux signature
or repository signature, and verify signatures against the exact release
artifact hashes. Never print or commit certificate material.

### Release blocker — clean-machine lifecycle is unqualified

Current workflow tests install/launch/uninstall on ephemeral GitHub runners.
They do not verify clean-machine first launch, manual upgrade over an earlier
version, project/settings preservation, or final uninstall behavior on real
Windows/Linux user environments.

**Action:** run the procedure in `docs/release/desktop-qualification.md` on
clean Windows and Linux machines after signing. Record OS image, artifact hashes,
tester, results, and cleanup behavior.

## Regression checks

- Keep URL policy tests for HTTPS allowlist entries and rejected schemes/hosts.
- Keep storage serialization tests, while documenting that free-text values
  are not a secret detector.
- Verify CSP has no wildcard or `unsafe-eval`, and production sources omit
  development endpoints after CSP cleanup.
- Keep desktop CI checks for identity, Rust compilation, installer format,
  checksums, install, first launch, and uninstall.
- Add packaged smoke tests for approved external-link handling and disabled
  unapproved schemes before enabling any native opener.

## Release assessment

The native boundary is intentionally small and currently exposes no filesystem,
shell, updater, or custom IPC commands. That reduces attack surface, but it also
means native file dialogs, secure credential storage, and external-browser
launching are not implemented through plugins. Windows/Linux CI artifacts are
release candidates until signing and clean-machine lifecycle qualification
pass.
