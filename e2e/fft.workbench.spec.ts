import { expect, test } from '@playwright/test';

test('opens FFT, changes spectrum settings, and returns to the schematic', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await page.getByTestId('header-open-power-fft-btn').click();
  const modal = page.getByTestId('power-electronics-modal');
  await expect(modal).toBeVisible();
  await expect(modal.getByTestId('power-view-spectrum-btn')).toBeVisible();
  await expect(modal.getByText('Frequency (Hz)')).toBeVisible();
  await expect(modal.getByTestId('power-fft-readout-strip')).toContainText('Record resolution');
  await expect(modal.getByTestId('power-fft-readout-strip')).toContainText('FFT bin spacing');
  await expect(modal.getByTestId('power-fft-readout-strip')).toContainText('Nyquist limit');
  const peakDetails = modal.getByTestId('fft-classified-spectral-peaks');
  await expect(peakDetails).not.toHaveAttribute('open', '');
  await expect(modal.getByTestId('power-recharts-container')).toBeInViewport();
  await peakDetails.locator('summary').click();
  await expect(peakDetails).toHaveAttribute('open', '');
  await expect(peakDetails).toContainText('Detailed spectral peak classification');
  await modal.getByTestId('power-fft-advanced-toggle').click();
  await expect(modal.getByTestId('fft-window-select')).toBeVisible();
  await modal.getByTestId('power-modal-close-btn').click();
  await expect(modal).toBeHidden();
  await expect(page.getByTestId('circuit-canvas')).toBeVisible();
  expect(errors).toEqual([]);
});
