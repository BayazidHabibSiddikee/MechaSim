import React from 'react';
import {
  Activity,
  Info,
  ArrowDownUp,
  AudioWaveform,
  BookOpen,
  ChevronDown,
  ChevronRight,
  CircuitBoard,
  ClipboardList,
  Coffee,
  Download,
  FileBox,
  Flame,
  Gauge,
  HardDrive,
  HelpCircle,
  ImageDown,
  MoreHorizontal,
  Puzzle,
  Save,
  Settings,
  Sigma,
  StepForward,
  Terminal,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  FILE_SYSTEM_ADDONS,
  UI_THEMES,
  UiThemeId,
  WorkspaceSettings,
} from '../core/workspace/workspaceSettings';
import { REALISM_PRESETS, RealismPresetId } from '../engine/efficiencySystem';
import { formatShortBadge } from '../core/workspace/keyboardShortcuts';

export type MoreSubmenuId = 'instruments' | 'import_export' | 'workspace' | null;

export interface HeaderMoreMenuProps {
  menuRef: React.RefObject<HTMLDivElement | null>;
  open: boolean;
  activeSubmenu: MoreSubmenuId;
  onToggleOpen: () => void;
  onCloseMenu: () => void;
  onToggleSubmenu: (submenu: Exclude<MoreSubmenuId, null>) => void;
  simSpeed: number;
  onChangeSimSpeed: (speed: number) => void;
  onStepSim: () => void;
  settings: WorkspaceSettings;
  onSelectRealismPreset: (preset: Exclude<RealismPresetId, 'custom'>) => void;
  scopeOpen: boolean;
  onToggleScope: () => void;
  graphOpen: boolean;
  onToggleGraph: () => void;
  heatMapEnabled: boolean;
  onToggleHeatMap: () => void;
  logsOpen: boolean;
  onToggleLogs: () => void;
  onOpenPartsList: () => void;
  onOpenCadModal: () => void;
  onOpenSpiceWorkbench?: (tab: 'spice' | 'montecarlo' | 'pcb' | 'inverter') => void;
  onOpenPowerAnalysis?: () => void;
  onOpenEcadBridge?: (tab: 'export' | 'import' | 'matrix') => void;
  onExportLogs: () => void;
  onExportSvg: () => void;
  onExportPng: () => void;
  onExportPrj: () => void;
  onChangeTheme: (theme: UiThemeId) => void;
  onOpenSettings: (tab: 'ui' | 'files' | 'support') => void;
  onOpenAddons: () => void;
  enabledAddonsCount: number;
  soundEnabled: boolean;
  onToggleSound: () => void;
  onOpenLearn: () => void;
  onOpenHelp: () => void;
  onOpenAbout: () => void;
}

export const HeaderMoreMenu: React.FC<HeaderMoreMenuProps> = ({
  menuRef,
  open,
  activeSubmenu,
  onToggleOpen,
  onCloseMenu,
  onToggleSubmenu,
  simSpeed,
  onChangeSimSpeed,
  onStepSim,
  settings,
  onSelectRealismPreset,
  scopeOpen,
  onToggleScope,
  graphOpen,
  onToggleGraph,
  heatMapEnabled,
  onToggleHeatMap,
  logsOpen,
  onToggleLogs,
  onOpenPartsList,
  onOpenCadModal,
  onOpenSpiceWorkbench,
  onOpenPowerAnalysis,
  onOpenEcadBridge,
  onExportLogs,
  onExportSvg,
  onExportPng,
  onExportPrj,
  onChangeTheme,
  onOpenSettings,
  onOpenAddons,
  enabledAddonsCount,
  soundEnabled,
  onToggleSound,
  onOpenLearn,
  onOpenHelp,
  onOpenAbout,
}) => {
  return (
    <div ref={menuRef} className="relative">
      <button
        type="button"
        data-testid="header-more-menu-btn"
        aria-expanded={open}
        aria-label="More tools, import and export, settings, learn, and help"
        title="More tools, import/export, settings & help"
        onClick={onToggleOpen}
        className={`p-1.5 rounded-md border transition-colors cursor-pointer ${
          open
            ? 'bg-[var(--fs-accent-soft)] border-[var(--fs-accent-border)] text-[var(--fs-accent-text)]'
            : 'border-transparent text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)]'
        }`}
      >
        <MoreHorizontal className="w-4 h-4" />
      </button>

      {open && (
        <div
          data-testid="header-more-menu"
          className="absolute right-0 top-full mt-1.5 w-72 max-h-[82vh] overflow-y-auto bg-[var(--fs-surface)] border border-[var(--fs-border-strong)] rounded-lg shadow-2xl z-40 py-1.5 text-xs"
        >
          {/* Compact Simulation Controls */}
          <div className="px-3 py-1 text-[11px] font-medium text-[var(--fs-text-4)]">
            Simulation
          </div>
          <button
            type="button"
            onClick={onStepSim}
            className="w-full flex items-center justify-between px-3 py-1.5 text-left text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer whitespace-nowrap"
          >
            <span className="flex items-center gap-2">
              <StepForward className="w-3.5 h-3.5 text-[var(--fs-text-3)] shrink-0" />
              <span>Step Frame</span>
            </span>
            <span className="font-mono text-[10px] text-[var(--fs-text-4)]">F6</span>
          </button>
          <div className="px-3 py-1.5 flex items-center justify-between gap-2">
            <span className="text-[var(--fs-text-2)]">Speed</span>
            <select
              aria-label="Simulation speed"
              value={simSpeed}
              onChange={(e) => onChangeSimSpeed(Number(e.target.value))}
              className="bg-[var(--fs-input)] border border-[var(--fs-border-strong)] text-[var(--fs-text-1)] text-xs font-mono tabular-nums rounded px-1.5 py-0.5 focus:outline-none focus:border-[var(--fs-accent)] cursor-pointer"
            >
              <option value={0.1}>0.1x</option>
              <option value={0.5}>0.5x</option>
              <option value={1}>1x</option>
              <option value={2}>2x</option>
              <option value={4}>4x</option>
            </select>
          </div>
          <div className="px-3 py-1.5 flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-[var(--fs-text-2)]">
              <Gauge className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>Realism</span>
            </span>
            <select
              aria-label="Hardware efficiency realism preset"
              value={settings.hardwareRealism.preset}
              onChange={(e) => {
                const val = e.target.value as RealismPresetId;
                if (val === 'custom') return;
                onSelectRealismPreset(val);
              }}
              className="bg-[var(--fs-input)] border border-[var(--fs-border-strong)] text-[var(--fs-text-1)] text-[11px] rounded px-1.5 py-0.5 max-w-[130px] focus:outline-none focus:border-[var(--fs-accent)] cursor-pointer"
            >
              {REALISM_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.shortLabel}
                </option>
              ))}
              {settings.hardwareRealism.preset === 'custom' && (
                <option value="custom">Custom</option>
              )}
            </select>
          </div>

          <div className="my-1.5 border-t border-[var(--fs-border)]" />

          {/* Categorized Sub-Menu 1: Instruments & Overlays */}
          <div>
            <button
              type="button"
              data-testid="more-submenu-instruments-btn"
              aria-expanded={activeSubmenu === 'instruments'}
              onClick={() => onToggleSubmenu('instruments')}
              className="w-full flex items-center justify-between px-3 py-1.5 text-left text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer whitespace-nowrap"
            >
              <span className="flex items-center gap-2 font-medium">
                <AudioWaveform className="w-3.5 h-3.5 text-[var(--fs-accent-text)] shrink-0" />
                <span>Instruments & Overlays</span>
              </span>
              {activeSubmenu === 'instruments' ? (
                <ChevronDown className="w-3.5 h-3.5 text-[var(--fs-text-3)] shrink-0" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-[var(--fs-text-3)] shrink-0" />
              )}
            </button>
            {activeSubmenu === 'instruments' && (
              <div
                data-testid="more-submenu-instruments"
                className="bg-[var(--fs-surface-alt)] border-y border-[var(--fs-border)] py-1"
              >
                <button
                  type="button"
                  onClick={() => {
                    onToggleScope();
                    onCloseMenu();
                  }}
                  className="w-full flex items-center justify-between pl-7 pr-3 py-1.5 text-left text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer whitespace-nowrap"
                >
                  <span className="flex items-center gap-2">
                    <AudioWaveform className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span>Oscilloscope Overlay</span>
                  </span>
                  <span className="font-mono text-[10px] text-[var(--fs-text-4)]">
                    {scopeOpen ? 'ON' : 'OFF'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onToggleGraph();
                    onCloseMenu();
                  }}
                  className="w-full flex items-center justify-between pl-7 pr-3 py-1.5 text-left text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer whitespace-nowrap"
                >
                  <span className="flex items-center gap-2">
                    <Activity className="w-3.5 h-3.5 text-[var(--fs-accent-text)] shrink-0" />
                    <span>Telemetry Graph</span>
                  </span>
                  <span className="font-mono text-[10px] text-[var(--fs-text-4)]">
                    {graphOpen ? 'ON' : 'OFF'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onToggleHeatMap();
                    onCloseMenu();
                  }}
                  className="w-full flex items-center justify-between pl-7 pr-3 py-1.5 text-left text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer whitespace-nowrap"
                >
                  <span className="flex items-center gap-2">
                    <Flame className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                    <span>Heat Map Overlay</span>
                  </span>
                  <span className="font-mono text-[10px] text-[var(--fs-text-4)]">
                    {heatMapEnabled ? 'ON' : 'H'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onToggleLogs();
                    onCloseMenu();
                  }}
                  className="w-full flex items-center justify-between pl-7 pr-3 py-1.5 text-left text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer whitespace-nowrap"
                >
                  <span className="flex items-center gap-2">
                    <Terminal className="w-3.5 h-3.5 text-[var(--fs-text-3)] shrink-0" />
                    <span>Simulation Logs</span>
                  </span>
                  <span className="font-mono text-[10px] text-[var(--fs-text-4)]">
                    {logsOpen ? 'ON' : 'OFF'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onOpenPartsList();
                    onCloseMenu();
                  }}
                  className="w-full flex items-center gap-2 pl-7 pr-3 py-1.5 text-left text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer whitespace-nowrap"
                >
                  <ClipboardList className="w-3.5 h-3.5 text-[var(--fs-text-3)] shrink-0" />
                  <span>Parts List / BOM</span>
                </button>
                {onOpenSpiceWorkbench && (
                  <>
                    <button
                      type="button"
                      data-testid="more-action-spice-sweeps"
                      onClick={() => {
                        onOpenSpiceWorkbench('spice');
                        onCloseMenu();
                      }}
                      className="w-full flex items-center justify-between pl-7 pr-3 py-1.5 text-left text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer whitespace-nowrap"
                    >
                      <span className="flex items-center gap-2">
                        <Activity className="w-3.5 h-3.5 text-cyan-500 shrink-0" />
                        <span>SPICE Analog/RF Sweeps</span>
                      </span>
                      <span className="font-mono text-[10px] text-[var(--fs-text-4)]">.cir</span>
                    </button>
                    <button
                      type="button"
                      data-testid="more-action-monte-carlo"
                      onClick={() => {
                        onOpenSpiceWorkbench('montecarlo');
                        onCloseMenu();
                      }}
                      className="w-full flex items-center justify-between pl-7 pr-3 py-1.5 text-left text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer whitespace-nowrap"
                    >
                      <span className="flex items-center gap-2">
                        <Sigma className="w-3.5 h-3.5 text-purple-500 shrink-0" />
                        <span>Monte Carlo Yield Analysis</span>
                      </span>
                      <span className="font-mono text-[10px] text-[var(--fs-text-4)]">3σ</span>
                    </button>
                    <button
                      type="button"
                      data-testid="more-action-spwm-inverter"
                      onClick={() => {
                        onOpenSpiceWorkbench('inverter');
                        onCloseMenu();
                      }}
                      className="w-full flex items-center justify-between pl-7 pr-3 py-1.5 text-left text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer whitespace-nowrap"
                    >
                      <span className="flex items-center gap-2">
                        <AudioWaveform className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                        <span>2 MHz SPWM Inverter (RK4)</span>
                      </span>
                      <span className="font-mono text-[10px] text-[var(--fs-text-4)]">0.5µs</span>
                    </button>
                  </>
                )}
                {onOpenPowerAnalysis && (
                  <button
                    type="button"
                    data-testid="more-action-power-fft"
                    onClick={() => {
                      onOpenPowerAnalysis();
                      onCloseMenu();
                    }}
                    className="w-full flex items-center justify-between pl-7 pr-3 py-1.5 text-left text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer whitespace-nowrap"
                  >
                    <span className="flex items-center gap-2">
                      <AudioWaveform className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      <span>Power Electronics FFT (MTE 3201)</span>
                    </span>
                    <span className="font-mono text-[10px] text-[var(--fs-text-4)]">THD</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Categorized Sub-Menu 2: Import & Export (CAD, Logs, SVG, PNG, Project) */}
          <div>
            <button
              type="button"
              data-testid="more-submenu-import-export-btn"
              aria-expanded={activeSubmenu === 'import_export'}
              onClick={() => onToggleSubmenu('import_export')}
              className="w-full flex items-center justify-between px-3 py-1.5 text-left text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer whitespace-nowrap"
            >
              <span className="flex items-center gap-2 font-medium">
                <FileBox className="w-3.5 h-3.5 text-[var(--fs-ok-text)] shrink-0" />
                <span>Import & Export</span>
              </span>
              {activeSubmenu === 'import_export' ? (
                <ChevronDown className="w-3.5 h-3.5 text-[var(--fs-text-3)] shrink-0" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-[var(--fs-text-3)] shrink-0" />
              )}
            </button>
            {activeSubmenu === 'import_export' && (
              <div
                data-testid="more-submenu-import-export"
                className="bg-[var(--fs-surface-alt)] border-y border-[var(--fs-border)] py-1"
              >
                <button
                  type="button"
                  data-testid="more-action-import-cad"
                  onClick={() => {
                    onCloseMenu();
                    onOpenCadModal();
                  }}
                  className="w-full flex items-center justify-between pl-7 pr-3 py-1.5 text-left text-[var(--fs-ok-text)] hover:bg-[var(--fs-elevated)] cursor-pointer whitespace-nowrap"
                >
                  <span className="flex items-center gap-2">
                    <FileBox className="w-3.5 h-3.5 shrink-0" />
                    <span>Import CAD</span>
                  </span>
                  <span className="font-mono text-[10px] text-[var(--fs-text-4)]">3D</span>
                </button>
                {onOpenSpiceWorkbench && (
                  <button
                    type="button"
                    data-testid="more-action-ultiboard-pcb"
                    onClick={() => {
                      onCloseMenu();
                      onOpenSpiceWorkbench('pcb');
                    }}
                    className="w-full flex items-center justify-between pl-7 pr-3 py-1.5 text-left text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer whitespace-nowrap"
                  >
                    <span className="flex items-center gap-2">
                      <CircuitBoard className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                      <span>Ultiboard PCB &amp; Gerber</span>
                    </span>
                    <span className="font-mono text-[10px] text-[var(--fs-text-4)]">.gbr</span>
                  </button>
                )}
                {onOpenEcadBridge && (
                  <>
                    <button
                      type="button"
                      data-testid="more-action-ecad-import"
                      onClick={() => {
                        onCloseMenu();
                        onOpenEcadBridge('import');
                      }}
                      className="w-full flex items-center justify-between pl-7 pr-3 py-1.5 text-left text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer whitespace-nowrap"
                    >
                      <span className="flex items-center gap-2">
                        <ArrowDownUp className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                        <span>Import KiCad / SPICE / EDIF</span>
                      </span>
                      <span className="font-mono text-[10px] text-[var(--fs-text-4)]">ECAD</span>
                    </button>
                    <button
                      type="button"
                      data-testid="more-action-ecad-bridge"
                      onClick={() => {
                        onCloseMenu();
                        onOpenEcadBridge('export');
                      }}
                      className="w-full flex items-center justify-between pl-7 pr-3 py-1.5 text-left text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer whitespace-nowrap"
                    >
                      <span className="flex items-center gap-2">
                        <Download className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        <span>Export KiCad / SPICE / EDIF</span>
                      </span>
                      <span className="font-mono text-[10px] text-[var(--fs-text-4)]">ECAD</span>
                    </button>
                  </>
                )}
                <button
                  type="button"
                  data-testid="more-action-export-logs"
                  onClick={() => {
                    onCloseMenu();
                    onExportLogs();
                  }}
                  className="w-full flex items-center justify-between pl-7 pr-3 py-1.5 text-left text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer whitespace-nowrap"
                >
                  <span className="flex items-center gap-2">
                    <Terminal className="w-3.5 h-3.5 text-[var(--fs-text-3)] shrink-0" />
                    <span>Export Logs</span>
                  </span>
                  <span className="font-mono text-[10px] text-[var(--fs-text-4)]">.txt</span>
                </button>
                <button
                  type="button"
                  data-testid="more-action-export-svg"
                  onClick={() => {
                    onCloseMenu();
                    onExportSvg();
                  }}
                  className="w-full flex items-center justify-between pl-7 pr-3 py-1.5 text-left text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer whitespace-nowrap"
                >
                  <span className="flex items-center gap-2">
                    <Download className="w-3.5 h-3.5 text-[var(--fs-text-3)] shrink-0" />
                    <span>Export Vector SVG</span>
                  </span>
                  <span className="font-mono text-[10px] text-[var(--fs-text-4)]">.svg</span>
                </button>
                <button
                  type="button"
                  data-testid="more-action-export-png"
                  onClick={() => {
                    onCloseMenu();
                    onExportPng();
                  }}
                  className="w-full flex items-center justify-between pl-7 pr-3 py-1.5 text-left text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer whitespace-nowrap"
                >
                  <span className="flex items-center gap-2">
                    <ImageDown className="w-3.5 h-3.5 text-[var(--fs-text-3)] shrink-0" />
                    <span>Export High-Res PNG</span>
                  </span>
                  <span className="font-mono text-[10px] text-[var(--fs-text-4)]">.png</span>
                </button>
                <button
                  type="button"
                  data-testid="more-action-export-prj"
                  onClick={() => {
                    onCloseMenu();
                    onExportPrj();
                  }}
                  className="w-full flex items-center justify-between pl-7 pr-3 py-1.5 text-left text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer whitespace-nowrap"
                >
                  <span className="flex items-center gap-2">
                    <Save className="w-3.5 h-3.5 text-[var(--fs-text-3)] shrink-0" />
                    <span>Export Project</span>
                  </span>
                  <span className="font-mono text-[10px] text-[var(--fs-text-4)]">.prj</span>
                </button>
              </div>
            )}
          </div>

          {/* Categorized Sub-Menu 3: Workspace & Add-ons */}
          <div>
            <button
              type="button"
              data-testid="more-submenu-workspace-btn"
              aria-expanded={activeSubmenu === 'workspace'}
              onClick={() => onToggleSubmenu('workspace')}
              className="w-full flex items-center justify-between px-3 py-1.5 text-left text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer whitespace-nowrap"
            >
              <span className="flex items-center gap-2 font-medium">
                <Puzzle className="w-3.5 h-3.5 text-[var(--fs-text-3)] shrink-0" />
                <span>Workspace & Add-ons</span>
              </span>
              {activeSubmenu === 'workspace' ? (
                <ChevronDown className="w-3.5 h-3.5 text-[var(--fs-text-3)] shrink-0" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5 text-[var(--fs-text-3)] shrink-0" />
              )}
            </button>
            {activeSubmenu === 'workspace' && (
              <div
                data-testid="more-submenu-workspace"
                className="bg-[var(--fs-surface-alt)] border-y border-[var(--fs-border)] py-1.5"
              >
                <div className="pl-7 pr-3 py-1">
                  <div className="text-[11px] text-[var(--fs-text-3)] mb-1">Theme</div>
                  <div className="grid grid-cols-3 gap-1">
                    {UI_THEMES.map((theme) => {
                      const active = settings.uiTheme === theme.id;
                      return (
                        <button
                          key={theme.id}
                          type="button"
                          aria-pressed={active}
                          title={theme.label}
                          onClick={() => onChangeTheme(theme.id)}
                          className={`py-1 px-1 rounded text-[10px] font-medium border transition-colors cursor-pointer ${
                            active
                              ? 'bg-[var(--fs-accent)] border-[var(--fs-accent)] text-white'
                              : 'bg-[var(--fs-input)] border-[var(--fs-border)] text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)]'
                          }`}
                        >
                          {theme.shortLabel}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onCloseMenu();
                    onOpenSettings('files');
                  }}
                  className="w-full flex items-center gap-2 pl-7 pr-3 py-1.5 text-left text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer whitespace-nowrap"
                >
                  <HardDrive className="w-3.5 h-3.5 text-[var(--fs-accent-text)] shrink-0" />
                  <span>File & Auto-Save Settings</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onCloseMenu();
                    onOpenAddons();
                  }}
                  className="w-full flex items-center justify-between pl-7 pr-3 py-1.5 text-left text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer whitespace-nowrap"
                >
                  <span className="flex items-center gap-2">
                    <Puzzle className="w-3.5 h-3.5 text-[var(--fs-ok-text)] shrink-0" />
                    <span>Add-ons Manager</span>
                  </span>
                  <span className="font-mono text-[10px] text-[var(--fs-text-4)]">
                    {enabledAddonsCount}/{FILE_SYSTEM_ADDONS.length}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={onToggleSound}
                  className="w-full flex items-center justify-between pl-7 pr-3 py-1.5 text-left text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer whitespace-nowrap"
                >
                  <span className="flex items-center gap-2">
                    {soundEnabled ? (
                      <Volume2 className="w-3.5 h-3.5 text-[var(--fs-text-3)] shrink-0" />
                    ) : (
                      <VolumeX className="w-3.5 h-3.5 text-[var(--fs-text-3)] shrink-0" />
                    )}
                    <span>Sound Effects</span>
                  </span>
                  <span className="font-mono text-[10px] text-[var(--fs-text-4)]">
                    {soundEnabled ? 'ON' : 'OFF'}
                  </span>
                </button>
              </div>
            )}
          </div>

          <div className="my-1.5 border-t border-[var(--fs-border)]" />
          <button
            type="button"
            onClick={() => {
              onCloseMenu();
              onOpenSettings('ui');
            }}
            className="w-full flex items-center gap-2 px-3 py-1.5 text-left text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer whitespace-nowrap"
          >
            <Settings className="w-3.5 h-3.5 text-[var(--fs-text-3)] shrink-0" />
            <span>Settings</span>
          </button>
          <button
            type="button"
            data-testid="more-action-support-user"
            onClick={() => {
              onCloseMenu();
              onOpenSettings('support');
            }}
            className="w-full flex items-center gap-2 px-3 py-1.5 text-left text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer whitespace-nowrap"
          >
            <Coffee className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            <span>Support User &amp; Report Bug</span>
          </button>
          <button
            type="button"
            data-testid="more-action-about-mechasim"
            onClick={() => {
              onCloseMenu();
              onOpenAbout();
            }}
            className="w-full flex items-center gap-2 px-3 py-1.5 text-left text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer whitespace-nowrap"
          >
            <Info className="w-3.5 h-3.5 text-[var(--fs-accent-text)] shrink-0" />
            <span>About MechaSim</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onCloseMenu();
              onOpenLearn();
            }}
            className="w-full flex items-center gap-2 px-3 py-1.5 text-left text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer whitespace-nowrap"
          >
            <BookOpen className="w-3.5 h-3.5 text-[var(--fs-accent-text)] shrink-0" />
            <span>Learn Handbook</span>
          </button>
          <button
            type="button"
            data-testid="open-shortcuts-btn"
            onClick={() => {
              onCloseMenu();
              onOpenHelp();
            }}
            className="w-full flex items-center justify-between px-3 py-1.5 text-left text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer whitespace-nowrap"
          >
            <span className="flex items-center gap-2">
              <HelpCircle className="w-3.5 h-3.5 text-[var(--fs-text-3)] shrink-0" />
              <span>Help & Shortcuts</span>
            </span>
            <span className="font-mono text-[10px] text-[var(--fs-text-4)]">
              {formatShortBadge(settings.keybindings.open_shortcuts)}
            </span>
          </button>
        </div>
      )}
    </div>
  );
};
