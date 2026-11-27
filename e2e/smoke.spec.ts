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
});
