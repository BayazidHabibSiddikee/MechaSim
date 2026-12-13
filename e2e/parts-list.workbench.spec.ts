import { expect, test } from '@playwright/test';

test('exports the bill of materials through a sandboxed print frame without popups', async ({ page }) => {
  await page.addInitScript(() => {
    const descriptor = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'srcdoc');
    if (descriptor?.set) {
      Object.defineProperty(HTMLIFrameElement.prototype, 'srcdoc', {
        configurable: true,
        get: descriptor.get,
        set(value: string) {
          document.documentElement.setAttribute('data-print-report', value);
          descriptor.set?.call(this, value);
        },
      });
    }
  });

  await page.goto('/');
  await page.getByTestId('header-more-menu-btn').click();
  await page.getByRole('button', { name: 'Instruments & Overlays' }).click();
  await page.getByRole('button', { name: 'Parts List / BOM' }).click();
  await page.getByRole('button', { name: 'Export PDF Report' }).click();

  await expect(page.locator('html')).toHaveAttribute(
    'data-print-report',
    /MechaSim — Professional BOM Report/
  );
  expect(page.context().pages()).toHaveLength(1);
  await expect(page.getByRole('alert')).toHaveCount(0);
});
