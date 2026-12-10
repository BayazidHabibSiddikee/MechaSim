# MechaSim Linux Desktop

MechaSim can be packaged as a native Linux desktop application with Tauri 2.

## Requirements

- Node.js 22.12 or newer
- npm
- Rust stable toolchain
- Tauri Linux system dependencies (WebKitGTK 4.1, GTK 3, AppIndicator, OpenSSL, librsvg, patchelf)
- FUSE 2 compatibility for running AppImage packages

On Ubuntu 24.04, install the system packages with:

```bash
sudo apt update
sudo apt install -y build-essential curl file libayatana-appindicator3-dev \
  libfuse2t64 libgtk-3-dev libssl-dev libwebkit2gtk-4.1-dev \
  librsvg2-dev libxdo-dev patchelf
```

Install Rust using the official rustup instructions: https://rustup.rs/

## Development

```bash
npm ci
npm run tauri:dev
```

## Build packages

```bash
npm run package:linux
```

The Linux bundle targets are AppImage and Debian package (.deb). Build artifacts are written under:

- src-tauri/target/release/bundle/appimage/
- src-tauri/target/release/bundle/deb/

GitHub Actions also builds these packages on pull requests that change desktop packaging files. The workflow uploads both packages as a short-lived Actions artifact.

## Notes

- The web build remains the primary development and browser experience.
- The desktop shell currently embeds the same Vite-built application; it does not add privileged filesystem or shell APIs.
- AppImage execution may require FUSE compatibility on the host distribution.
- A successful CI bundle build is not a substitute for installing and manually testing the package on a clean Linux desktop.
