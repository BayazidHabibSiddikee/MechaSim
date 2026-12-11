import { expect, test } from '@playwright/test';

test('opens the PCB workspace and inspects a sample board', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await page.getByTestId('header-open-pcb-btn').click();
  await expect(page.getByTestId('pcb-workbench-modal')).toBeVisible();
  await page.getByTestId('pcb-mode-inspect-btn').click();
  await page.getByTestId('pcb-load-sample-drc-btn').click();
  await expect(page.getByTestId('pcb-board-svg')).toBeVisible();
  await expect(page.getByTestId('pcb-export-validation-report-btn')).toBeVisible();
  expect(errors).toEqual([]);
});
