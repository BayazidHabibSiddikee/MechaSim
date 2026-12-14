import { expect, test } from '@playwright/test';

test('the default pneumatic circuit has clear 3D hose routing', async ({ page }) => {
  await page.goto('/');

  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.getByTestId('digital-twin-canvas')).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('Clearance OK')).toBeVisible({ timeout: 10_000 });
});
