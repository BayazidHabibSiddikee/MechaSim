# DESIGN.md — Visual Identity & UI Engineering Rules

## Aesthetic Direction
**Precision Drafting Workbench**: High-contrast dark slate studio chrome framing a crisp, light technical blueprint drafting surface so ISO 1219 / IEC schematic lines, pressurized hydraulic conduits, and energized electrical paths read instantaneously.

## Color System
| Token | Hex | Usage |
|-------|-----|-------|
| Studio Frame BG | `#14171D` | Outer application shell, deep recessed inputs |
| Chrome Surface | `#1B1F26` | Top toolbar, left library rail, right inspector, bottom status bar |
| Elevated Control | `#232933` | Toolbar buttons, hover cards, secondary buttons |
| Hairline Border | `#2B313C` | Panel dividers, subtle borders |
| Drafting Canvas | `#F8FAFC` | Main interactive SVG drafting surface |
| Canvas Grid | `#E2E8F0` | 20 px engineering snap grid |
| Hydraulic Active | `#0284C7` | Pressurized fluid lines, primary Start CTA, active selection focus |
| Telemetry Flow / OK | `#10B981` | Flow rate series, valid circuit status, running timer |
| Actuation / Electrical | `#D97706` | Actuated directional valves, energized 24V DC lines, Pause CTA |
| Fault / Danger | `#DC2626` | Short-circuit alerts, relief venting alarm, delete actions, errors |

## Typography
- **UI Font**: `Plus Jakarta Sans` (system sans fallback) — clean geometric clarity at `11px`–`14px`.
- **Technical / Data Font**: `IBM Plex Mono` (`font-mono tabular-nums`) — MANDATORY for all coordinates (`X`, `Y`), pressures (`bar`), flow rates (`L/min`), velocities (`m/s`), currents (`A`), voltages (`V`), RPM, torque (`Nm`), and simulation clock (`t = 0.0s`) so digits never jitter during live simulation.

## Layout & Viewport Discipline
- **3-Pane Workbench** (`h-screen w-screen overflow-hidden`):
  - Top engineering toolbar (`h-12`, single-line controls, `whitespace-nowrap shrink-0`).
  - Left `SymbolLibraryPanel` (`256px` fixed width) with mutually exclusive tools and 4-domain searchable symbol catalog.
  - Center `CircuitCanvas` (`flex-1 min-w-0 min-h-0`) + collapsible bottom `TelemetryGraph` oscilloscope (`196px` when open, `34px` collapsed). Canvas must never collapse below usable drafting area.
  - Right `PropertiesPanel` (`272px` fixed width) — non-destructive inspector that never tears down `<input>` focus during 50 Hz simulation updates.
  - Bottom status bar (`h-8`) with cursor coordinates, clock, and clickable circuit diagnostics popover.

## UI Guardrails
- No decorative pill-badge clutter or fake telemetry banners.
- Keep all buttons crisp with clear hit targets (`>= 28px`) and keyboard shortcut tooltips.
- Reserve amber/red semantic accents strictly for live engineering states (actuated, venting, fault, short-circuit).
