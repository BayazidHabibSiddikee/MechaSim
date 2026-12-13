import { expect, test } from '@playwright/test';

async function openElectronicBoardEditor(page: import('@playwright/test').Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Examples' }).click();
  await page.getByText('Electro-Hydraulic Solenoid Control', { exact: true }).click();
  await page.getByTestId('header-open-pcb-btn').click();
  await page.getByTestId('pcb-mode-create-btn').click();
}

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

test('does not turn a pneumatic-only schematic into a fictional electronics PCB', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('header-open-pcb-btn').click();
  await expect(page.getByTestId('pcb-workbench-modal')).toBeVisible();
  await expect(page.getByTestId('pcb-create-blocked-notice')).toContainText(/no electronic parts are available/i);
  await expect(page.getByTestId('pcb-board-svg').locator('[data-testid^="pcb-footprint-"]')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Download Active Gerber' })).toBeDisabled();
  await expect(page.getByRole('button', { name: '.kicad_pcb', exact: true })).toBeDisabled();
});

test('blocks the ECAD shortcut from exporting an invalid generated PCB', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('header-compact-toolbar').getByRole('button', { name: 'File', exact: true }).click();
  await page.getByTestId('file-menu-export-ecad').click();
  await page.getByTestId('ecad-format-kicad-pcb').click();
  await expect(page.getByTestId('ecad-pcb-export-blocked')).toBeVisible();
  await expect(page.getByTestId('ecad-download-export-btn')).toBeDisabled();
});

test('blocks invalid source designs from legacy SPICE studio fabrication exports', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('header-more-menu-btn').click();
  const moreMenu = page.getByTestId('header-more-menu');
  await expect(moreMenu).toBeVisible();
  await moreMenu.getByTestId('more-submenu-instruments-btn').click();
  await moreMenu.getByTestId('more-action-spice-sweeps').click();
  const workbench = page.getByTestId('spice-pcb-workbench-modal');
  await expect(workbench).toBeVisible();
  await page.getByTestId('workbench-tab-pcb').click();

  await expect(page.getByTestId('pcb-fabrication-blocked-notice')).toContainText(/no PCB footprints/i);
  await expect(page.getByTestId('pcb-export-kicad-pcb-btn')).toBeDisabled();
  await expect(page.getByTestId('pcb-export-all-gerbers-btn')).toBeDisabled();
  await expect(page.getByRole('button', { name: /^Download .*TopCopper\.GTL$/i })).toBeDisabled();
});

test('PCB footprints can be dragged on the board and trigger routing and DRC refresh', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Examples' }).click();
  await page.getByText('Electro-Hydraulic Solenoid Control', { exact: true }).click();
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

test('moves a footprint and restores its position after closing PCB Studio', async ({ page }) => {
  await openElectronicBoardEditor(page);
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
  await openElectronicBoardEditor(page);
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
  await openElectronicBoardEditor(page);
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

test('routes any same-net pads interactively and renders the copper path', async ({ page }) => {
  await openElectronicBoardEditor(page);
  await page.getByTestId('pcb-manual-route-toggle').click();
  const padNets = await page.locator('[data-testid^="pcb-pad-"]').evaluateAll((elements) =>
    elements.map((element) => ({ id: element.getAttribute('data-testid'), net: element.getAttribute('data-pad-net') }))
  );
  const connectedNet = padNets.find((entry) => entry.net && padNets.filter((candidate) => candidate.net === entry.net).length >= 3)?.net;
  expect(connectedNet).toBeTruthy();
  // The first and third pads on this net are not adjacent in its router chain.
  const matchingPads = page.locator(`[data-testid^="pcb-pad-"][data-pad-net="${connectedNet}"]`);
  await expect(matchingPads.first()).toBeVisible();
  await matchingPads.nth(0).click();
  await matchingPads.nth(2).click();
  await expect(page.locator('[data-testid^="pcb-trace-manual_"]')).toHaveCount(1);
  await expect(page.locator('footer')).toContainText(/run DRC before fabrication export/i);
});

test('honors user-placed board waypoints while routing a same-net connection', async ({ page }) => {
  await openElectronicBoardEditor(page);
  await page.getByTestId('pcb-manual-route-toggle').click();
  const padNets = await page.locator('[data-testid^="pcb-pad-"]').evaluateAll((elements) =>
    elements.map((element) => ({ id: element.getAttribute('data-testid'), net: element.getAttribute('data-pad-net') }))
  );
  const connectedNet = padNets.find((entry) => entry.net && padNets.filter((candidate) => candidate.net === entry.net).length >= 3)?.net;
  expect(connectedNet).toBeTruthy();
  const matchingPads = page.locator(`[data-testid^="pcb-pad-"][data-pad-net="${connectedNet}"]`);
  await matchingPads.nth(0).click();
  const board = page.getByTestId('pcb-board-svg');
  const target = await board.evaluate((svg: SVGSVGElement) => {
    const point = svg.createSVGPoint();
    point.x = 60.96;
    point.y = 71.12;
    const screen = point.matrixTransform(svg.getScreenCTM()!);
    return { x: screen.x, y: screen.y };
  });
  await page.mouse.click(target.x, target.y);
  await expect(page.getByTestId('pcb-route-waypoint')).toHaveAttribute('data-x-mm', '60.96');
  await expect(page.getByTestId('pcb-route-waypoint')).toHaveAttribute('data-y-mm', '71.12');
  await matchingPads.nth(2).click();
  const manualTrace = page.locator('[data-testid^="pcb-trace-manual_"]');
  await expect(manualTrace).toHaveCount(1);
  await expect(manualTrace).toHaveAttribute('points', /60\.96,71\.12/);
});
