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

test('moves a footprint and restores its position after closing PCB Studio', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('header-open-pcb-btn').click();
  await page.getByTestId('pcb-mode-create-btn').click();
  const footprint = page.locator('[data-testid^="pcb-footprint-"]').first();
  await expect(footprint).toBeVisible();
  await footprint.click();
  const placement = page.getByText(/Place .*\([\d.]+,\s*[\d.]+ mm\)/).first();
  const before = await placement.textContent();
  await page.getByTitle('Nudge Right 2.54mm').click();
  await expect(placement).not.toHaveText(before ?? '');
  const after = await placement.textContent();

  await page.getByRole('button', { name: /^2D$/ }).click();
  await page.getByTestId('header-open-pcb-btn').click();
  await page.getByTestId('pcb-mode-create-btn').click();
  await footprint.click();
  await expect(placement).toHaveText(after ?? '');
  const box = await footprint.boundingBox();
  expect(box).not.toBeNull();
  await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
  await page.mouse.down();
  await page.mouse.move(box!.x + box!.width / 2 + 35, box!.y + box!.height / 2 + 20, { steps: 8 });
  await page.mouse.up();
  await expect(placement).not.toHaveText(after ?? '');
  const dragged = await placement.textContent();
  await page.getByRole('button', { name: /^2D$/ }).click();
  await page.getByTestId('header-open-pcb-btn').click();
  await footprint.click();
  await expect(placement).toHaveText(dragged ?? '');
  await expect(page.getByTestId('header-open-pcb-btn')).toBeVisible();
});

test('sets an exact footprint coordinate and restores it on reopen', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('header-open-pcb-btn').click();
  await page.getByTestId('pcb-mode-create-btn').click();
  const x = page.getByRole('spinbutton', { name: 'Footprint X position (mm)' });
  await expect(x).toBeVisible();
  await x.fill('42.25');
  await x.blur();
  await expect(x).toHaveValue('42.25');
  const rotation = page.getByRole('spinbutton', { name: 'Footprint rotation (degrees)' });
  await rotation.fill('45');
  await rotation.blur();
  await expect(rotation).toHaveValue('45');
  await page.getByRole('button', { name: /^2D$/ }).click();
  await page.getByTestId('header-open-pcb-btn').click();
  await expect(x).toHaveValue('42.25');
  await expect(rotation).toHaveValue('45');
});

test('undoes and redoes a placement edit with buttons and keyboard shortcuts', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('header-open-pcb-btn').click();
  await page.getByTestId('pcb-mode-create-btn').click();
  const footprint = page.locator('[data-testid^="pcb-footprint-"]').first();
  await footprint.click();
  const placement = page.getByText(/Place .*\([\d.]+,\s*[\d.]+ mm\)/).first();
  const before = await placement.textContent();
  await page.getByTitle('Nudge Right 2.54mm').click();
  const changed = await placement.textContent();
  expect(changed).not.toBe(before);
  await page.getByTestId('pcb-undo-btn').click();
  await expect(placement).toHaveText(before ?? '');
  await page.getByTestId('pcb-redo-btn').click();
  await expect(placement).toHaveText(changed ?? '');
  await page.keyboard.press('Control+Z');
  await expect(placement).toHaveText(before ?? '');
  await page.keyboard.press('Control+Shift+Z');
  await expect(placement).toHaveText(changed ?? '');
});
