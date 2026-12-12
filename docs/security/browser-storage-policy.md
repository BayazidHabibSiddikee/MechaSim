# Browser storage policy

MechaSim uses browser persistence only for recoverable product state: the active project (IndexedDB, with a local-storage fallback), workspace preferences, recent snapshots, named export presets, and onboarding state.

Share links and downloaded exports are explicitly user-requested artifacts, not credential stores. Credentials, passwords, API keys, access or refresh tokens, private keys, and provider credentials are not supported as persisted state. The storage boundary removes fields with those names before serialization. Simulation sequencing fields such as `reset_token` and `pulse_token` are ordinary numeric state and are retained.

Browser storage is not encrypted and must not be treated as a secure secret vault. Diagnostic messages and exports should contain engineering data only; callers must redact provider credentials before adding new fields or export formats.
