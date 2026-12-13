import { expect, test } from '@playwright/test';

test('defers engineering and CAD bundles until their views are opened', async ({ page }) => {
  const requestedAssets: string[] = [];
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (/\.(?:js|tsx?)$/.test(path) || path.startsWith('/assets/')) requestedAssets.push(path);
  });

  await page.goto('/');
  await expect(page.getByRole('tablist', { name: 'Open circuits' }).getByRole('tab')).toHaveCount(1);

  const deferredWorkbenchChunks = [
    'DigitalTwinView-',
    'LadderEditor-',
    'HardwareLabView-',
    'McuIdeDrawer-',
    'McuPeripheralMonitorDrawer-',
    'PlcEditorDrawer-',
    'PcbWorkbenchModal-',
    'SpicePcbWorkbenchModal-',
    'PowerElectronicsModal-',
    'TelemetryGraph-',
    'ComposedChart-',
    'CadImportModal-',
    'EcadInteropModal-',
  ];
  expect(
    requestedAssets.filter((path) => deferredWorkbenchChunks.some((chunk) => path.includes(chunk)))
  ).toEqual([]);

  const plcChunk = page.waitForRequest((request) => request.url().includes('LadderEditor'));
  await page.getByRole('button', { name: 'PLC', exact: true }).click();
  await plcChunk;

  const hardwareChunk = page.waitForRequest((request) => request.url().includes('HardwareLabView'));
  await page.getByTitle('Full-Screen Hardware IDE, Flasher & Live Experiment Workbench').click();
  await hardwareChunk;

  const cadChunk = page.waitForRequest((request) => request.url().includes('CadImportModal'));
  await page.getByTestId('header-more-menu-btn').click();
  await page.getByTestId('more-submenu-import-export-btn').click();
  await page.getByTestId('more-action-import-cad').click();
  await cadChunk;
  await expect(page.getByRole('heading', { name: 'Import Mechanical CAD File' })).toBeVisible();
  await page.getByRole('button', { name: 'Close CAD import dialog' }).click();
  await expect(page.getByRole('heading', { name: 'Import Mechanical CAD File' })).toBeHidden();

  const ecadChunk = page.waitForRequest((request) => request.url().includes('EcadInteropModal'));
  await page.getByTestId('header-more-menu-btn').click();
  await page.getByTestId('more-submenu-import-export-btn').click();
  await page.getByTestId('more-action-ecad-import').click();
  await ecadChunk;
  await expect(page.getByTestId('ecad-interop-modal')).toBeVisible();
});
