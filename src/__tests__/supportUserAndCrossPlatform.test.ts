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
    expect(html).toContain('Can RoboSim Surpass NI Multisim?');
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

  it('renders custom RoboSimLogoIcon SVG and PWAInstallButton cleanly', () => {
    const svgHtml = renderToStaticMarkup(React.createElement(RoboSimLogoIcon, { size: 32 }));
    expect(svgHtml).toContain('data-testid="robosim-app-icon"');
    expect(svgHtml).toContain('RoboSim Application Icon');

    const pwaHtml = renderToStaticMarkup(React.createElement(PWAInstallButton));
    expect(pwaHtml).toContain('data-testid="pwa-install-btn"');
    expect(pwaHtml).toContain('Install for Windows, Linux &amp; Apple');
  });
});
