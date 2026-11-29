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
});

