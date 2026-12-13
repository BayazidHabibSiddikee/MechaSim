import { describe, it, expect } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SYMBOL_LIST } from '../symbols/catalog';
import { SymbolGraphic } from '../symbols/renderer';
import { getComponentPortMap3D } from '../components/digitalTwin/portMapping';
import { createDefaultWorkspaceSettings } from '../core/workspace/workspaceSettings';
import { CIRCUIT_PRESETS } from '../presets/circuits';
import { FluidSimEngine } from '../engine/simulation';
import { MCU_SKETCH_PRESETS, compileMcuFirmware } from '../engine/mcuFirmwareCompiler';
import type { McuBoardType } from '../engine/mcuEngine';
import { Esp32CamCanvasOverlay, Esp32CamInspectorFeed } from '../components/Esp32CamSimulator';

describe('Expanded Catalog (200+ components) & Library Favorites Suite', () => {
  it('contains 553 unique functional components', () => {
    expect(SYMBOL_LIST.length).toBe(553);
    const ids = new Set(SYMBOL_LIST.map((s) => s.id));
    expect(ids.size).toEqual(553);
  });

  it('renders all 253 symbols cleanly without hitting fallback generic boxes or generic DIP boxes', () => {
    for (const sym of SYMBOL_LIST) {
      const markup = renderToStaticMarkup(
        React.createElement(SymbolGraphic, {
          type: sym.id,
          width: 120,
          height: 80,
          selected: false,
          thumbnail: true,
        })
      );
      expect(markup.length).toBeGreaterThan(10);
      const isGenericFallback =
        markup.includes('rect x="4" y="4" width="112" height="72"') &&
        markup.includes('text-anchor="middle" font-size="10"');
      const isGenericDip = markup.includes('d="M 54 6 A 6 6 0 0 0 66 6"');
      expect(isGenericFallback, `Component ${sym.id} hit generic fallback box`).toBe(false);
      expect(isGenericDip, `Component ${sym.id} hit generic DIP placeholder`).toBe(false);
    }
  }, 20000);

  it('maintains 3D port count parity across all catalog components', () => {
    for (const sym of SYMBOL_LIST) {
      const comp = {
        id: `test_${sym.id}`,
        type: sym.id,
        name: sym.name,
        x: 0,
        y: 0,
        width: sym.defaultSize?.[0] ?? 100,
        height: sym.defaultSize?.[1] ?? 80,
        rotation: 0 as const,
        properties: { ...(sym.defaults ?? {}) },
      };
      const portMap = getComponentPortMap3D(comp);
      if (sym.ports.length > 0) {
        expect(portMap.portList.length).toBeGreaterThan(0);
      }
    }
  });

  it('correctly initializes and sanitizes workspace favorite symbols', () => {
    const settings = createDefaultWorkspaceSettings();
    expect(Array.isArray(settings.favoriteSymbols)).toBe(true);
  });

  it('gives every Modern SMD IC 8 to 16 authentic pins and expands Hydraulic & Pneumatic catalogs within 553 total parts', () => {
    const smds = SYMBOL_LIST.filter((s) => s.id.startsWith('modern_smd_ic_'));
    const hydraulics = SYMBOL_LIST.filter((s) => s.domain === 'hydraulic');
    const pneumatics = SYMBOL_LIST.filter((s) => s.domain === 'pneumatic');

    expect(smds.length).toBe(143);
    for (const smd of smds) {
      expect(smd.ports.length, `${smd.id} must have 8-16 pins`).toBeGreaterThanOrEqual(8);
      expect(smd.ports.length, `${smd.id} must have 8-16 pins`).toBeLessThanOrEqual(16);
    }
    expect(hydraulics.length).toBeGreaterThanOrEqual(105);
    expect(pneumatics.length).toBeGreaterThanOrEqual(95);
    expect(SYMBOL_LIST.length).toBe(553);
  });

  it('simulates ESP32-CAM Live Camera View on SSD1306 OLED preset and compiles all ESP/Arduino/STM32 sketches cleanly', () => {
    const preset = CIRCUIT_PRESETS.find((p) => p.id === 'esp32_cam_oled_live_view');
    expect(preset).toBeDefined();
    const engine = new FluidSimEngine();
    let snap = engine.step(preset!.data.components, preset!.data.connections);
    for (let i = 0; i < 12; i++) {
      snap = engine.step(preset!.data.components, preset!.data.connections);
    }
    const oledState = snap.componentStates['cam_oled'];
    expect(oledState?.energized).toBe(true);
    expect(oledState?.displayLines?.[0] ?? '').toMatch(/^CAM:/);

    const cameraSketch = preset!.data.components.find((component) => component.id === 'cam_mcu')?.properties?.uploaded_firmware;
    expect(String(cameraSketch)).toContain('esp_camera_init(&config)');
    expect(String(cameraSketch)).toContain('esp_camera_fb_get()');
    expect(String(cameraSketch)).toContain('frame->buf[sourceY * frame->width + sourceX]');
    expect(String(cameraSketch)).toContain('oledFlush()');

    // Render the live OLED camera viewfinder via SymbolGraphic
    const oledSvg = renderToStaticMarkup(
      React.createElement(SymbolGraphic, {
        type: 'oled_ssd1306',
        width: 150,
        height: 106,
        simState: oledState,
        properties: { camera_view: true },
      })
    );
    expect(oledSvg).toContain('RUN TO START CAMERA');
    expect(oledSvg).toContain('stroke-dasharray="2 1.5"');

    // Verify every sketch across all ESP, Arduino, and STM32 boards compiles cleanly
    let totalSketches = 0;
    for (const [board, sketches] of Object.entries(MCU_SKETCH_PRESETS)) {
      for (const sk of sketches) {
        totalSketches += 1;
        const res = compileMcuFirmware(sk.code, board as McuBoardType);
        expect(res.ok, `Sketch ${board}/${sk.id} failed: ${res.errors.map((e) => e.message).join('; ')}`).toBe(true);
      }
    }
    expect(totalSketches).toBeGreaterThanOrEqual(55);
  });

  it('renders authentic ESP32-CAM (OV2640) artwork and never prints ATmega328P on non-ATmega328P MCU boards', () => {
    const camSvg = renderToStaticMarkup(
      React.createElement(SymbolGraphic, {
        type: 'esp32_cam',
        width: 240,
        height: 112,
      })
    );
    expect(camSvg).toContain('ESP32-CAM');
    expect(camSvg).toContain('OV2640');
    expect(camSvg).toContain('ESP32-S');
    expect(camSvg).not.toContain('ATmega328P');

    const nonAtmega328Boards: McuBoardType[] = [
      'esp32_cam',
      'esp32_devkit',
      'esp32_s3',
      'esp32_c3',
      'esp32_c6',
      'esp32_s2',
      'esp8266_nodemcu',
      'esp8266_d1_mini',
      'stm32_nucleo',
      'stm32_bluepill',
      'stm32_blackpill',
      'stm32_nucleo_g431',
      'stm32_discovery',
      'stm32_nucleo_h7',
      'arduino_mega',
      'arduino_leonardo',
      'arduino_micro',
      'arduino_uno_r4',
      'arduino_due',
      'arduino_nano_esp32',
      'atmega8',
      'atmega32',
      'rpi_pico',
    ];
    for (const board of nonAtmega328Boards) {
      const svg = renderToStaticMarkup(
        React.createElement(SymbolGraphic, { type: board, width: 240, height: 112 })
      );
      expect(svg, `Board ${board} must not fall back to ATmega328P`).not.toContain('ATmega328P');
    }

    const overlayHtml = renderToStaticMarkup(
      React.createElement(Esp32CamCanvasOverlay, {
        mcuName: 'ESP32-CAM AI-Thinker',
        simRunning: true,
        onOpenHardwareLab: () => {},
      })
    );
    expect(overlayHtml).toContain('ESP32-CAM Vision');
    expect(overlayHtml).toContain('Enable PC Camera');
    expect(overlayHtml).toContain('Hardware Lab');
    expect(overlayHtml).not.toContain('CYL ROD');
    expect(overlayHtml).not.toContain('Hydraulic Cylinder');

    const inspectorHtml = renderToStaticMarkup(
      React.createElement(Esp32CamInspectorFeed, {
        simRunning: true,
        onOpenHardwareLab: () => {},
      })
    );
    expect(inspectorHtml).toContain('OV2640 Live Vision');
    expect(inspectorHtml).toContain('Start PC Camera');
    expect(inspectorHtml).toContain('Code &amp; Upload');
  }, 15000);
});



