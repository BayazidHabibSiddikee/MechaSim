import React, { useEffect, useState } from 'react';
import {
  Apple,
  Bug,
  Check,
  Clock,
  Coffee,
  Coins,
  Copy,
  Cpu,
  CreditCard,
  Download,
  ExternalLink,
  Flame,
  FolderInput,
  GraduationCap,
  HardDrive,
  Heart,
  LayoutPanelLeft,
  Mail,
  Monitor,
  Palette,
  Puzzle,
  RotateCcw,
  Save,
  Settings,
  Sparkles,
  Terminal,
  Users,
  Wallet,
  Wrench,
  X,
} from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';
import { MechaSimLogoIcon } from './MechaSimLogoIcon';
import { GridSizePx } from '../types/circuit';
import { CadUnitSystem } from '../core/cad/types';
import { FluidSimProject } from '../core/filesystem/types';
import {
  AUTO_SAVE_INTERVAL_DEFAULT_MS,
  AUTO_SAVE_INTERVAL_MAX_SEC,
  AUTO_SAVE_INTERVAL_MIN_SEC,
  CircuitSaveFormat,
  HEAT_MAP_ELEC_CURRENT_MAX,
  HEAT_MAP_ELEC_CURRENT_MIN,
  HEAT_MAP_HYD_PRESSURE_MAX,
  HEAT_MAP_HYD_PRESSURE_MIN,
  HEAT_MAP_PNEU_PRESSURE_MAX,
  HEAT_MAP_PNEU_PRESSURE_MIN,
  HeatMapSensitivity,
  LEFT_PANEL_DEFAULT,
  LEFT_PANEL_MAX,
  LEFT_PANEL_MIN,
  RIGHT_PANEL_DEFAULT,
  RIGHT_PANEL_MAX,
  RIGHT_PANEL_MIN,
  StorageBackendMode,
  UI_THEMES,
  UiThemeId,
  WorkspaceSettings,
  clampAutoSaveIntervalMs,
  clampHeatMapThreshold,
  createDefaultHeatMapConfig,
  isFileSystemAccessSupported,
} from '../core/workspace/workspaceSettings';
import { getHeatSensitivityGain, resolveHeatMapConfig } from '../utils/heatMap';

export type SettingsModalTab = 'ui' | 'files' | 'autosave' | 'panels' | 'support';

export const AUTHOR_GITHUB_PROFILE_URL = 'https://github.com/BayazidHabibSiddikee';
export const AUTHOR_GITHUB_REPO_URL = 'https://github.com/BayazidHabibSiddikee/Fluidsim-Linux';
export const AUTHOR_GITHUB_ISSUES_URL =
  'https://github.com/BayazidHabibSiddikee/Fluidsim-Linux/issues';
export const AUTHOR_EMAIL = '2208053.mte.ruet@gmail.com';
export const AUTHOR_SOLANA_USDT_ADDRESS = 'jHRpszxs95FefFNc8VUkhMM7ztecRMMZdwQ5DW7PKdo';
export const AUTHOR_REDOTPAY_URL = 'https://p.redotpay.com/m/UhDlffwtmO';

interface SettingsModalProps {
  open: boolean;
  initialTab?: SettingsModalTab;
  settings: WorkspaceSettings;
  gridSize: GridSizePx;
  snapToGrid: boolean;
  showPinLabels?: boolean;
  graphOpen: boolean;
  soundEnabled: boolean;
  project: FluidSimProject;
  onClose: () => void;
  onChangeUiTheme: (theme: UiThemeId) => void;
  onUpdateSettings: (updater: (prev: WorkspaceSettings) => WorkspaceSettings) => void;
  onGridSizeChange: (size: GridSizePx) => void;
  onToggleSnapToGrid: () => void;
  onTogglePinLabels?: () => void;
  onToggleGraph: () => void;
  onToggleSound: () => void;
  onSaveCircuitFile: () => void;
  onSaveToDiskHandle: () => void;
  onExportProjectPrj: () => void;
  onOpenAddonsManager: () => void;
  onCreateSnapshot: () => void;
  onResetAllSettings: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  initialTab = 'ui',
  settings,
  gridSize,
  snapToGrid,
  showPinLabels = true,
  graphOpen,
  soundEnabled,
  project,
  onClose,
  onChangeUiTheme,
  onUpdateSettings,
  onGridSizeChange,
  onToggleSnapToGrid,
  onTogglePinLabels,
  onToggleGraph,
  onToggleSound,
  onSaveCircuitFile,
  onSaveToDiskHandle,
  onExportProjectPrj,
  onOpenAddonsManager,
  onCreateSnapshot,
  onResetAllSettings,
}) => {
  const [tab, setTab] = useState<SettingsModalTab>(initialTab);
  const heatMapCfg = resolveHeatMapConfig(settings.heatMap);
  const [hydDraft, setHydDraft] = useState<string>(String(heatMapCfg.hydraulicPressureRefBar));
  const [pneuDraft, setPneuDraft] = useState<string>(String(heatMapCfg.pneumaticPressureRefBar));
  const [elecDraft, setElecDraft] = useState<string>(String(heatMapCfg.electricalCurrentRefA));
  const autoSaveSeconds = Number((settings.fileSettings.autoSaveIntervalMs / 1000).toFixed(2));
  const [autoSaveSecDraft, setAutoSaveSecDraft] = useState<string>(String(autoSaveSeconds));
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const handleCopyText = (key: string, text: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text);
    }
    setCopiedKey(key);
    setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 2200);
  };

  useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  useEffect(() => {
    setHydDraft(String(heatMapCfg.hydraulicPressureRefBar));
    setPneuDraft(String(heatMapCfg.pneumaticPressureRefBar));
    setElecDraft(String(heatMapCfg.electricalCurrentRefA));
  }, [
    heatMapCfg.hydraulicPressureRefBar,
    heatMapCfg.pneumaticPressureRefBar,
    heatMapCfg.electricalCurrentRefA,
  ]);

  useEffect(() => {
    setAutoSaveSecDraft(String(autoSaveSeconds));
  }, [autoSaveSeconds]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const heatSensitivityGain = getHeatSensitivityGain(heatMapCfg.sensitivity);
  const fsSupported = isFileSystemAccessSupported();
  const nodeValues = Object.values(project.nodes);
  const circuitCount = nodeValues.filter((n) => n.kind === 'circuit').length;
  const cadCount = nodeValues.filter((n) => n.kind === 'cad').length;
  const exportCount = nodeValues.filter((n) => n.kind === 'telemetry').length;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Workspace & File Settings"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl bg-[var(--fs-surface)] border border-[var(--fs-border-strong)] rounded-lg shadow-2xl overflow-hidden flex flex-col max-h-[88vh] text-[var(--fs-text-1)]"
      >
        {/* Header */}
        <div className="px-5 py-3.5 bg-[var(--fs-surface-alt)] border-b border-[var(--fs-border)] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <Settings className="w-4 h-4 shrink-0" style={{ color: 'var(--fs-accent-text)' }} />
            <h2 className="text-sm font-semibold tracking-tight text-[var(--fs-text-1)]">
              Workspace &amp; File Settings
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="p-1.5 rounded text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)] cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="px-5 py-2 bg-[var(--fs-surface-muted)] border-b border-[var(--fs-border)] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-1 p-0.5 bg-[var(--fs-input)] border border-[var(--fs-border)] rounded-md overflow-x-auto">
            {(
              [
                ['ui', 'Appearance & UI', Palette],
                ['files', 'File Settings', HardDrive],
                ['autosave', 'Auto-save', Clock],
                ['panels', 'Panels & Layout', LayoutPanelLeft],
                ['support', 'Support User', Coffee],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                data-testid={`settings-tab-${id}`}
                onClick={() => setTab(id)}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  tab === id
                    ? 'bg-[var(--fs-accent)] text-white'
                    : 'text-[var(--fs-text-3)] hover:text-[var(--fs-text-1)] hover:bg-[var(--fs-elevated)]'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{label}</span>
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenAddonsManager();
            }}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-medium bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[var(--fs-text-2)] border border-[var(--fs-border)] whitespace-nowrap cursor-pointer transition-colors"
          >
            <Puzzle className="w-3.5 h-3.5" style={{ color: 'var(--fs-accent-text)' }} />
            <span>Add-ons Manager</span>
          </button>
        </div>

        {/* Tab Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5 text-xs">
          {tab === 'ui' && (
            <>
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-xs font-semibold text-[var(--fs-text-1)]">
                      Interface Color Theme
                    </h3>
                    <p className="text-[11px] text-[var(--fs-text-3)] mt-0.5">
                      Choose between Dark Slate, White Paper, Skyblue Blueprint, Green Industrial, Pink Quartz, or Black Brown White.
                    </p>
                  </div>
                  <span className="font-mono text-[11px] text-[var(--fs-text-3)] uppercase">
                    Active: {UI_THEMES.find((t) => t.id === settings.uiTheme)?.shortLabel}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {UI_THEMES.map((theme) => {
                    const selected = settings.uiTheme === theme.id;
                    return (
                      <button
                        key={theme.id}
                        type="button"
                        onClick={() => onChangeUiTheme(theme.id)}
                        className={`text-left p-3 rounded-md border transition-colors cursor-pointer ${
                          selected
                            ? 'border-[var(--fs-accent)] bg-[var(--fs-accent-soft)]'
                            : 'border-[var(--fs-border)] bg-[var(--fs-surface-alt)] hover:bg-[var(--fs-elevated)]'
                        }`}
                      >
                        {/* Mini UI color swatch bar */}
                        <div
                          className="h-9 rounded border mb-2.5 flex items-center justify-between px-2"
                          style={{
                            backgroundColor: theme.swatchBg,
                            borderColor: theme.swatchAccent,
                          }}
                        >
                          <div className="flex items-center gap-1.5">
                            <span
                              className="w-4 h-4 rounded-sm border border-black/15"
                              style={{ backgroundColor: theme.swatchSurface }}
                            />
                            <span
                              className="text-[10px] font-mono font-semibold"
                              style={{ color: theme.swatchText }}
                            >
                              Aa
                            </span>
                          </div>
                          <span
                            className="px-1.5 py-0.5 rounded-sm text-[9px] font-mono font-semibold text-white"
                            style={{ backgroundColor: theme.swatchAccent }}
                          >
                            {theme.isLight ? 'LIGHT' : 'DARK'}
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-1">
                          <span className="font-semibold text-[var(--fs-text-1)]">
                            {theme.label}
                          </span>
                          {selected && (
                            <span
                              className="text-[10px] font-mono font-semibold"
                              style={{ color: 'var(--fs-accent-text)' }}
                            >
                              ACTIVE
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-[var(--fs-text-3)] mt-1 leading-snug">
                          {theme.description}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Schematic Drafting & Feedback Options */}
              <div className="pt-4 border-t border-[var(--fs-border)] space-y-3">
                <h3 className="text-xs font-semibold text-[var(--fs-text-1)]">
                  Drafting Grid &amp; Workbench Feedback
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-3 rounded-md bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] flex items-center justify-between gap-3">
                    <div>
                      <div className="font-medium text-[var(--fs-text-1)]">Schematic Grid Size</div>
                      <div className="text-[11px] text-[var(--fs-text-3)]">
                        Snap spacing for ports and components
                      </div>
                    </div>
                    <select
                      aria-label="Schematic grid size"
                      value={gridSize}
                      onChange={(e) => {
                        const next = Number(e.target.value) as GridSizePx;
                        onGridSizeChange(next);
                        onUpdateSettings((prev) => ({ ...prev, defaultGridSize: next }));
                      }}
                      className="bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2 py-1 font-mono text-xs text-[var(--fs-text-1)] cursor-pointer"
                    >
                      <option value={10}>10 px</option>
                      <option value={20}>20 px</option>
                      <option value={40}>40 px</option>
                    </select>
                  </div>

                  <ToggleRow
                    title="Snap to Grid (G)"
                    subtitle="Align component coordinates and wire waypoints"
                    checked={snapToGrid}
                    onToggle={() => {
                      onToggleSnapToGrid();
                      onUpdateSettings((prev) => ({
                        ...prev,
                        defaultSnapToGrid: !snapToGrid,
                      }));
                    }}
                  />

                  {onTogglePinLabels && (
                    <ToggleRow
                      title="Component Pin Labels (L)"
                      subtitle="Show port names (P, T, 1, 2) and component names on the canvas"
                      checked={Boolean(showPinLabels)}
                      onToggle={onTogglePinLabels}
                    />
                  )}

                  <ToggleRow
                    title="Telemetry Oscilloscope"
                    subtitle="Show bottom pressure, flow & displacement plot"
                    checked={graphOpen}
                    onToggle={onToggleGraph}
                  />

                  <ToggleRow
                    title="Machinery Sound Effects"
                    subtitle="Procedural audio for valves, flow, and wiring"
                    checked={soundEnabled}
                    onToggle={onToggleSound}
                  />
                </div>
              </div>

              {/* Heat Map Sensitivity & Custom Thresholds */}
              <div className="pt-4 border-t border-[var(--fs-border)] space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h3 className="text-xs font-semibold text-[var(--fs-text-1)] flex items-center gap-1.5">
                      <Flame className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      <span>Heat Map Sensitivity &amp; Load Thresholds</span>
                    </h3>
                    <p className="text-[11px] text-[var(--fs-text-3)] mt-0.5">
                      Tune 2D thermal stress amplification and custom ΔP / current full-scale reference limits.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const fresh = createDefaultHeatMapConfig();
                      setHydDraft(String(fresh.hydraulicPressureRefBar));
                      setPneuDraft(String(fresh.pneumaticPressureRefBar));
                      setElecDraft(String(fresh.electricalCurrentRefA));
                      onUpdateSettings((prev) => ({
                        ...prev,
                        heatMap: fresh,
                      }));
                    }}
                    className="flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[var(--fs-text-2)] border border-[var(--fs-border)] whitespace-nowrap cursor-pointer shrink-0"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>Reset Heat Map</span>
                  </button>
                </div>

                {/* Sensitivity Selector */}
                <div className="p-3 rounded-md bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-medium text-[var(--fs-text-1)]">Detection Sensitivity</span>
                    <span className="text-[11px] font-mono tabular-nums text-[var(--fs-text-3)]">
                      Gain {heatSensitivityGain.toFixed(2).replace(/0$/, '')}×
                    </span>
                  </div>
                  <div
                    role="group"
                    aria-label="Heat Map sensitivity"
                    className="grid grid-cols-3 gap-1.5"
                  >
                    {(
                      [
                        { id: 'low', label: 'Low', hint: '0.72× tolerant' },
                        { id: 'medium', label: 'Medium', hint: '1.0× balanced' },
                        { id: 'high', label: 'High', hint: '1.45× sensitive' },
                      ] as Array<{ id: HeatMapSensitivity; label: string; hint: string }>
                    ).map((opt) => {
                      const active = heatMapCfg.sensitivity === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() =>
                            onUpdateSettings((prev) => ({
                              ...prev,
                              heatMap: {
                                ...resolveHeatMapConfig(prev.heatMap),
                                sensitivity: opt.id,
                              },
                            }))
                          }
                          className={`px-2.5 py-2 rounded border text-left transition-colors cursor-pointer ${
                            active
                              ? 'border-[var(--fs-accent)] bg-[var(--fs-accent-soft)] text-[var(--fs-text-1)]'
                              : 'border-[var(--fs-border)] bg-[var(--fs-input)] text-[var(--fs-text-2)] hover:bg-[var(--fs-elevated)]'
                          }`}
                        >
                          <div className="font-semibold text-[11px]">{opt.label}</div>
                          <div className="text-[10px] font-mono tabular-nums text-[var(--fs-text-3)]">
                            {opt.hint}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Custom Threshold Inputs */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="p-3 rounded-md bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] space-y-1.5">
                    <label
                      htmlFor="heatmap-hyd-threshold"
                      className="block font-medium text-[var(--fs-text-1)]"
                    >
                      Hydraulic ΔP Ref (bar)
                    </label>
                    <input
                      id="heatmap-hyd-threshold"
                      aria-label="Hydraulic pressure threshold (bar)"
                      type="number"
                      min={HEAT_MAP_HYD_PRESSURE_MIN}
                      max={HEAT_MAP_HYD_PRESSURE_MAX}
                      step={1}
                      value={hydDraft}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setHydDraft(raw);
                        const num = Number(raw);
                        if (
                          raw.trim() !== '' &&
                          Number.isFinite(num) &&
                          num >= HEAT_MAP_HYD_PRESSURE_MIN &&
                          num <= HEAT_MAP_HYD_PRESSURE_MAX
                        ) {
                          onUpdateSettings((prev) => ({
                            ...prev,
                            heatMap: {
                              ...resolveHeatMapConfig(prev.heatMap),
                              hydraulicPressureRefBar: clampHeatMapThreshold(
                                num,
                                60,
                                HEAT_MAP_HYD_PRESSURE_MIN,
                                HEAT_MAP_HYD_PRESSURE_MAX,
                                1
                              ),
                            },
                          }));
                        }
                      }}
                      onBlur={() => {
                        const next = clampHeatMapThreshold(
                          hydDraft,
                          heatMapCfg.hydraulicPressureRefBar,
                          HEAT_MAP_HYD_PRESSURE_MIN,
                          HEAT_MAP_HYD_PRESSURE_MAX,
                          1
                        );
                        setHydDraft(String(next));
                        onUpdateSettings((prev) => ({
                          ...prev,
                          heatMap: {
                            ...resolveHeatMapConfig(prev.heatMap),
                            hydraulicPressureRefBar: next,
                          },
                        }));
                      }}
                      className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2.5 py-1.5 font-mono tabular-nums text-xs text-[var(--fs-text-1)]"
                    />
                    <div className="text-[10.5px] font-mono tabular-nums text-[var(--fs-text-3)]">
                      Critical ≥ {Math.round((0.75 * heatMapCfg.hydraulicPressureRefBar) / heatSensitivityGain)} bar
                    </div>
                  </div>

                  <div className="p-3 rounded-md bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] space-y-1.5">
                    <label
                      htmlFor="heatmap-pneu-threshold"
                      className="block font-medium text-[var(--fs-text-1)]"
                    >
                      Pneumatic ΔP Ref (bar)
                    </label>
                    <input
                      id="heatmap-pneu-threshold"
                      aria-label="Pneumatic pressure threshold (bar)"
                      type="number"
                      min={HEAT_MAP_PNEU_PRESSURE_MIN}
                      max={HEAT_MAP_PNEU_PRESSURE_MAX}
                      step={0.1}
                      value={pneuDraft}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setPneuDraft(raw);
                        const num = Number(raw);
                        if (
                          raw.trim() !== '' &&
                          Number.isFinite(num) &&
                          num >= HEAT_MAP_PNEU_PRESSURE_MIN &&
                          num <= HEAT_MAP_PNEU_PRESSURE_MAX
                        ) {
                          onUpdateSettings((prev) => ({
                            ...prev,
                            heatMap: {
                              ...resolveHeatMapConfig(prev.heatMap),
                              pneumaticPressureRefBar: clampHeatMapThreshold(
                                num,
                                3.5,
                                HEAT_MAP_PNEU_PRESSURE_MIN,
                                HEAT_MAP_PNEU_PRESSURE_MAX,
                                2
                              ),
                            },
                          }));
                        }
                      }}
                      onBlur={() => {
                        const next = clampHeatMapThreshold(
                          pneuDraft,
                          heatMapCfg.pneumaticPressureRefBar,
                          HEAT_MAP_PNEU_PRESSURE_MIN,
                          HEAT_MAP_PNEU_PRESSURE_MAX,
                          2
                        );
                        setPneuDraft(String(next));
                        onUpdateSettings((prev) => ({
                          ...prev,
                          heatMap: {
                            ...resolveHeatMapConfig(prev.heatMap),
                            pneumaticPressureRefBar: next,
                          },
                        }));
                      }}
                      className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2.5 py-1.5 font-mono tabular-nums text-xs text-[var(--fs-text-1)]"
                    />
                    <div className="text-[10.5px] font-mono tabular-nums text-[var(--fs-text-3)]">
                      Critical ≥ {((0.75 * heatMapCfg.pneumaticPressureRefBar) / heatSensitivityGain).toFixed(1)} bar
                    </div>
                  </div>

                  <div className="p-3 rounded-md bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] space-y-1.5">
                    <label
                      htmlFor="heatmap-elec-threshold"
                      className="block font-medium text-[var(--fs-text-1)]"
                    >
                      Electrical Load Ref (A)
                    </label>
                    <input
                      id="heatmap-elec-threshold"
                      aria-label="Electrical load threshold (A)"
                      type="number"
                      min={HEAT_MAP_ELEC_CURRENT_MIN}
                      max={HEAT_MAP_ELEC_CURRENT_MAX}
                      step={0.1}
                      value={elecDraft}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setElecDraft(raw);
                        const num = Number(raw);
                        if (
                          raw.trim() !== '' &&
                          Number.isFinite(num) &&
                          num >= HEAT_MAP_ELEC_CURRENT_MIN &&
                          num <= HEAT_MAP_ELEC_CURRENT_MAX
                        ) {
                          onUpdateSettings((prev) => ({
                            ...prev,
                            heatMap: {
                              ...resolveHeatMapConfig(prev.heatMap),
                              electricalCurrentRefA: clampHeatMapThreshold(
                                num,
                                4.0,
                                HEAT_MAP_ELEC_CURRENT_MIN,
                                HEAT_MAP_ELEC_CURRENT_MAX,
                                2
                              ),
                            },
                          }));
                        }
                      }}
                      onBlur={() => {
                        const next = clampHeatMapThreshold(
                          elecDraft,
                          heatMapCfg.electricalCurrentRefA,
                          HEAT_MAP_ELEC_CURRENT_MIN,
                          HEAT_MAP_ELEC_CURRENT_MAX,
                          2
                        );
                        setElecDraft(String(next));
                        onUpdateSettings((prev) => ({
                          ...prev,
                          heatMap: {
                            ...resolveHeatMapConfig(prev.heatMap),
                            electricalCurrentRefA: next,
                          },
                        }));
                      }}
                      className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2.5 py-1.5 font-mono tabular-nums text-xs text-[var(--fs-text-1)]"
                    />
                    <div className="text-[10.5px] font-mono tabular-nums text-[var(--fs-text-3)]">
                      Critical ≥ {((0.75 * heatMapCfg.electricalCurrentRefA) / heatSensitivityGain).toFixed(1)} A
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}

          {tab === 'files' && (
            <>
              {/* Current Workspace Summary */}
              <div className="p-3.5 rounded-md bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-[11px] font-mono text-[var(--fs-text-3)]">ACTIVE PROJECT</div>
                  <div className="text-sm font-semibold text-[var(--fs-text-1)] font-mono">
                    {project.fileName}
                  </div>
                  <div className="text-[11px] text-[var(--fs-text-3)] mt-0.5 font-mono tabular-nums">
                    {circuitCount} circuits · {cadCount} CAD assets · {exportCount} exports
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={onSaveCircuitFile}
                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-medium bg-[var(--fs-accent)] hover:bg-[var(--fs-accent-hover)] text-white cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Save {settings.fileSettings.defaultCircuitFormat}</span>
                  </button>
                  <button
                    type="button"
                    onClick={onSaveToDiskHandle}
                    title={
                      fsSupported
                        ? 'Write directly to a local file using native File System Access'
                        : 'Save archive directly to downloads folder'
                    }
                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-medium bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[var(--fs-text-1)] border border-[var(--fs-border)] cursor-pointer"
                  >
                    <FolderInput className="w-3.5 h-3.5" />
                    <span>Save to Disk</span>
                  </button>
                  <button
                    type="button"
                    onClick={onExportProjectPrj}
                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-medium bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[var(--fs-text-1)] border border-[var(--fs-border)] cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Export .prj</span>
                  </button>
                </div>
              </div>

              {/* Core File Configuration */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3 rounded-md bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] space-y-1.5">
                  <label className="block font-medium text-[var(--fs-text-1)]">
                    Default Circuit Save Format
                  </label>
                  <select
                    aria-label="Default circuit save format"
                    value={settings.fileSettings.defaultCircuitFormat}
                    onChange={(e) =>
                      onUpdateSettings((prev) => ({
                        ...prev,
                        fileSettings: {
                          ...prev.fileSettings,
                          defaultCircuitFormat: e.target.value as CircuitSaveFormat,
                        },
                      }))
                    }
                    className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2.5 py-1.5 font-mono text-xs text-[var(--fs-text-1)] cursor-pointer"
                  >
                    <option value=".ct">.ct — FluidSIM-CT-v1 Standard</option>
                    <option value=".json">.json — Portable Circuit JSON</option>
                    <option value=".fct">.fct — Legacy Compat Circuit</option>
                  </select>
                  <p className="text-[11px] text-[var(--fs-text-3)]">
                    Used when creating new circuit tabs and exporting active schematics.
                  </p>
                </div>

                <div className="p-3 rounded-md bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] space-y-1.5">
                  <label className="block font-medium text-[var(--fs-text-1)]">
                    Workspace Storage Backend
                  </label>
                  <select
                    aria-label="Workspace storage backend"
                    value={settings.fileSettings.storageBackend}
                    onChange={(e) =>
                      onUpdateSettings((prev) => ({
                        ...prev,
                        fileSettings: {
                          ...prev.fileSettings,
                          storageBackend: e.target.value as StorageBackendMode,
                        },
                      }))
                    }
                    className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2.5 py-1.5 font-mono text-xs text-[var(--fs-text-1)] cursor-pointer"
                  >
                    <option value="indexeddb">IndexedDB Local Store (Persistent)</option>
                    <option value="disk_handle">
                      Local Disk Sync {fsSupported ? '(Native FS Supported)' : '(Download Fallback)'}
                    </option>
                    <option value="session">Session Memory Only (Ephemeral)</option>
                  </select>
                  <p className="text-[11px] text-[var(--fs-text-3)]">
                    Controls how your multi-document .prj tree persists between sessions.
                  </p>
                </div>

                <div className="p-3 rounded-md bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-medium text-[var(--fs-text-1)]">Automatic Saving</div>
                    <div className="text-[11px] font-mono tabular-nums text-[var(--fs-text-3)] mt-0.5">
                      {settings.fileSettings.autoSaveEnabled
                        ? `Enabled · every ${autoSaveSeconds} s`
                        : 'Disabled · manual save only'}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTab('autosave')}
                    className="px-2.5 py-1.5 rounded text-xs font-medium bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[var(--fs-text-1)] border border-[var(--fs-border)] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Configure
                  </button>
                </div>

                <div className="p-3 rounded-md bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] space-y-1.5">
                  <label className="block font-medium text-[var(--fs-text-1)]">
                    Default 3D CAD Unit Scale
                  </label>
                  <select
                    aria-label="Default CAD unit system"
                    value={settings.fileSettings.cadDefaultUnits}
                    onChange={(e) =>
                      onUpdateSettings((prev) => ({
                        ...prev,
                        fileSettings: {
                          ...prev.fileSettings,
                          cadDefaultUnits: e.target.value as CadUnitSystem,
                        },
                        addonOptions: {
                          ...prev.addonOptions,
                          cadDefaultUnits: e.target.value as CadUnitSystem,
                        },
                      }))
                    }
                    className="w-full bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2.5 py-1.5 font-mono text-xs text-[var(--fs-text-1)] cursor-pointer"
                  >
                    <option value="auto">Auto-detect from file header</option>
                    <option value="mm">Millimeters (mm)</option>
                    <option value="cm">Centimeters (cm)</option>
                    <option value="m">Meters (m)</option>
                    <option value="in">Inches (in)</option>
                  </select>
                </div>
              </div>

              {/* Safety & Schema Guards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <ToggleRow
                  title="Strict JSON Schema Validation"
                  subtitle="Reject malformed .ct imports with missing ports (PLAN.md)"
                  checked={settings.fileSettings.strictSchemaOnImport}
                  onToggle={() =>
                    onUpdateSettings((prev) => ({
                      ...prev,
                      fileSettings: {
                        ...prev.fileSettings,
                        strictSchemaOnImport: !prev.fileSettings.strictSchemaOnImport,
                      },
                    }))
                  }
                />

                <div className="p-3 rounded-md bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] flex items-center justify-between gap-2">
                  <div>
                    <div className="font-medium text-[var(--fs-text-1)]">Revision Backup Vault</div>
                    <div className="text-[11px] text-[var(--fs-text-3)]">
                      Save a timestamped rollback snapshot locally
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={onCreateSnapshot}
                    className="px-2.5 py-1.5 rounded text-xs font-medium bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[var(--fs-text-1)] border border-[var(--fs-border)] whitespace-nowrap cursor-pointer"
                  >
                    Save Snapshot
                  </button>
                </div>
              </div>
            </>
          )}

          {tab === 'autosave' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-xs font-semibold text-[var(--fs-text-1)]">
                    Automatic Workspace Saving
                  </h3>
                  <p className="text-[11px] text-[var(--fs-text-3)] mt-0.5">
                    Control whether circuit and project edits persist automatically and how long to wait after changes.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const defaultSec = Number((AUTO_SAVE_INTERVAL_DEFAULT_MS / 1000).toFixed(2));
                    setAutoSaveSecDraft(String(defaultSec));
                    onUpdateSettings((prev) => ({
                      ...prev,
                      fileSettings: {
                        ...prev.fileSettings,
                        autoSaveEnabled: true,
                        autoSaveIntervalMs: AUTO_SAVE_INTERVAL_DEFAULT_MS,
                        autoBackupOnSave: false,
                      },
                    }));
                  }}
                  className="flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-medium bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[var(--fs-text-2)] border border-[var(--fs-border)] whitespace-nowrap cursor-pointer shrink-0"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset Defaults</span>
                </button>
              </div>

              <ToggleRow
                title="Automatic Saving"
                subtitle="Automatically persist workspace edits to browser storage after changes"
                checked={settings.fileSettings.autoSaveEnabled}
                onToggle={() =>
                  onUpdateSettings((prev) => ({
                    ...prev,
                    fileSettings: {
                      ...prev.fileSettings,
                      autoSaveEnabled: !prev.fileSettings.autoSaveEnabled,
                    },
                  }))
                }
              />

              {settings.fileSettings.storageBackend === 'session' && (
                <div className="p-3 rounded-md bg-[var(--fs-surface-alt)] border border-[var(--fs-border-strong)] flex items-center justify-between gap-3">
                  <div className="text-[11px] text-[var(--fs-warn-text)]">
                    Storage backend is currently set to Session Memory Only. Switch to IndexedDB so automatic saves persist across reloads.
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateSettings((prev) => ({
                        ...prev,
                        fileSettings: {
                          ...prev.fileSettings,
                          storageBackend: 'indexeddb',
                        },
                      }))
                    }
                    className="px-2.5 py-1 rounded text-[11px] font-medium bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[var(--fs-text-1)] border border-[var(--fs-border)] whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Use IndexedDB
                  </button>
                </div>
              )}

              <div
                className={`p-4 rounded-md bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] space-y-3 transition-opacity ${
                  settings.fileSettings.autoSaveEnabled ? 'opacity-100' : 'opacity-60'
                }`}
              >
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <label
                      htmlFor="autosave-interval-seconds"
                      className="block font-medium text-[var(--fs-text-1)]"
                    >
                      Autosave Interval (seconds)
                    </label>
                    <p className="text-[11px] text-[var(--fs-text-3)] mt-0.5">
                      Wait duration after your last edit before automatically saving ({AUTO_SAVE_INTERVAL_MIN_SEC}–{AUTO_SAVE_INTERVAL_MAX_SEC} s).
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <input
                      id="autosave-interval-seconds"
                      aria-label="Autosave Interval (seconds)"
                      type="number"
                      min={AUTO_SAVE_INTERVAL_MIN_SEC}
                      max={AUTO_SAVE_INTERVAL_MAX_SEC}
                      step={0.5}
                      disabled={!settings.fileSettings.autoSaveEnabled}
                      value={autoSaveSecDraft}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setAutoSaveSecDraft(raw);
                        const sec = Number(raw);
                        if (
                          raw.trim() !== '' &&
                          Number.isFinite(sec) &&
                          sec >= AUTO_SAVE_INTERVAL_MIN_SEC &&
                          sec <= AUTO_SAVE_INTERVAL_MAX_SEC
                        ) {
                          const nextMs = clampAutoSaveIntervalMs(sec * 1000);
                          onUpdateSettings((prev) => ({
                            ...prev,
                            fileSettings: {
                              ...prev.fileSettings,
                              autoSaveIntervalMs: nextMs,
                            },
                          }));
                        }
                      }}
                      onBlur={() => {
                        const parsedSec = Number(autoSaveSecDraft);
                        const nextMs = Number.isFinite(parsedSec)
                          ? clampAutoSaveIntervalMs(parsedSec * 1000, settings.fileSettings.autoSaveIntervalMs)
                          : settings.fileSettings.autoSaveIntervalMs;
                        setAutoSaveSecDraft(String(Number((nextMs / 1000).toFixed(2))));
                        onUpdateSettings((prev) => ({
                          ...prev,
                          fileSettings: {
                            ...prev.fileSettings,
                            autoSaveIntervalMs: nextMs,
                          },
                        }));
                      }}
                      className="w-24 bg-[var(--fs-input)] border border-[var(--fs-border-strong)] rounded px-2.5 py-1.5 font-mono tabular-nums text-xs text-[var(--fs-text-1)] text-right disabled:opacity-50"
                    />
                    <span className="font-mono text-[11px] text-[var(--fs-text-3)]">sec</span>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <input
                    type="range"
                    aria-label="Autosave interval seconds slider"
                    min={1}
                    max={60}
                    step={1}
                    disabled={!settings.fileSettings.autoSaveEnabled}
                    value={Math.min(60, Math.max(1, Math.round(autoSaveSeconds)))}
                    onChange={(e) => {
                      const sec = Number(e.target.value);
                      const nextMs = clampAutoSaveIntervalMs(sec * 1000);
                      setAutoSaveSecDraft(String(sec));
                      onUpdateSettings((prev) => ({
                        ...prev,
                        fileSettings: {
                          ...prev.fileSettings,
                          autoSaveIntervalMs: nextMs,
                        },
                      }));
                    }}
                    className="w-full accent-[var(--fs-accent)] cursor-pointer disabled:cursor-not-allowed"
                  />
                  <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-[var(--fs-text-4)]">
                    <span>1 s</span>
                    <span>15 s</span>
                    <span>30 s</span>
                    <span>60 s</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  {[
                    { label: '0.35 s', ms: 350 },
                    { label: '1 s', ms: 1000 },
                    { label: '3 s', ms: 3000 },
                    { label: '5 s', ms: 5000 },
                    { label: '15 s', ms: 15000 },
                    { label: '30 s', ms: 30000 },
                    { label: '60 s', ms: 60000 },
                  ].map((preset) => {
                    const active = settings.fileSettings.autoSaveIntervalMs === preset.ms;
                    return (
                      <button
                        key={preset.ms}
                        type="button"
                        disabled={!settings.fileSettings.autoSaveEnabled}
                        aria-pressed={active}
                        onClick={() => {
                          setAutoSaveSecDraft(String(Number((preset.ms / 1000).toFixed(2))));
                          onUpdateSettings((prev) => ({
                            ...prev,
                            fileSettings: {
                              ...prev.fileSettings,
                              autoSaveIntervalMs: preset.ms,
                            },
                          }));
                        }}
                        className={`px-2.5 py-1 rounded font-mono tabular-nums text-[11px] border transition-colors cursor-pointer disabled:cursor-not-allowed ${
                          active
                            ? 'border-[var(--fs-accent)] bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] font-medium'
                            : 'border-[var(--fs-border)] bg-[var(--fs-input)] text-[var(--fs-text-2)] hover:bg-[var(--fs-elevated)]'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <ToggleRow
                title="Auto-Backup Snapshot on Manual Save"
                subtitle="Automatically store a local revision snapshot when saving .ct files"
                checked={settings.fileSettings.autoBackupOnSave}
                onToggle={() =>
                  onUpdateSettings((prev) => ({
                    ...prev,
                    fileSettings: {
                      ...prev.fileSettings,
                      autoBackupOnSave: !prev.fileSettings.autoBackupOnSave,
                    },
                  }))
                }
              />
            </div>
          )}

          {tab === 'panels' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* Left Docked Panel Control */}
                <div className="p-3.5 rounded-md bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="font-semibold text-[var(--fs-text-1)]">Left Dock Panel</div>
                      <div className="text-[11px] text-[var(--fs-text-3)]">
                        Symbols Catalog &amp; Project Explorer
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateSettings((prev) => ({
                          ...prev,
                          leftPanelOpen: !prev.leftPanelOpen,
                        }))
                      }
                      className={`px-2.5 py-1 rounded font-mono text-[11px] font-semibold cursor-pointer ${
                        settings.leftPanelOpen
                          ? 'bg-emerald-600 text-white'
                          : 'bg-[var(--fs-elevated)] text-[var(--fs-text-3)] border border-[var(--fs-border)]'
                      }`}
                    >
                      {settings.leftPanelOpen ? 'VISIBLE' : 'HIDDEN'}
                    </button>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[var(--fs-text-3)]">
                      <span>Width</span>
                      <span className="text-[var(--fs-text-1)] font-semibold">
                        {settings.leftPanelWidth} px
                      </span>
                    </div>
                    <input
                      type="range"
                      aria-label="Left panel width"
                      min={LEFT_PANEL_MIN}
                      max={LEFT_PANEL_MAX}
                      value={settings.leftPanelWidth}
                      onChange={(e) =>
                        onUpdateSettings((prev) => ({
                          ...prev,
                          leftPanelWidth: Number(e.target.value),
                        }))
                      }
                      className="w-full accent-[var(--fs-accent)] cursor-pointer"
                    />
                  </div>
                </div>

                {/* Right Docked Panel Control */}
                <div className="p-3.5 rounded-md bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="font-semibold text-[var(--fs-text-1)]">Right Inspector Panel</div>
                      <div className="text-[11px] text-[var(--fs-text-3)]">
                        Component Properties &amp; 3D CAD Inspector
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateSettings((prev) => ({
                          ...prev,
                          rightPanelOpen: !prev.rightPanelOpen,
                        }))
                      }
                      className={`px-2.5 py-1 rounded font-mono text-[11px] font-semibold cursor-pointer ${
                        settings.rightPanelOpen
                          ? 'bg-emerald-600 text-white'
                          : 'bg-[var(--fs-elevated)] text-[var(--fs-text-3)] border border-[var(--fs-border)]'
                      }`}
                    >
                      {settings.rightPanelOpen ? 'VISIBLE' : 'HIDDEN'}
                    </button>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[var(--fs-text-3)]">
                      <span>Width</span>
                      <span className="text-[var(--fs-text-1)] font-semibold">
                        {settings.rightPanelWidth} px
                      </span>
                    </div>
                    <input
                      type="range"
                      aria-label="Right panel width"
                      min={RIGHT_PANEL_MIN}
                      max={RIGHT_PANEL_MAX}
                      value={settings.rightPanelWidth}
                      onChange={(e) =>
                        onUpdateSettings((prev) => ({
                          ...prev,
                          rightPanelWidth: Number(e.target.value),
                        }))
                      }
                      className="w-full accent-[var(--fs-accent)] cursor-pointer"
                    />
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between pt-2">
                <p className="text-[11px] text-[var(--fs-text-3)]">
                  Tip: Drag panel inner borders horizontally to resize, or click the × button to collapse either panel. Use the bottom bar buttons to restore them anytime.
                </p>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateSettings((prev) => ({
                      ...prev,
                      leftPanelOpen: true,
                      rightPanelOpen: true,
                      leftPanelWidth: LEFT_PANEL_DEFAULT,
                      rightPanelWidth: RIGHT_PANEL_DEFAULT,
                    }))
                  }
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded text-xs font-medium bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[var(--fs-text-1)] border border-[var(--fs-border)] whitespace-nowrap cursor-pointer shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Layout</span>
                </button>
              </div>
            </div>
          )}

          {/* Support User Page & Very-Bottom Settings Section */}
          <div
            data-testid="settings-support-user-section"
            className={
              tab === 'support'
                ? 'space-y-4'
                : 'pt-5 mt-5 border-t-2 border-[var(--fs-border-strong)] space-y-4'
            }
          >
            {/* Header & Winter Coffee Callout */}
            <div className="p-4 rounded-lg bg-[var(--fs-surface-alt)] border border-[var(--fs-accent-border)] space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="p-2 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-600 shrink-0">
                    <Coffee className="w-5 h-5" />
                  </div>
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-bold text-[var(--fs-text-1)]">
                        Support User — Buy a Few Coffees in Hot Winter!
                      </h3>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-mono font-semibold bg-amber-500/15 text-amber-600 border border-amber-500/30">
                        <Heart className="w-3 h-3" />
                        <span>Creator Support</span>
                      </span>
                    </div>
                    <p className="text-[11.5px] text-[var(--fs-text-2)] leading-relaxed">
                      Building <strong>MechaSim (From Simulation to Creation)</strong> across Hydraulics, Pneumatics, Electronics, 3D Digital Twin, PLC Ladder, and C++ MCU firmware takes many late winter nights. If MechaSim helps your engineering labs, coursework, or robotics projects, please send a few coffees in this hot winter!
                    </p>
                  </div>
                </div>
              </div>

              {/* Winter Coffee Support Tiers */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1">
                {[
                  {
                    id: 'coffee-1',
                    title: '1× Hot Winter Espresso',
                    subtitle: 'Quick winter warm-up for late-night solver coding',
                    subject: 'MechaSim Winter Support — 1x Hot Winter Espresso',
                  },
                  {
                    id: 'coffee-3',
                    title: '3× Hot Winter Coffees',
                    subtitle: 'Fuel new 3D Digital Twin & MCU sensors',
                    subject: 'MechaSim Winter Support — 3x Hot Winter Coffees',
                  },
                  {
                    id: 'coffee-5',
                    title: '5× Mechatronics Lab Fuel',
                    subtitle: 'Sponsor full cross-platform engineering modules',
                    subject: 'MechaSim Winter Support — 5x Mechatronics Lab Fuel',
                  },
                ].map((tier) => (
                  <a
                    key={tier.id}
                    href={`mailto:${AUTHOR_EMAIL}?subject=${encodeURIComponent(tier.subject)}&body=${encodeURIComponent(
                      `Hi Bayazid,\n\nI would love to support MechaSim with ${tier.title} this winter!\n`
                    )}`}
                    data-testid={`support-coffee-tier-${tier.id}`}
                    className="p-2.5 rounded-md bg-[var(--fs-surface)] border border-[var(--fs-border)] hover:border-amber-500/60 hover:bg-[var(--fs-elevated)] transition-colors flex flex-col justify-between gap-1.5"
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="font-semibold text-[var(--fs-text-1)]">{tier.title}</span>
                      <Coffee className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                    </div>
                    <span className="text-[10.5px] text-[var(--fs-text-3)]">{tier.subtitle}</span>
                  </a>
                ))}
              </div>
            </div>

            {/* Direct Crypto (USDT · Solana) & RedotPay Support Channels */}
            <div
              data-testid="support-payment-methods-card"
              className="grid grid-cols-1 sm:grid-cols-2 gap-3"
            >
              {/* USDT · Solana */}
              <div
                data-testid="support-solana-usdt-card"
                className="p-3.5 rounded-lg bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="p-1.5 rounded-md bg-emerald-500/15 border border-emerald-500/35 text-emerald-500 shrink-0">
                      <Coins className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="font-semibold text-[var(--fs-text-1)] truncate">
                        USDT · Solana
                      </div>
                      <div className="text-[10.5px] text-[var(--fs-text-3)]">
                        SPL USDT (Solana Network)
                      </div>
                    </div>
                  </div>
                  <span className="px-1.5 py-0.5 rounded font-mono text-[10px] font-semibold bg-emerald-500/15 text-emerald-500 border border-emerald-500/30 shrink-0">
                    SOL
                  </span>
                </div>

                <div
                  data-testid="support-solana-usdt-address"
                  className="p-2 rounded bg-[var(--fs-input)] border border-[var(--fs-border)] font-mono text-[11px] text-[var(--fs-text-1)] select-all break-all"
                >
                  {AUTHOR_SOLANA_USDT_ADDRESS}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid="copy-solana-usdt-btn"
                    onClick={() => handleCopyText('solana_usdt', AUTHOR_SOLANA_USDT_ADDRESS)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-medium bg-[var(--fs-accent)] hover:bg-[var(--fs-accent-hover)] text-white cursor-pointer transition-colors"
                  >
                    {copiedKey === 'solana_usdt' ? (
                      <>
                        <Check className="w-3.5 h-3.5" />
                        <span>Copied Address!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy USDT · Solana Address</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* RedotPay */}
              <div
                data-testid="support-redotpay-card"
                className="p-3.5 rounded-lg bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] space-y-2.5 flex flex-col justify-between"
              >
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="p-1.5 rounded-md bg-rose-500/15 border border-rose-500/35 text-rose-500 shrink-0">
                        <CreditCard className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="font-semibold text-[var(--fs-text-1)] truncate">
                          RedotPay Direct Support
                        </div>
                        <div className="text-[10.5px] text-[var(--fs-text-3)]">
                          Fast card / transfer link
                        </div>
                      </div>
                    </div>
                    <Wallet className="w-4 h-4 text-[var(--fs-text-3)] shrink-0" />
                  </div>

                  <div className="p-2 rounded bg-[var(--fs-input)] border border-[var(--fs-border)] font-mono text-[11px] text-[var(--fs-text-2)] select-all truncate">
                    {AUTHOR_REDOTPAY_URL}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={AUTHOR_REDOTPAY_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="support-redotpay-link"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-medium bg-[var(--fs-accent)] hover:bg-[var(--fs-accent-hover)] text-white transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                    <span>Support via RedotPay</span>
                  </a>
                  <button
                    type="button"
                    data-testid="copy-redotpay-url-btn"
                    onClick={() => handleCopyText('redotpay', AUTHOR_REDOTPAY_URL)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded text-xs font-medium bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] text-[var(--fs-text-2)] border border-[var(--fs-border)] cursor-pointer transition-colors"
                  >
                    {copiedKey === 'redotpay' ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[var(--fs-ok-text)]" />
                        <span>Copied!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy Link</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>

            {/* WHERE SUPPORT GOES */}
            <div
              data-testid="support-roadmap-goals-card"
              className="p-3.5 rounded-lg bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] space-y-3"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--fs-text-2)]">
                  WHERE SUPPORT GOES
                </div>
                <span className="text-[10px] font-mono text-[var(--fs-text-3)]">
                  01 – 04
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {[
                  {
                    num: '01',
                    title: 'A capable computer',
                    desc: 'Development, engineering, simulation, and research.',
                    Icon: Cpu,
                  },
                  {
                    num: '02',
                    title: 'Useful products',
                    desc: 'Build, test, and release tools people can actually use.',
                    Icon: Wrench,
                  },
                  {
                    num: '03',
                    title: 'Family & independence',
                    desc: 'Support my family and work towards financial independence.',
                    Icon: Users,
                  },
                  {
                    num: '04',
                    title: 'Education & future',
                    desc: 'Invest in skills, long-term goals, and future family responsibilities.',
                    Icon: GraduationCap,
                  },
                ].map((goal) => (
                  <div
                    key={goal.num}
                    data-testid={`support-goal-${goal.num}`}
                    className="p-2.5 rounded-md bg-[var(--fs-surface)] border border-[var(--fs-border)] flex items-start gap-2.5"
                  >
                    <div className="px-1.5 py-0.5 rounded font-mono text-[10px] font-bold bg-[var(--fs-accent-soft)] text-[var(--fs-accent-text)] border border-[var(--fs-accent-border)] shrink-0 mt-0.5">
                      {goal.num}
                    </div>
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-1.5 font-semibold text-xs text-[var(--fs-text-1)]">
                        <goal.Icon className="w-3.5 h-3.5 text-[var(--fs-accent-text)] shrink-0" />
                        <span>{goal.title}</span>
                      </div>
                      <p className="text-[11px] text-[var(--fs-text-3)] leading-snug">
                        {goal.desc}
                      </p>
                    </div>
                  </div>
                ))}
              </div>

              <div
                data-testid="support-builder-note"
                className="px-3 py-2 rounded-md bg-[var(--fs-input)] border border-[var(--fs-border)] text-[11px] italic text-[var(--fs-text-2)] leading-relaxed"
              >
                The builder is single because he was busy building things instead of building relationships. The marriage fund is still under development. 💀
              </div>
            </div>

            {/* Direct GitHub & Email Contact Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* GitHub Card */}
              <div
                data-testid="support-github-card"
                className="p-3.5 rounded-lg bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-[var(--fs-text-1)]">
                      Developer GitHub &amp; Repository
                    </div>
                    <div className="text-[11px] text-[var(--fs-text-3)]">
                      Star the repo, explore source code, or contribute
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded font-mono text-[10px] bg-[var(--fs-elevated)] text-[var(--fs-accent-text)] border border-[var(--fs-border)]">
                    @BayazidHabibSiddikee
                  </span>
                </div>

                <div className="p-2 rounded bg-[var(--fs-input)] border border-[var(--fs-border)] font-mono text-[11px] text-[var(--fs-text-2)] truncate">
                  {AUTHOR_GITHUB_REPO_URL}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={AUTHOR_GITHUB_REPO_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="support-github-repo-link"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-medium bg-[var(--fs-accent)] hover:bg-[var(--fs-accent-hover)] text-white transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                    <span>Open GitHub Repo</span>
                  </a>
                  <a
                    href={AUTHOR_GITHUB_PROFILE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="support-github-profile-link"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-medium bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[var(--fs-text-1)] border border-[var(--fs-border)] transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                    <span>GitHub Profile</span>
                  </a>
                  <button
                    type="button"
                    data-testid="copy-github-url-btn"
                    onClick={() => handleCopyText('github', AUTHOR_GITHUB_REPO_URL)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded text-xs font-medium bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] text-[var(--fs-text-2)] border border-[var(--fs-border)] cursor-pointer transition-colors"
                  >
                    {copiedKey === 'github' ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[var(--fs-ok-text)]" />
                        <span>Copied!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy URL</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Email Card */}
              <div
                data-testid="support-email-card"
                className="p-3.5 rounded-lg bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-[var(--fs-text-1)]">
                      Direct Developer Email
                    </div>
                    <div className="text-[11px] text-[var(--fs-text-3)]">
                      Reach out anytime for coffee support, academic labs, or feedback
                    </div>
                  </div>
                  <Mail className="w-4 h-4 text-[var(--fs-accent-text)] shrink-0" />
                </div>

                <div className="p-2 rounded bg-[var(--fs-input)] border border-[var(--fs-border)] font-mono text-[11px] text-[var(--fs-text-1)] select-all truncate">
                  {AUTHOR_EMAIL}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={`mailto:${AUTHOR_EMAIL}?subject=${encodeURIComponent(
                      'MechaSim Support & Hot Winter Coffee'
                    )}`}
                    data-testid="support-email-mailto-link"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-medium bg-[var(--fs-accent)] hover:bg-[var(--fs-accent-hover)] text-white transition-colors"
                  >
                    <Mail className="w-3.5 h-3.5 shrink-0" />
                    <span>Send Email</span>
                  </a>
                  <button
                    type="button"
                    data-testid="copy-author-email-btn"
                    onClick={() => handleCopyText('email', AUTHOR_EMAIL)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded text-xs font-medium bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] text-[var(--fs-text-2)] border border-[var(--fs-border)] cursor-pointer transition-colors"
                  >
                    {copiedKey === 'email' ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[var(--fs-ok-text)]" />
                        <span>Copied Email!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>Copy Email</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>

            {/* Found a Bug? Contact Me Card */}
            <div
              data-testid="support-bug-report-card"
              className="p-3.5 rounded-lg bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] space-y-2.5"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <div className="p-1.5 rounded-md bg-rose-500/15 border border-rose-500/30 text-[var(--fs-err-text)] shrink-0 mt-0.5">
                    <Bug className="w-4 h-4" />
                  </div>
                  <div>
                    <h4 className="font-semibold text-[var(--fs-text-1)]">
                      Found Any Bug? Please Contact Me!
                    </h4>
                    <p className="text-[11px] text-[var(--fs-text-3)] mt-0.5 leading-relaxed">
                      If you encounter any bug, solver mismatch, UI glitch, or missing component, please contact me at{' '}
                      <span className="font-mono text-[var(--fs-text-1)]">{AUTHOR_EMAIL}</span> or open a GitHub issue at{' '}
                      <span className="font-mono text-[var(--fs-text-1)]">BayazidHabibSiddikee/Fluidsim-Linux</span>.
                    </p>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <a
                  href={`mailto:${AUTHOR_EMAIL}?subject=${encodeURIComponent(
                    'MechaSim Bug Report'
                  )}&body=${encodeURIComponent(
                    `Hi Bayazid,\n\nI found a bug in MechaSim:\n\n1. What happened:\n2. Steps to reproduce:\n3. Theme / View Mode: ${settings.uiTheme} (${circuitCount} circuits)\n`
                  )}`}
                  data-testid="report-bug-email-link"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-medium bg-rose-600 hover:bg-rose-500 text-white transition-colors"
                >
                  <Bug className="w-3.5 h-3.5 shrink-0" />
                  <span>Report Bug via Email</span>
                </a>
                <a
                  href={AUTHOR_GITHUB_ISSUES_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="report-bug-github-link"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded text-xs font-medium bg-[var(--fs-elevated)] hover:bg-[var(--fs-elevated-hover)] text-[var(--fs-text-1)] border border-[var(--fs-border)] transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  <span>Open GitHub Issue</span>
                </a>
                <button
                  type="button"
                  data-testid="copy-bug-template-btn"
                  onClick={() =>
                    handleCopyText(
                      'bug',
                      `MechaSim Bug Report\nContact: ${AUTHOR_EMAIL} | ${AUTHOR_GITHUB_ISSUES_URL}\nActive Theme: ${settings.uiTheme}\nWorkspace Circuits: ${circuitCount}, CAD Models: ${cadCount}\nDescription of bug: `
                    )
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded text-xs font-medium bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] text-[var(--fs-text-2)] border border-[var(--fs-border)] cursor-pointer transition-colors"
                >
                  {copiedKey === 'bug' ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[var(--fs-ok-text)]" />
                      <span>Diagnostic Template Copied!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>Copy Bug Report Template</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Cross-Platform App Icon & Windows / Linux / Apple Readiness */}
            <div
              data-testid="support-cross-platform-card"
              className="p-3.5 rounded-lg bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] space-y-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <MechaSimLogoIcon className="w-11 h-11 shrink-0 rounded-xl shadow-md" size={44} />
                  <div>
                    <div className="font-semibold text-[var(--fs-text-1)]">
                      MechaSim Application Icon &amp; Cross-Platform Readiness
                    </div>
                    <div className="text-[11px] text-[var(--fs-text-3)]">
                      Native icon assets &amp; standalone installation ready for Windows, Linux, and Apple (macOS &amp; iOS)
                    </div>
                  </div>
                </div>
                <PWAInstallButton />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
                <div className="p-2.5 rounded bg-[var(--fs-surface)] border border-[var(--fs-border)] space-y-1">
                  <div className="font-semibold text-[var(--fs-text-1)] flex items-center gap-1.5">
                    <Monitor className="w-3.5 h-3.5 text-[var(--fs-accent)]" />
                    <span>Windows Ready</span>
                  </div>
                  <div className="text-[var(--fs-text-3)]">
                    Includes <code className="font-mono">icons/robosim.ico</code>, <code className="font-mono">favicon.ico</code>, <code className="font-mono">run-windows.bat</code>, and Edge/Chrome Desktop PWA installer.
                  </div>
                </div>
                <div className="p-2.5 rounded bg-[var(--fs-surface)] border border-[var(--fs-border)] space-y-1">
                  <div className="font-semibold text-[var(--fs-text-1)] flex items-center gap-1.5">
                    <Terminal className="w-3.5 h-3.5 text-[var(--fs-ok-text)]" />
                    <span>Linux Ready</span>
                  </div>
                  <div className="text-[var(--fs-text-3)]">
                    Includes <code className="font-mono">icons/robosim.png</code>, <code className="font-mono">icons/robosim.svg</code>, <code className="font-mono">robosim.desktop</code>, and <code className="font-mono">./install.sh &amp;&amp; ./run.sh</code>.
                  </div>
                </div>
                <div className="p-2.5 rounded bg-[var(--fs-surface)] border border-[var(--fs-border)] space-y-1">
                  <div className="font-semibold text-[var(--fs-text-1)] flex items-center gap-1.5">
                    <Apple className="w-3.5 h-3.5 text-[var(--fs-text-1)]" />
                    <span>Apple Ready (macOS &amp; iOS)</span>
                  </div>
                  <div className="text-[var(--fs-text-3)]">
                    Includes <code className="font-mono">icons/robosim.icns</code>, <code className="font-mono">apple-touch-icon.png</code>, and <code className="font-mono">./run-macos.command</code>.
                  </div>
                </div>
              </div>
            </div>

            {/* Can MechaSim Surpass NI Multisim? Comparison Summary */}
            <div
              data-testid="support-multisim-comparison-card"
              className="p-3.5 rounded-lg bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] space-y-2"
            >
              <div className="flex items-center gap-2 font-semibold text-[var(--fs-text-1)]">
                <Sparkles className="w-4 h-4 text-[var(--fs-accent-text)] shrink-0" />
                <span>Can MechaSim Surpass NI Multisim?</span>
              </div>
              <p className="text-[11px] text-[var(--fs-text-2)] leading-relaxed">
                <strong>Where MechaSim already surpasses NI Multisim:</strong> Multisim is restricted to electronic circuits on Windows, whereas MechaSim unifies <strong>4 coupled engineering domains in real time</strong> — ISO 1219 Hydraulics &amp; Pneumatics, Electronics &amp; Digital Logic, an interactive 3D Digital Twin with live thermal/stress heat-maps, IEC 61131-3 PLC Ladder, and live C++ Arduino/ESP32 MCU execution driving LCD/OLED screens and physical USB hardware via Web Serial across Windows, Linux, and Apple.
              </p>
              <p className="text-[11px] text-[var(--fs-text-3)] leading-relaxed">
                <strong>Analog/RF SPICE, Monte Carlo &amp; Ultiboard PCB Now Included:</strong> MechaSim now also includes pure transistor-level analog/RF SPICE parameter sweeps (Bode magnitude/phase, S11/S21, VSWR, Ebers-Moll/Shichman-Hodges IV curve tracer &amp; SPICE3f5 <code className="font-mono">.cir</code> netlists), Monte Carlo statistical tolerance &amp; Cpk yield analysis, and Ultiboard 2-layer PCB auto-routing with RS-274X Gerber (<code className="font-mono">.GTL</code>/<code className="font-mono">.GBL</code>/<code className="font-mono">.DRL</code>) export.
              </p>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-[var(--fs-surface-alt)] border-t border-[var(--fs-border)] flex items-center justify-between shrink-0 text-xs">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onResetAllSettings}
              className="flex items-center gap-1.5 text-[var(--fs-text-3)] hover:text-rose-500 cursor-pointer transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset All Settings</span>
            </button>
            {tab !== 'support' && (
              <button
                type="button"
                data-testid="footer-support-user-btn"
                onClick={() => setTab('support')}
                className="flex items-center gap-1 text-amber-600 hover:text-amber-500 font-medium cursor-pointer transition-colors"
              >
                <Coffee className="w-3.5 h-3.5" />
                <span>Support User &amp; Report Bug</span>
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded font-medium bg-[var(--fs-accent)] hover:bg-[var(--fs-accent-hover)] text-white cursor-pointer transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};

const ToggleRow: React.FC<{
  title: string;
  subtitle: string;
  checked: boolean;
  onToggle: () => void;
}> = ({ title, subtitle, checked, onToggle }) => (
  <button
    type="button"
    onClick={onToggle}
    aria-pressed={checked}
    className="p-3 rounded-md bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] hover:bg-[var(--fs-elevated)] flex items-center justify-between gap-3 text-left cursor-pointer transition-colors"
  >
    <div className="min-w-0">
      <div className="font-medium text-[var(--fs-text-1)] truncate">{title}</div>
      <div className="text-[11px] text-[var(--fs-text-3)] truncate">{subtitle}</div>
    </div>
    <span
      className={`px-2 py-0.5 rounded font-mono text-[10.5px] font-semibold shrink-0 ${
        checked
          ? 'bg-emerald-600 text-white'
          : 'bg-[var(--fs-input)] text-[var(--fs-text-3)] border border-[var(--fs-border)]'
      }`}
    >
      {checked ? 'ON' : 'OFF'}
    </span>
  </button>
);
