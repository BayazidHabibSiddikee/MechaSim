import { expect, test } from '@playwright/test';

test('defers engineering workbench bundles until their views are opened', async ({ page }) => {
  const requestedAssets: string[] = [];
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith('/assets/')) requestedAssets.push(path);
  });

  await page.goto('/');
  await expect(page.getByRole('tablist', { name: 'Open circuits' }).getByRole('tab')).toHaveCount(1);

  const deferredWorkbenchChunks = [
    'DigitalTwinView-',
    'PcbWorkbenchModal-',
    'SpicePcbWorkbenchModal-',
    'PowerElectronicsModal-',
    'TelemetryGraph-',
    'ComposedChart-',
  ];
  expect(
    requestedAssets.filter((path) => deferredWorkbenchChunks.some((chunk) => path.includes(chunk)))
  ).toEqual([]);
});
