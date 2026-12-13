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

test('PCB footprints can be dragged on the board and trigger routing and DRC refresh', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('header-open-pcb-btn').click();
  const board = page.getByTestId('pcb-board-svg');
  await expect(board).toBeVisible();
  const footprint = page.locator('[data-testid^="pcb-footprint-"]').first();
  const before = Number(await footprint.getAttribute('data-footprint-x-mm'));
  const footprintBox = await footprint.boundingBox();
  if (!footprintBox) throw new Error('PCB footprint has no draggable bounds');

  const startX = footprintBox.x + footprintBox.width / 2;
  const startY = footprintBox.y + footprintBox.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await expect(page.locator('footer')).toContainText(/Moving/);
  await page.mouse.move(startX + 48, startY + 24, { steps: 5 });
  await page.mouse.up();

  await expect(footprint).not.toHaveAttribute('data-footprint-x-mm', String(before));
  await expect(page.locator('footer')).toContainText(/copper and DRC recalculated/i);
});
