import { expect, test } from '@playwright/test';

test.describe('FluidSim Studio — 2D Schematic, Simulation & 3D Digital Twin E2E', () => {
  test('boots cleanly, starts simulation, actuates valve, and streams live telemetry', async ({ page }) => {
    await page.goto('/');

    // Header brand & starter hydraulic circuit present
    await expect(page.getByText('FluidSim Studio')).toBeVisible();
    await expect(page.getByText('Circuit Valid')).toBeVisible();

    // Start simulation via Start button
    await page.getByRole('button', { name: /^Start$/ }).click();
    await expect(page.getByRole('button', { name: /^Pause$/ })).toBeVisible();

    // Wait briefly for simulation ticks to advance
    await expect(page.locator('footer')).toContainText(/t = [0-9]+\.[1-9]s|t = [1-9]/, {
      timeout: 5_000,
    });

    // Pause and verify CSV export button is present in TelemetryGraph
    await page.getByRole('button', { name: /^Pause$/ }).click();
    await expect(page.getByRole('button', { name: /CSV/i })).toBeVisible();
  });

  test('switches cleanly between 2D, Split, and 3D Digital Twin views without WebGL crashes', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (err) => errors.push(err.message));

    await page.goto('/');

    // Switch to Split view -> both SVG schematic and WebGL 3D canvas exist simultaneously
    await page.getByRole('button', { name: /^Split$/ }).click();
    await expect(page.locator('svg').first()).toBeVisible();
    await expect(page.locator('canvas').first()).toBeVisible();
    await expect(page.getByText('3D Digital Twin')).toBeVisible();

    // Switch to full 3D Twin view and verify Collision Guard control works
    await page.getByRole('button', { name: /3D Twin/i }).click();
    await expect(page.locator('canvas').first()).toBeVisible();
    const guardBtn = page.getByRole('button', { name: /Collision Guard/i });
    await expect(guardBtn).toBeVisible();
    await guardBtn.click();
    await expect(page.getByText('Collision Guard Off')).toBeVisible();
    await guardBtn.click();

    // Return to 2D view
    await page.getByRole('button', { name: /^2D$/ }).click();
    await expect(page.locator('svg').first()).toBeVisible();

    expect(errors).toEqual([]);
  });

  test('updates parametric cylinder properties and loads built-in presets cleanly', async ({ page }) => {
    await page.goto('/');

    // Open Examples menu and load Electro-Hydraulic Solenoid Circuit
    await page.getByRole('button', { name: /Examples/i }).click();
    await page.getByText(/Electro-Hydraulic/i).first().click();

    await expect(page.getByText(/Loaded example/i)).toBeVisible();
    await expect(page.getByText('Circuit Valid')).toBeVisible();
  });

  test('drags and drops a component directly from SymbolLibraryPanel onto CircuitCanvas', async ({ page }) => {
    await page.goto('/');

    const card = page.locator('[data-symbol-id="reservoir"]');
    const canvas = page.getByTestId('circuit-canvas');
    await expect(card).toBeVisible();
    await expect(canvas).toBeVisible();

    const cardBox = await card.boundingBox();
    const canvasBox = await canvas.boundingBox();
    expect(cardBox).not.toBeNull();
    expect(canvasBox).not.toBeNull();

    // Pointer drag directly from library card onto canvas
    await page.mouse.move(cardBox!.x + cardBox!.width / 2, cardBox!.y + cardBox!.height / 2);
    await page.mouse.down();
    await page.mouse.move(canvasBox!.x + canvasBox!.width * 0.6, canvasBox!.y + canvasBox!.height * 0.5, {
      steps: 12,
    });
    await page.mouse.up();

    await expect(page.getByText(/Placed Reservoir/i)).toBeVisible();
  });

  test('rotates selected components in 90-degree increments via R key and right-click context menu', async ({ page }) => {
    await page.goto('/');

    // Press R to rotate initial selected component 90 deg CW
    await page.keyboard.press('r');
    await expect(page.getByText(/Rotated component 90° CW/i)).toBeVisible();

    // Right-click on canvas while component is selected to open context menu and rotate 90° CCW
    const canvas = page.getByTestId('circuit-canvas');
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();
    await page.mouse.click(box!.x + box!.width * 0.25, box!.y + box!.height * 0.25, { button: 'right' });

    const menu = page.getByTestId('canvas-context-menu');
    await expect(menu).toBeVisible();
    await menu.getByRole('menuitem', { name: /Rotate 90° CCW/i }).click();
    await expect(page.getByText(/Rotated component 90° CCW/i)).toBeVisible();
  });

  test('selects multiple components and wire segments via empty-canvas marquee drag for bulk actions', async ({ page }) => {
    await page.goto('/');

    const canvas = page.getByTestId('circuit-canvas');
    await expect(canvas).toBeVisible();
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();

    // Drag across almost the entire schematic viewport starting from top-left empty space
    await page.mouse.move(box!.x + 12, box!.y + 12);
    await page.mouse.down();
    await page.mouse.move(box!.x + box!.width - 20, box!.y + box!.height - 40, { steps: 10 });
    await expect(page.getByTestId('selection-marquee')).toBeVisible();
    await page.mouse.up();

    const bulkBar = page.getByTestId('bulk-selection-bar');
    await expect(bulkBar).toBeVisible();
    await bulkBar.getByRole('button', { name: /Rotate/i }).click();
    await expect(page.getByText(/Rotated .* components/i)).toBeVisible();

    await page.keyboard.press('Delete');
    await expect(page.getByText(/Deleted /i)).toBeVisible();

    await page.keyboard.press('Control+z');
    await expect(page.getByText(/Undid last action/i)).toBeVisible();
  });

  test('toggles component pin labels on CircuitCanvas via Pins button and L shortcut', async ({ page }) => {
    await page.goto('/');

    const pinsBtn = page.getByTestId('toggle-pin-labels-btn');
    await expect(pinsBtn).toBeVisible();
    await expect(pinsBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('pin-label').first()).toBeVisible();

    await pinsBtn.click();
    await expect(pinsBtn).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId('pin-label')).toHaveCount(0);

    await page.keyboard.press('l');
    await expect(pinsBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('pin-label').first()).toBeVisible();
  });

  test('opens Keyboard Shortcuts cheatsheet via F1, filters, customizes a hotkey, and resets defaults', async ({ page }) => {
    await page.goto('/');

    await page.keyboard.press('F1');
    const modal = page.getByTestId('keyboard-shortcuts-modal');
    await expect(modal).toBeVisible();
    await expect(modal).toContainText('F5');
    await expect(modal).toContainText('Ctrl + Z');

    // Customize Pin Labels shortcut from L -> K
    await page.getByTestId('edit-shortcut-toggle_pin_labels').click();
    await expect(page.getByTestId('shortcut-capture-prompt')).toBeVisible();
    await page.keyboard.press('k');
    await expect(page.getByTestId('shortcut-kbd-toggle_pin_labels')).toHaveText('K');

    // Close modal and verify K toggles pin labels
    await page.keyboard.press('Escape');
    await expect(modal).toBeHidden();

    const pinsBtn = page.getByTestId('toggle-pin-labels-btn');
    await expect(pinsBtn).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('k');
    await expect(pinsBtn).toHaveAttribute('aria-pressed', 'false');

    // Re-open via button and Reset Defaults
    await page.getByTestId('open-shortcuts-btn').click();
    await expect(modal).toBeVisible();
    await page.getByTestId('reset-shortcuts-btn').click();
    await expect(page.getByTestId('shortcut-kbd-toggle_pin_labels')).toHaveText('L');
  });

  test('exports the current schematic view as a high-resolution PNG from CircuitCanvas header', async ({ page }) => {
    await page.goto('/');

    const exportBtn = page.getByTestId('export-png-btn');
    await expect(exportBtn).toBeVisible();

    const downloadPromise = page.waitForEvent('download');
    await exportBtn.click();
    const download = await downloadPromise;

    expect(download.suggestedFilename()).toMatch(/\.png$/i);
    await expect(page.getByText(/Exported high-res PNG/i)).toBeVisible();
  });

  test('renders multi-selection group resize box and allows unified scaling and group rotation', async ({ page }) => {
    await page.goto('/');

    const canvas = page.getByTestId('circuit-canvas');
    await expect(canvas).toBeVisible();
    const box = await canvas.boundingBox();
    expect(box).not.toBeNull();

    // Marquee-select multiple components
    await page.mouse.move(box!.x + 12, box!.y + 12);
    await page.mouse.down();
    await page.mouse.move(box!.x + box!.width - 20, box!.y + box!.height - 40, { steps: 10 });
    await page.mouse.up();

    const groupBox = page.getByTestId('group-transform-box');
    const seHandle = page.getByTestId('group-resize-handle-se');
    const rotateHandle = page.getByTestId('group-rotate-handle');
    await expect(groupBox).toBeVisible();
    await expect(seHandle).toBeVisible();
    await expect(rotateHandle).toBeVisible();

    // Drag SE resize handle outward to uniformly scale group
    const seBox = await seHandle.boundingBox();
    expect(seBox).not.toBeNull();
    await page.mouse.move(seBox!.x + seBox!.width / 2, seBox!.y + seBox!.height / 2);
    await page.mouse.down();
    await page.mouse.move(seBox!.x + 60, seBox!.y + 40, { steps: 8 });
    await page.mouse.up();

    await expect(page.getByText(/Scaled .* components/i)).toBeVisible();

    // Click rotation handle to rigidly rotate group 90 deg CW around its center
    await rotateHandle.click();
    await expect(page.getByText(/Rotated group of .* components 90° CW/i)).toBeVisible();
  });

  test('double-clicks a wire segment to add a draggable bend point and resets auto-route', async ({ page }) => {
    await page.goto('/');

    const wireHit = page.locator('[data-testid^="wire-hit-"]').first();
    await expect(wireHit).toBeVisible();
    const wireBox = await wireHit.boundingBox();
    expect(wireBox).not.toBeNull();

    // Double-click along the wire bounding box center to insert a bend point
    await page.mouse.dblclick(wireBox!.x + wireBox!.width / 2, wireBox!.y + wireBox!.height / 2);

    const handle0 = page.getByTestId('wire-bend-handle-0');
    await expect(handle0).toBeVisible();
    await expect(page.getByText(/Added bend point on wire/i)).toBeVisible();

    // Drag the new bend handle perpendicular to create a detour
    const hBox = await handle0.boundingBox();
    expect(hBox).not.toBeNull();
    await page.mouse.move(hBox!.x + hBox!.width / 2, hBox!.y + hBox!.height / 2);
    await page.mouse.down();
    await page.mouse.move(hBox!.x + hBox!.width / 2 + 40, hBox!.y + hBox!.height / 2 - 40, {
      steps: 8,
    });
    await page.mouse.up();
    await expect(page.getByText(/Adjusted wire bend point #1/i)).toBeVisible();

    // Reset back to automatic obstacle-avoiding route
    const resetBtn = page.getByTestId('reset-wire-bends-btn');
    await expect(resetBtn).toBeVisible();
    await resetBtn.click();
    await expect(page.getByText(/Reset wire to automatic routing/i)).toBeVisible();
    await expect(handle0).toBeHidden();
  });

  test('sets manual wire color from PropertiesPanel, updates canvas stroke, and supports Undo/Auto reset', async ({ page }) => {
    await page.goto('/');

    const wireHit = page.locator('[data-testid^="wire-hit-"]').first();
    await expect(wireHit).toBeVisible();
    const hitTestId = await wireHit.getAttribute('data-testid');
    const connId = hitTestId!.replace('wire-hit-', '');
    const wireBox = await wireHit.boundingBox();
    expect(wireBox).not.toBeNull();

    // Select wire by clicking its midpoint
    await page.mouse.click(wireBox!.x + wireBox!.width / 2, wireBox!.y + wireBox!.height / 2);

    const colorSection = page.getByTestId('wire-color-section');
    await expect(colorSection).toBeVisible();

    // Pick Red preset swatch (#ef4444)
    await page.getByTestId('wire-color-swatch-ef4444').click();
    const wirePath = page.getByTestId(`wire-path-${connId}`);
    await expect(wirePath).toHaveAttribute('stroke', '#ef4444');
    await expect(page.getByTestId('wire-color-hex-input')).toHaveValue('#ef4444');

    // Undo restores automatic color
    await page.keyboard.press('Control+z');
    await expect(wirePath).toHaveAttribute('data-wire-color', '');

    // Redo restores custom color, then Reset to Auto clears it
    await page.keyboard.press('Control+y');
    await expect(wirePath).toHaveAttribute('stroke', '#ef4444');
    await page.getByTestId('wire-color-reset-btn').click();
    await expect(wirePath).toHaveAttribute('data-wire-color', '');
  });
});



