import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createDefaultWorkspaceSettings } from '../core/workspace/workspaceSettings';
import { createDefaultFluidSimProject } from '../core/filesystem/projectStore';
import { OriginStoryModal } from '../components/OriginStoryModal';
import { SettingsModal } from '../components/SettingsModal';

describe('White UI Default, Origin Story Modal & Settings Support User Page', () => {
  it('defaults to the White Paper UI theme', () => {
    const defaults = createDefaultWorkspaceSettings();
    expect(defaults.uiTheme).toBe('white');
  });

  it('renders OriginStoryModal with only the engineering story and realistic software reflection', () => {
    const html = renderToStaticMarkup(
      React.createElement(OriginStoryModal, {
        open: true,
        onClose: () => {},
      })
    );

    expect(html).toContain('Origin Story');
    expect(html).toContain('Linux');
    expect(html).toContain('Microcontrollers');
    expect(html).toContain('3D');
    expect(html).toContain('mathematical functions');
    expect(html).toContain('what a real system can do');
    expect(html).not.toContain('Promo Studio');
    expect(html).not.toContain('Reddit Post');
  });

  it('renders Support User inside SettingsModal with winter coffee request, GitHub, email, and bug report invite', () => {
    const noop = () => {};
    const settings = createDefaultWorkspaceSettings();
    const project = createDefaultFluidSimProject();

    const defaultTabHtml = renderToStaticMarkup(
      React.createElement(SettingsModal, {
        open: true,
        initialTab: 'ui',
        settings,
        gridSize: 20,
        snapToGrid: true,
        graphOpen: false,
        soundEnabled: true,
        project,
        onClose: noop,
        onChangeUiTheme: noop,
        onUpdateSettings: noop,
        onGridSizeChange: noop,
        onToggleSnapToGrid: noop,
        onToggleGraph: noop,
        onToggleSound: noop,
        onSaveCircuitFile: noop,
        onSaveToDiskHandle: noop,
        onExportProjectPrj: noop,
        onOpenAddonsManager: noop,
        onCreateSnapshot: noop,
        onResetAllSettings: noop,
      })
    );

    expect(defaultTabHtml).toContain('Support User');
    expect(defaultTabHtml).toContain('Open Support User');

    const supportTabHtml = renderToStaticMarkup(
      React.createElement(SettingsModal, {
        open: true,
        initialTab: 'support',
        settings,
        gridSize: 20,
        snapToGrid: true,
        graphOpen: false,
        soundEnabled: true,
        project,
        onClose: noop,
        onChangeUiTheme: noop,
        onUpdateSettings: noop,
        onGridSizeChange: noop,
        onToggleSnapToGrid: noop,
        onToggleGraph: noop,
        onToggleSound: noop,
        onSaveCircuitFile: noop,
        onSaveToDiskHandle: noop,
        onExportProjectPrj: noop,
        onOpenAddonsManager: noop,
        onCreateSnapshot: noop,
        onResetAllSettings: noop,
      })
    );

    expect(supportTabHtml).toContain('Coffees, Kacchi &amp; Foods in Hot Winter');
    expect(supportTabHtml).toContain('Kacchi Biryani');
    expect(supportTabHtml).toContain('bKash');
    expect(supportTabHtml).toContain('CkWeEgUTzuBuL4ifkeSHr7c5y96y9jeaCQdxvebrGQDS');
    expect(supportTabHtml).toContain('0x1Aeb51EeA471f6B7a826DE01e2c1381b8e618894');
    expect(supportTabHtml).not.toContain('0xIAeb5IEeA47lf6B7a826DE0le2cl38lb8e618894');
    expect(supportTabHtml).toContain('https://github.com/BayazidHabibSiddikee/Fluidsim-Linux');
    expect(supportTabHtml).toContain('bayazid11008@gmail.com');
    expect(supportTabHtml).toContain('Found a Bug? Please Contact Me!');
    expect(supportTabHtml).toContain('Windows, Linux &amp; Apple');
  });
});
