# Phase 5A — Native Linux Packaging

**Branch:** `feat/phase-5-tauri-linux-packaging`  
**Initial base:** `feat/merge-fluidsim-linux-new`  
**Phase:** 5 — Native Linux Distribution & CAD-Integrated 3D Digital Twin  
**Status:** Unstarted; this branch currently contains the task specification only.

## Goal

Ship MechaSim as a native Linux desktop application using Tauri, with reproducible AppImage and Debian package artifacts, while preserving the existing browser development and web build workflows.

## Scope

- Audit the current Vite/React entrypoint and select the smallest Tauri integration that does not duplicate application logic.
- Add the Tauri desktop shell and Linux build configuration.
- Produce AppImage and `.deb` artifacts for the supported Linux architecture(s); document any architecture or distribution limitations.
- Configure application name, version, icon, desktop entry, window behavior, and application data locations.
- Apply a restrictive production capability/permission policy. Do not expose arbitrary shell execution or filesystem access to the webview.
- Keep web preview/dev-server behavior and `npm run build` working.
- Add a reproducible CI workflow or documented release build command that emits identifiable artifacts.
- Document install, upgrade, uninstall, and troubleshooting steps.

## Engineering constraints

- Do not hardcode developer home paths or machine-specific build dependencies.
- Do not bundle secrets, local environment files, signing credentials, or private tokens.
- Prefer the lightest supported packaging path. Do not add Docker as a mandatory prerequisite.
- Avoid changing simulation solvers or PLC behavior in this branch.
- Any external native dependency must be documented with a clear failure message when missing.

## Acceptance criteria

1. A clean checkout can install dependencies and build the web app as before.
2. The native app launches on a documented supported Linux environment.
3. AppImage and `.deb` artifacts are produced and have versioned names.
4. The packaged app can open, edit, save, and reopen a sample circuit.
5. App data is stored in an appropriate user data directory and survives an app update.
6. The app does not gain unnecessary shell, network, or filesystem privileges.
7. Build instructions and artifact verification steps are documented.
8. Node 22 and Node 24 typecheck, tests, and production build pass; native packaging succeeds in its intended Linux build environment.

## Deliverables

- Tauri configuration and native entrypoint.
- AppImage and `.deb` build outputs (CI artifacts or release assets, not committed binaries).
- Linux packaging documentation and regression coverage.

## Non-goals

- Windows/macOS packaging.
- A mandatory container runtime.
- New simulation features.
- Automatic update infrastructure unless the project explicitly adopts and secures it later.

## Contributor handoff

Work only on this branch. Keep the PR focused on Linux packaging. Before opening a PR, list the exact tested distribution, architecture, build command, and artifact paths. Target `feat/merge-fluidsim-linux-new`; do not merge into `main`.
