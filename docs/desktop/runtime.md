# Desktop runtime foundation

The desktop target is a Tauri 2 application. The Rust crate in `src-tauri/`
loads the existing Vite build through `tauri.conf.json` and is the entry point
for Linux (`.deb`/AppImage), Windows (`.msi`/NSIS), and macOS (`.app`/`.dmg`)
packaging.

Local packaging requires a Rust toolchain and the platform's WebView/build
dependencies. CI should run `cargo check --manifest-path src-tauri/Cargo.toml`
and `tauri build` on each release platform before publishing artifacts.

The application identifier is `io.github.bayazidhabibsiddikee.mechasim` and is
kept stable for future upgrades.
