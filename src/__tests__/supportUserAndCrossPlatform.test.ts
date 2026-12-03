import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  AUTHOR_EMAIL,
  AUTHOR_GITHUB_ISSUES_URL,
  AUTHOR_GITHUB_PROFILE_URL,
  AUTHOR_GITHUB_REPO_URL,
  SettingsModal,
} from '../components/SettingsModal';
import { RoboSimLogoIcon } from '../components/RoboSimLogoIcon';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { OriginStoryModal } from '../components/OriginStoryModal';
import { HelpModal } from '../components/HelpModal';
import { LearnBookModal } from '../components/LearnBookModal';
import { createDefaultWorkspaceSettings } from '../core/workspace/workspaceSettings';
import { createDefaultFluidSimProject } from '../core/filesystem/projectStore';

describe('Default White UI, Support User Settings Page & Windows/Linux/Apple Readiness', () => {
  it('defaults fresh workspace settings to White Paper ("white") UI theme', () => {
    const settings = createDefaultWorkspaceSettings();
    expect(settings.uiTheme).toBe('white');
  });

  it('renders Support User section inside Settings with hot winter coffee prompt, GitHub, email, and bug report contact', () => {
    const settings = createDefaultWorkspaceSettings();
    const project = createDefaultFluidSimProject();

    const html = renderToStaticMarkup(
      React.createElement(SettingsModal, {
        open: true,
        initialTab: 'support',
        settings,
        gridSize: 20,
        snapToGrid: true,
        showPinLabels: true,
        graphOpen: false,
        soundEnabled: true,
        project,
        onClose: () => {},
        onChangeUiTheme: () => {},
        onUpdateSettings: () => {},
        onGridSizeChange: () => {},
        onToggleSnapToGrid: () => {},
        onTogglePinLabels: () => {},
        onToggleGraph: () => {},
        onToggleSound: () => {},
        onSaveCircuitFile: () => {},
        onSaveToDiskHandle: () => {},
        onExportProjectPrj: () => {},
        onOpenAddonsManager: () => {},
        onCreateSnapshot: () => {},
        onResetAllSettings: () => {},
      })
    );

    expect(html).toContain('data-testid="settings-tab-support"');
    expect(html).toContain('data-testid="settings-support-user-section"');
    expect(html).toContain('Buy a Few Coffees in Hot Winter!');
    expect(html).toContain(AUTHOR_EMAIL);
    expect(html).toContain(AUTHOR_GITHUB_REPO_URL);
    expect(html).toContain(AUTHOR_GITHUB_PROFILE_URL);
    expect(html).toContain(AUTHOR_GITHUB_ISSUES_URL);
    expect(html).toContain('Found Any Bug? Please Contact Me!');
    expect(html).toContain('Windows Ready');
    expect(html).toContain('Linux Ready');
    expect(html).toContain('Apple Ready (macOS &amp; iOS)');
    expect(html).toContain('Can MechaSim Surpass NI Multisim?');
  });

  it('renders Support User section at the very bottom even when another Settings tab is selected', () => {
    const settings = createDefaultWorkspaceSettings();
    const project = createDefaultFluidSimProject();

    const html = renderToStaticMarkup(
      React.createElement(SettingsModal, {
        open: true,
        initialTab: 'ui',
        settings,
        gridSize: 20,
        snapToGrid: true,
        showPinLabels: true,
        graphOpen: false,
        soundEnabled: true,
        project,
        onClose: () => {},
        onChangeUiTheme: () => {},
        onUpdateSettings: () => {},
        onGridSizeChange: () => {},
        onToggleSnapToGrid: () => {},
        onTogglePinLabels: () => {},
        onToggleGraph: () => {},
        onToggleSound: () => {},
        onSaveCircuitFile: () => {},
        onSaveToDiskHandle: () => {},
        onExportProjectPrj: () => {},
        onOpenAddonsManager: () => {},
        onCreateSnapshot: () => {},
        onResetAllSettings: () => {},
      })
    );

    expect(html).toContain('data-testid="settings-support-user-section"');
    expect(html).toContain('data-testid="footer-support-user-btn"');
    expect(html).toContain(AUTHOR_EMAIL);
  });

  it('renders custom RoboSimLogoIcon SVG with mechatronic gear, PCB traces, actuator & waveform and PWAInstallButton cleanly', () => {
    const svgHtml = renderToStaticMarkup(React.createElement(RoboSimLogoIcon, { size: 32 }));
    expect(svgHtml).toContain('data-testid="robosim-app-icon"');
    expect(svgHtml).toContain('MechaSim Application Icon');
    expect(svgHtml).toContain('viewBox="0 0 512 512"');
    expect(svgHtml).toContain('rx="112"');

    const pwaHtml = renderToStaticMarkup(React.createElement(PWAInstallButton));
    expect(pwaHtml).toContain('data-testid="pwa-install-btn"');
    expect(pwaHtml).toContain('Install for Windows, Linux &amp; Apple');
  });

  it('exports vector SVG and CSV graphs for Oscilloscope, Pressure/Flow Telemetry, Displacement-Step, SPICE Sweeps, and Monte Carlo', async () => {
    const {
      buildDisplacementStepSvg,
      buildMonteCarloCsv,
      buildMultiChannelScopeCsv,
      buildOscilloscopeSvg,
      buildSpiceSweepCsv,
      buildTelemetryPressureFlowSvg,
    } = await import('../utils/graphExport');
    const {
      createDefaultMonteCarloConfig,
      createDefaultSpiceSweepConfig,
      runMonteCarloAnalysis,
      runSpiceParameterSweep,
    } = await import('../engine/spiceSweepAndMonteCarlo');

    const sampleFrames = [
      { t: 0.0, values: { ch1: 0, ch2: 24 } },
      { t: 0.1, values: { ch1: 12, ch2: 18 } },
      { t: 0.2, values: { ch1: 24, ch2: 6 } },
    ];
    const channels = [
      {
        slotName: 'CH1',
        channelId: 'ch1',
        label: 'Solenoid Y1 Voltage',
        unit: 'V',
        color: '#22c55e',
      },
      {
        slotName: 'CH2',
        channelId: 'ch2',
        label: 'Cap Voltage',
        unit: 'V',
        color: '#38bdf8',
      },
    ];

    const scopeSvg = buildOscilloscopeSvg({
      title: 'MechaSim Oscilloscope Capture',
      layoutMode: 'overlay',
      frames: sampleFrames,
      channels,
    });
    expect(scopeSvg).toContain('<svg');
    expect(scopeSvg).toContain('Solenoid Y1 Voltage');
    expect(scopeSvg).toContain('<polyline');

    const scopeCsv = buildMultiChannelScopeCsv(sampleFrames, channels);
    expect(scopeCsv).toContain('time_s,"CH1 Solenoid Y1 Voltage (V)","CH2 Cap Voltage (V)"');

    const telemetrySvg = buildTelemetryPressureFlowSvg(
      'Cylinder A1',
      [
        { t: 0, pressure: 10, pressureB: 2, flow: 5 },
        { t: 0.5, pressure: 65, pressureB: 8, flow: 28 },
      ],
      true
    );
    expect(telemetrySvg).toContain('<svg');
    expect(telemetrySvg).toContain('Cylinder A1');

    const dispSvg = buildDisplacementStepSvg(
      [
        { t: 0, cyl_1: 0, sol_1: 0 },
        { t: 0.5, cyl_1: 100, sol_1: 1 },
      ],
      [{ key: 'cyl_1', label: 'A1 Stroke', color: '#38bdf8' }],
      [{ key: 'sol_1', label: 'Coil Y1', color: '#f59e0b' }]
    );
    expect(dispSvg).toContain('<svg');
    expect(dispSvg).toContain('A1 Stroke');
    expect(dispSvg).toContain('Coil Y1');

    const spiceRes = runSpiceParameterSweep([], [], createDefaultSpiceSweepConfig());
    const spiceCsv = buildSpiceSweepCsv(spiceRes);
    expect(spiceCsv).toContain('trace_id,trace_label');
    expect(spiceCsv).toContain('S11_dB,S21_dB');

    const mcRes = runMonteCarloAnalysis([], [], createDefaultMonteCarloConfig());
    const mcCsv = buildMonteCarloCsv(mcRes);
    expect(mcCsv).toContain('# MechaSim Monte Carlo Statistical Tolerance & Yield Report');
    expect(mcCsv).toContain('x_value,nominal_y,mean_y,min_y,max_y');
  });

  it('renders MechaSim and From Simulation To Creation branding across Origin Story, Help, and Handbook modals', () => {
    const storyHtml = renderToStaticMarkup(
      React.createElement(OriginStoryModal, { open: true, onClose: () => {} })
    );
    expect(storyHtml).toContain('Origin Story — Why MechaSim Was Built');
    expect(storyHtml).toContain('From Simulation To Creation');
    expect(storyHtml).not.toContain('FluidSim Studio');

    const helpHtml = renderToStaticMarkup(
      React.createElement(HelpModal, { open: true, onClose: () => {} })
    );
    expect(helpHtml).toContain('MechaSim — From Simulation To Creation');
    expect(helpHtml).not.toContain('RoboSim');

    const handbookHtml = renderToStaticMarkup(
      React.createElement(LearnBookModal, {
        open: true,
        onClose: () => {},
        onLoadPreset: () => {},
      })
    );
    expect(handbookHtml).toContain('MechaSim Handbook — From Simulation To Creation');
    expect(handbookHtml).not.toContain('RoboSim');
  });
});


