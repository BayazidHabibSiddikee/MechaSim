import { expect, test } from '@playwright/test';

test('defers engineering workbench bundles until their views are opened', async ({ page }) => {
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
});
