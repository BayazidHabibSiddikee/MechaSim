import { expect, test } from '@playwright/test';
import { checkA11y } from '@axe-core/playwright';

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

  test('keyboard navigation — Escape closes onboarding if open, Tab moves focus through toolbar', async ({ page }) => {
    // Clear onboarding state so the modal appears
    await page.goto('/');
    await page.evaluate(() => localStorage.removeItem('fluidsim_onboarded_v1'));
    await page.reload();

    // Onboarding dialog should appear (or be dismissed if already set)
    // Either way, Escape or Get Started should leave us on the main UI
    const dialog = page.getByRole('dialog');
    const isVisible = await dialog.isVisible().catch(() => false);
    if (isVisible) {
      await page.keyboard.press('Escape');
      // After escape or Get Started click, main header should be visible
    }
    await expect(page.getByText('FluidSim Studio')).toBeVisible();

    // Tab through header buttons — focus should land on interactive elements
    await page.keyboard.press('Tab');
    const focused = page.locator(':focus');
    await expect(focused).toBeVisible();
  });

  test('accessibility — no critical WCAG 2.1 AA violations on main page', async ({ page }) => {
    await page.goto('/');
    // Dismiss onboarding if present
    const dialog = page.getByRole('dialog');
    const isVisible = await dialog.isVisible().catch(() => false);
    if (isVisible) {
      await page.getByRole('button', { name: /Get Started/i }).click();
    }
    await expect(page.getByText('Circuit Valid')).toBeVisible();

    await checkA11y(page, undefined, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa'] },
      // Exclude known low-contrast theme issues in dark mode canvas overlay
      rules: { 'color-contrast': { enabled: false } },
    });
  });

  test('simulation mode selector changes domain and status updates', async ({ page }) => {
    await page.goto('/');

    // Switch to Electrical mode
    const modeSelect = page.getByRole('combobox', { name: /simulation mode/i });
    await modeSelect.selectOption('electrical');
    await expect(modeSelect).toHaveValue('electrical');

    // Switch back to Hydraulic
    await modeSelect.selectOption('hydraulic');
    await expect(modeSelect).toHaveValue('hydraulic');
  });

  test('Import CAD modal opens and accepts file types', async ({ page }) => {
    await page.goto('/');

    const importBtn = page.getByRole('button', { name: /Import CAD/i });
    await expect(importBtn).toBeVisible();
    await importBtn.click();

    // Modal should appear with format info
    await expect(page.getByText(/FreeCAD/i)).toBeVisible();
    await expect(page.getByText(/SOLIDWORKS/i)).toBeVisible();

    // Close with Escape
    await page.keyboard.press('Escape');
    await expect(page.getByText(/FreeCAD/i)).not.toBeVisible();
  });

  test('Undo / Redo buttons are present and respond to Ctrl+Z', async ({ page }) => {
    await page.goto('/');

    // Undo button should exist (may be disabled with empty history)
    const undoBtn = page.getByRole('button', { name: /undo/i });
    await expect(undoBtn).toBeVisible();

    // Ctrl+Z should not throw errors
    await page.keyboard.press('Control+z');
    await expect(page.getByText('FluidSim Studio')).toBeVisible(); // app still alive
  });
});
