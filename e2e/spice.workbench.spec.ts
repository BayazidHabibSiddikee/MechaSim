import { expect, test } from '@playwright/test';

test('reports an invalid SPICE circuit and reopens the waveform window', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await page.getByTestId('spice-analysis-mode-select').selectOption('op');
  await page.getByTestId('toolbar-run-spice-btn').click();
  await expect(page.getByTestId('waveform-error-banner')).toContainText('No electrical SPICE elements', { timeout: 30000 });
  await page.getByTestId('close-waveform-window-btn').click();
  await page.getByTestId('toolbar-open-waveform-btn').click();
  await expect(page.getByTestId('waveform-error-banner')).toBeVisible();
  expect(errors).toEqual([]);
});

for (const analysis of ['op', 'ac', 'tran']) {
  test(`runs electro-hydraulic SPICE ${analysis} and switches to PCB`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto('/');
    await page.getByRole('button', { name: 'Examples' }).click();
    await page.getByText('Electro-Hydraulic Solenoid Control', { exact: true }).click();
    const mode = page.getByTestId('spice-analysis-mode-select');
    await mode.selectOption(analysis);
    await page.getByTestId('toolbar-run-spice-btn').click();
    await expect(page.getByTestId('waveform-probe-window')).toBeVisible({ timeout: 30000 });
    await page.getByTestId('close-waveform-window-btn').click();
    await expect(page.getByTestId('toolbar-run-spice-btn')).toBeVisible();
    await page.getByTestId('header-open-pcb-btn').click();
    await expect(page.getByTestId('pcb-workbench-modal')).toBeVisible();
    await page.getByRole('button', { name: /^2D$/ }).click();
    await expect(mode).toBeVisible();
    expect(errors).toEqual([]);
  });
}
