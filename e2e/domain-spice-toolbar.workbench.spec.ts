import { expect, test } from '@playwright/test';

test('shows SPICE controls only for electrical-capable workspace modes', async ({ page }) => {
  await page.goto('/');

  const mode = page.getByRole('combobox', { name: 'Simulation mode' });
  const spiceToolbar = page.getByTestId('spice-analysis-mode-select');

  await expect(mode).toHaveValue('pneumatic');
  await expect(spiceToolbar).toHaveCount(0);

  await mode.selectOption('electrical');
  await expect(spiceToolbar).toBeVisible();

  await mode.selectOption('hydraulic');
  await expect(spiceToolbar).toHaveCount(0);

  await mode.selectOption('master');
  await expect(spiceToolbar).toBeVisible();
});
