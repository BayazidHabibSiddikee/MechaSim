import React, { useEffect, useState } from 'react';
import {
  Bug,
  Check,
  Clock,
  Coffee,
  Copy,
  Download,
  ExternalLink,
  Flame,
  FolderInput,
  HardDrive,
  LayoutPanelLeft,
  Mail,
  Palette,
  Puzzle,
  RotateCcw,
  Save,
  Settings,
  Smartphone,
  UtensilsCrossed,
  Wallet,
  X,
} from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton';
import { copyTextToClipboard } from '../utils/circuitShareLink';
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
  const [copiedContact, setCopiedContact] = useState<'email' | 'github' | 'solana' | 'evm' | null>(null);

  const handleCopyContact = (text: string, which: 'email' | 'github' | 'solana' | 'evm') => {
    void copyTextToClipboard(text);
    setCopiedContact(which);
    setTimeout(() => setCopiedContact((cur) => (cur === which ? null : cur)), 2000);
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
                      Choose between Dark Slate, White Paper, Skyblue Blueprint, Green Industrial, or Pink Quartz.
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

          {tab === 'support' && (
            <div className="space-y-5">
              {/* Warm Winter Coffee, Kacchi & Foods Appeal */}
              <div className="p-4 rounded-lg bg-[var(--fs-accent-soft)] border border-[var(--fs-accent-border)] space-y-3">
                <div className="flex items-center gap-2">
                  <Coffee className="w-4 h-4 text-[var(--fs-accent-text)] shrink-0" />
                  <h3 className="text-sm font-semibold text-[var(--fs-text-1)]">
                    Support FluidSim Studio — Buy Me a Few Coffees, Kacchi &amp; Foods in Hot Winter!
                  </h3>
                </div>
                <p className="text-xs text-[var(--fs-text-2)] leading-relaxed">
                  FluidSim Studio was built independently so engineers, students, and makers on{' '}
                  <strong>Linux, Windows, and Apple</strong> can simulate hydraulics, pneumatics, electronics, microcontrollers, and 3D digital twins openly without legacy OS lock-in. If this platform helped your study or workshop project and you really want to treat the developer, buying me a few coffees, a plate of <strong>Kacchi</strong>, or other foods in this hot winter helps keep updates, physics fixes, and new components flowing!
                </p>
                <div className="flex flex-wrap items-center gap-1.5">
                  {[
                    { icon: Coffee, label: 'Coffees in Hot Winter' },
                    { icon: UtensilsCrossed, label: 'Kacchi Biryani' },
                    { icon: UtensilsCrossed, label: 'Tehari / Bhuna Khichuri' },
                    { icon: UtensilsCrossed, label: 'Fuchka, Samosa & Cha' },
                  ].map((treat) => (
                    <span
                      key={treat.label}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] text-[11px] font-medium text-[var(--fs-text-1)]"
                    >
                      <treat.icon className="w-3 h-3 text-[var(--fs-accent-text)] shrink-0" />
                      <span>{treat.label}</span>
                    </span>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <a
                    href="https://github.com/BayazidHabibSiddikee/Fluidsim-Linux"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[var(--fs-accent)] hover:bg-[var(--fs-accent-hover)] text-white text-xs font-medium transition-colors"
                  >
                    <Coffee className="w-3.5 h-3.5" />
                    <span>Star &amp; Support on GitHub</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                  <a
                    href="mailto:bayazid11008@gmail.com?subject=Coffee%2C%20Kacchi%20%26%20Support%20for%20FluidSim%20Studio"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] text-[var(--fs-text-1)] text-xs font-medium transition-colors"
                  >
                    <Mail className="w-3.5 h-3.5 text-[var(--fs-accent-text)]" />
                    <span>Say Hi / Treat via Email</span>
                  </a>
                </div>
              </div>

              {/* Regional Support: Bangladesh bKash vs International Crypto Wallets */}
              <div className="space-y-3">
                {/* Bangladesh bKash */}
                <div className="p-3.5 rounded-md bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 font-semibold text-[var(--fs-text-1)]">
                      <Smartphone className="w-4 h-4 text-rose-500 shrink-0" />
                      <span>From Bangladesh (BD)? Pay via bKash</span>
                    </div>
                    <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-[var(--fs-input)] border border-[var(--fs-border)] text-[var(--fs-text-2)]">
                      BD ONLY · bKash
                    </span>
                  </div>
                  <p className="text-xs text-[var(--fs-text-2)] leading-relaxed">
                    If you are from <strong>Bangladesh (BD)</strong> and want to send coffee, Kacchi, or food support, you can pay him directly after taking his <strong>bKash number</strong> via email or GitHub.
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <a
                      href="mailto:bayazid11008@gmail.com?subject=Requesting%20bKash%20Number%20for%20FluidSim%20Studio%20Support"
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] text-[var(--fs-text-1)] text-[11px] font-medium transition-colors"
                    >
                      <Mail className="w-3 h-3 text-rose-500" />
                      <span>Ask for bKash Number via Email</span>
                    </a>
                  </div>
                </div>

                {/* International Crypto Wallets */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* Solana Wallet */}
                  <div className="p-3.5 rounded-md bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] space-y-2">
                    <div className="font-semibold text-[var(--fs-text-1)] flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5">
                        <Wallet className="w-3.5 h-3.5 text-violet-500 shrink-0" />
                        <span>Solana Network (SOL)</span>
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          handleCopyContact(
                            'CkWeEgUTzuBuL4ifkeSHr7c5y96y9jeaCQdxvebrGQDS',
                            'solana'
                          )
                        }
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[var(--fs-input)] border border-[var(--fs-border)] text-[10.5px] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] cursor-pointer shrink-0"
                      >
                        {copiedContact === 'solana' ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-500" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>Copy SOL</span>
                          </>
                        )}
                      </button>
                    </div>
                    <div className="font-mono text-[10.5px] text-[var(--fs-accent-text)] bg-[var(--fs-input)] border border-[var(--fs-border)] rounded px-2 py-1.5 break-all select-all">
                      CkWeEgUTzuBuL4ifkeSHr7c5y96y9jeaCQdxvebrGQDS
                    </div>
                    <p className="text-[11px] text-[var(--fs-text-3)]">
                      Use outside BD on <strong>Solana (SOL / SPL USDC / USDT)</strong>. Valid 44-char Base58 address.
                    </p>
                  </div>

                  {/* Ethereum / EVM Wallet */}
                  <div className="p-3.5 rounded-md bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] space-y-2">
                    <div className="font-semibold text-[var(--fs-text-1)] flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5">
                        <Wallet className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                        <span>Ethereum / EVM (0x)</span>
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          handleCopyContact(
                            '0x1Aeb51EeA471f6B7a826DE01e2c1381b8e618894',
                            'evm'
                          )
                        }
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[var(--fs-input)] border border-[var(--fs-border)] text-[10.5px] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] cursor-pointer shrink-0"
                      >
                        {copiedContact === 'evm' ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-500" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3" />
                            <span>Copy EVM</span>
                          </>
                        )}
                      </button>
                    </div>
                    <div className="font-mono text-[10.5px] text-[var(--fs-accent-text)] bg-[var(--fs-input)] border border-[var(--fs-border)] rounded px-2 py-1.5 break-all select-all">
                      0x1Aeb51EeA471f6B7a826DE01e2c1381b8e618894
                    </div>
                    <p className="text-[11px] text-[var(--fs-text-3)]">
                      Use outside BD on <strong>Ethereum, BSC, Polygon, Base, or Arbitrum</strong> (EIP-55 checksum verified).
                    </p>
                  </div>
                </div>
              </div>

              {/* Creator GitHub & Email + Bug Reports */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="p-3.5 rounded-md bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] space-y-2">
                  <div className="font-semibold text-[var(--fs-text-1)] flex items-center justify-between">
                    <span>GitHub Repository</span>
                    <button
                      type="button"
                      onClick={() =>
                        handleCopyContact(
                          'https://github.com/BayazidHabibSiddikee/Fluidsim-Linux',
                          'github'
                        )
                      }
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[var(--fs-input)] border border-[var(--fs-border)] text-[10.5px] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] cursor-pointer"
                    >
                      {copiedContact === 'github' ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-500" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>Copy URL</span>
                        </>
                      )}
                    </button>
                  </div>
                  <a
                    href="https://github.com/BayazidHabibSiddikee/Fluidsim-Linux"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block font-mono text-[11px] text-[var(--fs-accent-text)] hover:underline break-all"
                  >
                    github.com/BayazidHabibSiddikee/Fluidsim-Linux
                  </a>
                  <p className="text-[11px] text-[var(--fs-text-3)]">
                    Source code, desktop releases, roadmap, and issue tracker.
                  </p>
                </div>

                <div className="p-3.5 rounded-md bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] space-y-2">
                  <div className="font-semibold text-[var(--fs-text-1)] flex items-center justify-between">
                    <span>Developer Email</span>
                    <button
                      type="button"
                      onClick={() => handleCopyContact('bayazid11008@gmail.com', 'email')}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[var(--fs-input)] border border-[var(--fs-border)] text-[10.5px] text-[var(--fs-text-2)] hover:text-[var(--fs-text-1)] cursor-pointer"
                    >
                      {copiedContact === 'email' ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-500" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>Copy Email</span>
                        </>
                      )}
                    </button>
                  </div>
                  <a
                    href="mailto:bayazid11008@gmail.com"
                    className="block font-mono text-[11px] text-[var(--fs-accent-text)] hover:underline break-all"
                  >
                    bayazid11008@gmail.com
                  </a>
                  <p className="text-[11px] text-[var(--fs-text-3)]">
                    Direct contact for feedback, feature requests, or coffee support.
                  </p>
                </div>
              </div>

              {/* Bug Report Request */}
              <div className="p-3.5 rounded-md bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] space-y-2">
                <div className="flex items-center gap-2 font-semibold text-[var(--fs-text-1)]">
                  <Bug className="w-4 h-4 text-amber-500 shrink-0" />
                  <span>Found a Bug? Please Contact Me!</span>
                </div>
                <p className="text-xs text-[var(--fs-text-2)] leading-relaxed">
                  If you find any bug, unexpected solver reading, wiring glitch, or microcontroller quirk, please contact me by email at{' '}
                  <a
                    href="mailto:bayazid11008@gmail.com?subject=FluidSim%20Studio%20Bug%20Report"
                    className="font-mono text-[var(--fs-accent-text)] hover:underline"
                  >
                    bayazid11008@gmail.com
                  </a>{' '}
                  or open a bug report on GitHub so I can investigate and fix it promptly.
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <a
                    href="https://github.com/BayazidHabibSiddikee/Fluidsim-Linux/issues/new"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[var(--fs-border-strong)] bg-[var(--fs-surface)] hover:bg-[var(--fs-elevated)] text-[var(--fs-text-1)] text-xs font-medium transition-colors"
                  >
                    <Bug className="w-3.5 h-3.5 text-amber-500" />
                    <span>Report a Bug on GitHub</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>

              {/* Cross-Platform Windows, Linux & Apple Install Card */}
              <div className="p-3.5 rounded-md bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-0.5 min-w-0">
                  <div className="font-semibold text-[var(--fs-text-1)]">
                    Ready for Windows, Linux &amp; Apple (macOS / iOS)
                  </div>
                  <div className="text-[11px] text-[var(--fs-text-3)]">
                    Install directly as a standalone app or run locally via <span className="font-mono">run.sh</span>,{' '}
                    <span className="font-mono">scripts/start-windows.bat</span>, or{' '}
                    <span className="font-mono">scripts/start-macos.command</span>.
                  </div>
                </div>
                <PWAInstallButton />
              </div>
            </div>
          )}

          {/* Very Below Always-Visible Support User Bar inside Settings */}
          {tab !== 'support' && (
            <div className="pt-4 border-t border-[var(--fs-border)]">
              <div className="p-3 rounded-md bg-[var(--fs-surface-alt)] border border-[var(--fs-border)] flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <Coffee className="w-4 h-4 text-[var(--fs-accent-text)] shrink-0" />
                  <div className="min-w-0">
                    <div className="font-semibold text-[var(--fs-text-1)]">
                      Support User — Buy a few coffees, Kacchi &amp; foods in hot winter &amp; report bugs
                    </div>
                    <div className="text-[11px] text-[var(--fs-text-3)] truncate">
                      BD: bKash · Global: SOL / EVM · GitHub &amp; Email: bayazid11008@gmail.com
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setTab('support')}
                  className="px-3 py-1.5 rounded bg-[var(--fs-accent-soft)] border border-[var(--fs-accent-border)] text-[var(--fs-accent-text)] text-xs font-semibold hover:brightness-105 cursor-pointer whitespace-nowrap"
                >
                  Open Support User
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-[var(--fs-surface-alt)] border-t border-[var(--fs-border)] flex items-center justify-between shrink-0 text-xs">
          <button
            type="button"
            onClick={onResetAllSettings}
            className="flex items-center gap-1.5 text-[var(--fs-text-3)] hover:text-rose-400 cursor-pointer transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset All Settings</span>
          </button>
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
