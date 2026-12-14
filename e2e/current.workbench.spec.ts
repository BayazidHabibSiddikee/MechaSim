import { expect, test } from '@playwright/test';
import * as THREE from 'three';
import { serializeCtFile } from '../src/core/filesystem/ctFormat';
import type { CircuitComponent, CircuitData } from '../src/types/circuit';
import { CAMERA_PRESETS, computeSchematicCenter } from '../src/components/digitalTwin/DigitalTwinView';
import { schematicToWorldXZ } from '../src/components/digitalTwin/componentBuilders';
import { CIRCUIT_PRESETS, PNEUMATIC_CONTROL_PRESET_IDS } from '../src/presets/circuits';

const component = (id: string, type: string, x: number, properties: CircuitComponent['properties'] = {}): CircuitComponent => ({
  id, type, name: id, x, y: 160, width: 80, height: 60, rotation: 0, properties,
});

test('fresh workspace opens with a clean unselected design', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Inspector' })).toBeVisible();
  await expect(page.getByText(/Click any component or wire on the canvas to view live readings/)).toBeVisible();
  await expect(page.locator('[data-testid="component-name-label"]').filter({ hasText: /^Cylinder 1A$/ })).toHaveCount(1);
  await expect(page.locator('[data-testid="component-name-label"]').filter({ hasText: /^Double-Acting Cylinder 1A$/ })).toHaveCount(0);
});

test('an unselected startup lets users select and edit parts normally', async ({ page }) => {
  await page.goto('/');
  const cylinder = page.getByTestId('canvas-component-p1_cyl');
  await expect(cylinder).toBeVisible();
  await cylinder.click();
  await page.keyboard.press('r');
  await expect(page.getByText(/Rotated component 90° CW/i)).toBeVisible();
});

test('fresh workspace opens one design and leaves the example labs available on demand', async ({ page }) => {
  await page.goto('/');
  const tabs = page.getByRole('tablist', { name: 'Open circuits' }).getByRole('tab');
  await expect(tabs).toHaveCount(1);
  await page.getByRole('button', { name: 'Examples' }).click();
  await page.getByTestId('open-all-pneu-labs-btn').click();
  await expect(tabs).toHaveCount(8);
});

test('persists an imported circuit across a desktop-style relaunch', async ({ page }) => {
  const circuit: CircuitData = {
    name: 'Desktop Persistence Reference',
    mode: 'electrical',
    components: [
      component('persisted_source', 'dc_supply', 120, { voltage: 12, running: true }),
      component('persisted_load', 'lamp', 340, { resistance: 24 }),
    ],
    connections: [
      { id: 'persisted_positive', from_component: 'persisted_source', from_port: '+', to_component: 'persisted_load', to_port: 'A', points: [] },
    ],
  };

  // Playwright gives each test a fresh browser context, so this exercises the real IndexedDB store.
  await page.goto('/');
  await page.waitForTimeout(1200);
  await page.locator('input[type="file"][multiple]').first().setInputFiles({
    name: 'desktop-persistence-reference.ct',
    mimeType: 'application/json',
    buffer: Buffer.from(serializeCtFile(circuit)),
  });
  await expect(page.getByTestId('canvas-component-persisted_source')).toBeVisible();
  await page.waitForTimeout(1500);

  await page.reload();
  await expect(page.getByTestId('canvas-component-persisted_source')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('canvas-component-persisted_load')).toBeVisible();
});

test('Run starts the ESP32-CAM preview and updates the connected simulated OLED live', async ({ page }) => {
  await page.context().grantPermissions(['camera']);
  await page.goto('/');
  await page.getByRole('button', { name: 'Examples' }).click();
  await page.getByRole('button', { name: /ESP32-CAM Live Camera View on SSD1306 OLED/ }).click();

  await expect(page.getByTestId('canvas-component-cam_mcu')).toBeVisible();
  await page.getByRole('button', { name: /^Run$/ }).click();
  await expect(page.getByTestId('oled-live-camera-frame')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('oled-live-camera-frame')).toHaveAttribute('href', /^data:image\/png/);
});

test('minimum desktop width keeps the design, main controls, and SPICE action in view', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('combobox', { name: 'Simulation mode' }).selectOption('electrical');
  await page.setViewportSize({ width: 1024, height: 680 });
  const canvas = page.getByTestId('circuit-canvas');
  await expect(canvas).toBeVisible();
  const canvasBox = await canvas.boundingBox();
  const headerBox = await page.getByTestId('header-compact-toolbar').boundingBox();
  const spiceToolbarBox = await page.getByTestId('spice-analysis-toolbar').boundingBox();
  const spiceRunBox = await page.getByTestId('toolbar-run-spice-btn').boundingBox();
  if (!canvasBox || !headerBox || !spiceToolbarBox || !spiceRunBox) {
    throw new Error('A primary workbench control has no visible layout box at 1024×680');
  }
  await expect.poll(async () => {
    const currentCanvasBox = await canvas.boundingBox();
    const bounds = await page.locator('[data-testid^="canvas-component-"]').evaluateAll((elements) =>
      elements.map((element) => {
        const rect = element.getBoundingClientRect();
        return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
      })
    );
    return Boolean(currentCanvasBox && bounds.length > 0 && bounds.every((rect) =>
      rect.left >= currentCanvasBox.x - 2 && rect.top >= currentCanvasBox.y - 2 &&
      rect.right <= currentCanvasBox.x + currentCanvasBox.width + 2 &&
      rect.bottom <= currentCanvasBox.y + currentCanvasBox.height + 2
    ));
  }, { timeout: 5000 }).toBe(true);
  expect(headerBox.x + headerBox.width).toBeLessThanOrEqual(1024);
  expect(spiceRunBox.x).toBeGreaterThanOrEqual(spiceToolbarBox.x);
  expect(spiceRunBox.x + spiceRunBox.width).toBeLessThanOrEqual(spiceToolbarBox.x + spiceToolbarBox.width);
  const unnamedButtons = await page.locator('button:visible').evaluateAll((buttons) =>
    buttons.filter((button) => {
      const label = button.getAttribute('aria-label') || button.getAttribute('title') || button.textContent || '';
      return label.trim().length === 0;
    }).map((button) => button.outerHTML.slice(0, 160))
  );
  expect(unnamedButtons).toEqual([]);
  const componentBounds = await page.locator('[data-testid^="canvas-component-"]').evaluateAll((elements) =>
    elements.map((element) => {
      const rect = element.getBoundingClientRect();
      return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom };
    })
  );
  expect(componentBounds.length).toBeGreaterThan(0);
  for (const bounds of componentBounds) {
    expect(bounds.left).toBeGreaterThanOrEqual(canvasBox.x - 2);
    expect(bounds.top).toBeGreaterThanOrEqual(canvasBox.y - 2);
    expect(bounds.right).toBeLessThanOrEqual(canvasBox.x + canvasBox.width + 2);
    expect(bounds.bottom).toBeLessThanOrEqual(canvasBox.y + canvasBox.height + 2);
  }
});

async function click3dComponent(page: import('@playwright/test').Page, componentToClick: CircuitComponent) {
  const canvas = page.getByTestId('digital-twin-canvas');
  // 3D is code-split and initializes WebGL after the view is opened; allow its real startup time.
  await expect(canvas).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(1800);
  const box = await canvas.boundingBox();
  if (!box) throw new Error('3D canvas has no bounding box');
  const cameraDistanceScale = Number(await canvas.getAttribute('data-camera-distance-scale') ?? '1');
  const preset = CIRCUIT_PRESETS.find((entry) => entry.id === PNEUMATIC_CONTROL_PRESET_IDS[0]);
  if (!preset) throw new Error('Missing default pneumatic preset');
  const center = computeSchematicCenter(preset.data.components);
  const world = schematicToWorldXZ(componentToClick, center.centerX, center.centerY);
  const camera = new THREE.PerspectiveCamera(42, box.width / box.height, 0.1, 120);
  const [targetX, targetY, targetZ] = CAMERA_PRESETS.iso.target;
  camera.position.set(
    targetX + (CAMERA_PRESETS.iso.pos[0] - targetX) * cameraDistanceScale,
    targetY + (CAMERA_PRESETS.iso.pos[1] - targetY) * cameraDistanceScale,
    targetZ + (CAMERA_PRESETS.iso.pos[2] - targetZ) * cameraDistanceScale,
  );
  camera.lookAt(...CAMERA_PRESETS.iso.target);
  camera.updateMatrixWorld();
  const projected = new THREE.Vector3(world.x, 0.34, world.z).project(camera);
  await page.mouse.click(
    box.x + ((projected.x + 1) / 2) * box.width,
    box.y + ((1 - projected.y) / 2) * box.height
  );
}

test('a grounded series loop shows the same current on every wire', async ({ page }) => {
  const circuit: CircuitData = {
    name: 'Grounded Current Reference',
    mode: 'electrical',
    components: [
      component('source', 'dc_supply', 80, { voltage: 24, running: true }),
      component('load', 'lamp', 280, { resistance: 48 }),
      component('ground', 'ground', 480),
    ],
    connections: [
      { id: 'positive', from_component: 'source', from_port: '+', to_component: 'load', to_port: 'A', points: [] },
      { id: 'load_return', from_component: 'load', from_port: 'K', to_component: 'ground', to_port: 'G', points: [] },
      { id: 'source_return', from_component: 'source', from_port: '-', to_component: 'ground', to_port: 'G', points: [] },
    ],
  };

  await page.goto('/');
  await page.locator('input[type="file"][multiple]').first().setInputFiles({
    name: 'grounded-current-reference.ct',
    mimeType: 'application/json',
    buffer: Buffer.from(serializeCtFile(circuit)),
  });
  await expect(page.getByTestId('canvas-port-source-+')).toBeVisible();
  await page.getByRole('button', { name: /^Run$/ }).click();

  for (const id of ['positive', 'load_return', 'source_return']) {
    await expect(page.getByTestId(`wire-current-flow-badge-${id}`).locator('text')).toHaveText('0.50 A');
    await expect(page.getByTestId(`wire-current-dot-${id}`)).toBeVisible();
  }

  const returnDot = page.getByTestId('wire-current-dot-source_return');
  await expect(page.getByTestId('wire-current-dot-positive')).toHaveAttribute('data-current-direction', 'forward');
  await expect(returnDot).toHaveAttribute('data-current-direction', 'reverse');
  const travel = await returnDot.evaluate(element => {
    const dot = element as SVGGraphicsElement;
    const svg = dot.ownerSVGElement;
    const motion = dot.querySelector('animateMotion');
    if (!svg || !motion) throw new Error('Missing SVG motion path');
    const duration = Number.parseFloat(motion.getAttribute('dur') ?? '0');
    svg.setCurrentTime(duration * 0.2);
    const firstX = dot.getCTM()?.e;
    svg.setCurrentTime(duration * 0.8);
    const lastX = dot.getCTM()?.e;
    if (firstX === undefined || lastX === undefined) throw new Error('SVG motion transform unavailable');
    return { firstX, lastX };
  });
  expect(travel.firstX - travel.lastX).toBeGreaterThan(20);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(returnDot).toBeHidden();
  await expect(page.getByTestId('wire-current-flow-badge-source_return')).toBeVisible();

  await page.getByRole('button', { name: /^Pause$/ }).click();
  await expect(page.locator('[data-testid^="wire-current-dot-"]')).toHaveCount(0);
});

test('single-click Actuate changes the valve once and reports unsupported targets', async ({ page }) => {
  await page.goto('/');

  const actuate = page.getByTestId('tool-toggle-button');
  const valve = page.getByTestId('canvas-component-p1_v52');
  await expect(valve).toBeVisible();
  await expect(actuate).toHaveAttribute('aria-pressed', 'false');

  await page.keyboard.press('a');
  await expect(actuate).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('actuate-mode-hint')).toContainText('ACTUATE MODE');

  await valve.click();
  await expect(page.locator('footer')).toContainText(/5\/2 Manual Valve \(1V1\) → ACTUATED/);
  await expect(page.getByRole('button', { name: /Actuated — Click to Release/ })).toBeVisible();

  await page.getByTestId('tool-select-button').click();
  await expect(actuate).toHaveAttribute('aria-pressed', 'false');
  await page.keyboard.press('a');
  await expect(actuate).toHaveAttribute('aria-pressed', 'true');

  await valve.click();
  await expect(page.locator('footer')).toContainText(/5\/2 Manual Valve \(1V1\) → NEUTRAL/);
  await expect(page.getByRole('button', { name: /Neutral — Click to Actuate/ })).toBeVisible();

  await page.getByRole('button', { name: /^Run$/ }).click();
  await page.keyboard.press('a');
  await expect(actuate).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('actuate-mode-hint')).toBeVisible();
  await valve.click();
  await expect(page.locator('footer')).toContainText(/5\/2 Manual Valve \(1V1\) → ACTUATED/);

  await page.getByTestId('canvas-component-p1_cyl').click();
  await expect(page.locator('footer')).toContainText(/Double-Acting Cylinder 1A cannot be manually actuated/);
});

test('Actuate remains active and works in split view', async ({ page }) => {
  const preset = CIRCUIT_PRESETS.find((entry) => entry.id === PNEUMATIC_CONTROL_PRESET_IDS[0]);
  if (!preset) throw new Error('Missing default pneumatic preset');
  await page.goto('/');
  const actuate = page.getByTestId('tool-toggle-button');
  await actuate.click();
  await expect(actuate).toHaveAttribute('aria-pressed', 'true');

  const split = page.getByRole('group', { name: 'Workspace Views' }).getByRole('button', { name: 'Split', exact: true });
  await split.click();
  await expect(split).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('digital-twin-canvas')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByTestId('canvas-component-p1_v52')).toBeVisible();
  await expect(actuate).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('canvas-component-p1_v52').click();
  await expect(page.locator('footer')).toContainText(/5\/2 Manual Valve \(1V1\) → ACTUATED/);
  const valve = preset?.data.components.find((entry) => entry.id === 'p1_v52');
  if (!valve) throw new Error('Missing default pneumatic valve');
  await click3dComponent(page, valve);
  await expect(page.locator('footer')).toContainText(/5\/2 Manual Valve \(1V1\) → NEUTRAL/);
});

test('single-click Actuate works on a 3D component without opening SPICE traces', async ({ page }) => {
  const presetId = PNEUMATIC_CONTROL_PRESET_IDS[0];
  const preset = CIRCUIT_PRESETS.find((entry) => entry.id === presetId);
  if (!preset) throw new Error(`Missing default pneumatic preset ${presetId}`);
  const valve = preset.data.components.find((entry) => entry.id === 'p1_v52');
  if (!valve) throw new Error('Missing default pneumatic valve');

  await page.goto('/');
  const toggle = page.getByTestId('tool-toggle-button');
  await toggle.click();
  await page.getByRole('group', { name: 'Workspace Views' }).getByRole('button', { name: '3D', exact: true }).click();
  await click3dComponent(page, valve);
  await expect(page.locator('footer')).toContainText(/5\/2 Manual Valve \(1V1\) → ACTUATED/);
  await expect(page.getByTestId('waveform-probe-toggle-btn')).toHaveCount(0);
});

test('Wire tool starts a route instead of probing the selected component or opening SPICE traces', async ({ page }) => {
  await page.goto('/');
  const wire = page.getByTestId('tool-wire-button');
  await wire.click();
  await expect(wire).toHaveAttribute('aria-pressed', 'true');

  await page.getByTestId('canvas-port-p1_v52-P').click();
  await expect(page.locator('[data-testid="actuate-mode-hint"]')).toHaveCount(0);
  await expect(page.getByText(/Routing from port P/)).toBeVisible();
  await expect(page.getByTestId('waveform-probe-toggle-btn')).toHaveCount(0);

  await page.keyboard.press('Escape');
  await expect(page.getByText(/Routing from port P/)).toHaveCount(0);
});

test('selecting an existing wire does not open SPICE analysis by default', async ({ page }) => {
  await page.goto('/');
  const wire = page.locator('[data-testid^="wire-hit-"]').first();
  await expect(wire).toBeVisible();
  await expect(page.getByTestId('spice-analysis-toolbar')).toHaveCount(0);
  const midpoint = await wire.evaluate((element) => {
    const path = element as SVGPathElement;
    const matrix = path.getScreenCTM();
    if (!matrix || path.getTotalLength() <= 0) throw new Error('Default wire has no visible path');
    const point = path.getPointAtLength(path.getTotalLength() / 2).matrixTransform(matrix);
    return { x: point.x, y: point.y };
  });
  await page.mouse.click(midpoint.x, midpoint.y);

  await expect(page.getByTestId('waveform-probe-window')).toHaveCount(0);
  await expect(page.getByTestId('spice-analysis-toolbar')).toHaveCount(0);
});
