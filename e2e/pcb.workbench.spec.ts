import { expect, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { strFromU8, unzipSync } from 'fflate';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

async function openElectronicBoardEditor(page: import('@playwright/test').Page) {
  const client = new Client({ name: 'mechasim-pcb-workbench-fixture', version: '1.0.0' });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ['--import', 'tsx', 'src/mcp/server.ts'],
    cwd: process.cwd(),
    stderr: 'pipe',
  });

  try {
    await client.connect(transport);
    await client.callTool({ name: 'start_circuit', arguments: { name: 'PCB Workbench Fixture', mode: 'electrical' } });
    await client.callTool({ name: 'add_component', arguments: { type: 'dc_supply', id: 'source', x: 100, y: 100, properties: { voltage: 24 } } });
    await client.callTool({ name: 'add_component', arguments: { type: 'resistor', id: 'r1', x: 230, y: 100, properties: { resistance: 220 } } });
    await client.callTool({ name: 'add_component', arguments: { type: 'led_indicator', id: 'd1', x: 360, y: 100 } });
    await client.callTool({ name: 'add_component', arguments: { type: 'ground', id: 'g1', x: 490, y: 100 } });
    await client.callTool({ name: 'connect_components', arguments: { fromComponent: 'source', fromPort: '+', toComponent: 'r1', toPort: '1' } });
    await client.callTool({ name: 'connect_components', arguments: { fromComponent: 'r1', fromPort: '2', toComponent: 'd1', toPort: 'A' } });
    await client.callTool({ name: 'connect_components', arguments: { fromComponent: 'd1', fromPort: 'K', toComponent: 'g1', toPort: 'G' } });
    await client.callTool({ name: 'connect_components', arguments: { fromComponent: 'source', fromPort: '-', toComponent: 'g1', toPort: 'G' } });
    const exported = await client.callTool({ name: 'export_circuit', arguments: {} });
    const text = exported.content.find((item) => item.type === 'text');
    if (text?.type !== 'text') throw new Error('MCP fixture export returned no circuit data');
    const file = JSON.parse(text.text) as { fileName: string; contents: string };

    await page.goto('/');
    await page.locator('input[type="file"][multiple]').first().setInputFiles({
      name: file.fileName,
      mimeType: 'application/json',
      buffer: Buffer.from(file.contents),
    });
    await expect(page.locator('header')).toContainText('PCB Workbench Fixture');
  } finally {
    await client.close();
  }
  await page.getByTestId('header-open-pcb-btn').click();
  await page.getByTestId('pcb-mode-create-btn').click();
}

test('maps a built-in 24V logic design to a complete reviewable PCB layout', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Examples' }).click();
  await page.getByText('24V Interlock & AND Logic', { exact: true }).click();
  await page.getByTestId('header-open-pcb-btn').click();
  await page.getByTestId('pcb-mode-create-btn').click();

  await expect(page.getByTestId('pcb-create-blocked-notice')).toHaveCount(0);
  await expect(page.getByTestId('pcb-board-svg')).toBeVisible();
  await expect(page.getByRole('button', { name: '.kicad_pcb', exact: true })).toBeEnabled();
  await expect(page.getByTestId('pcb-gerber-estimates-blocked-notice')).toContainText(/generated package footprints are estimates/i);
  await expect(page.getByRole('button', { name: 'Download Active Gerber' })).toBeDisabled();
});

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

test('downloads a portable KiCad project with a matching generated footprint library', async ({ page }) => {
  await openElectronicBoardEditor(page);
  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('pcb-export-kicad-project-btn').click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/_KiCad_Project\.zip$/);

  const path = await download.path();
  if (!path) throw new Error('KiCad project download has no temporary file');
  const files = unzipSync(new Uint8Array(await readFile(path)));
  const names = Object.keys(files);
  const boardPath = names.find((name) => name.endsWith('.kicad_pcb'));
  const table = strFromU8(files['fp-lib-table']);
  const library = table.match(/\(lib \(name "([^"]+)"\)/)?.[1];
  const prettyDir = table.match(/\$\{KIPRJMOD\}\/([^"]+\.pretty)/)?.[1];

  expect(boardPath).toBeTruthy();
  expect(names.some((name) => name.endsWith('.kicad_pro'))).toBe(true);
  expect(names.some((name) => name.startsWith(`${prettyDir}/`) && name.endsWith('.kicad_mod'))).toBe(true);
  expect(strFromU8(files[boardPath!])).toContain(`${library}:`);
  expect(strFromU8(files['README.txt'])).toContain('not verified against manufacturer datasheets');
});

test('labels imported-board copper connectivity separately from schematic routing', async ({ page }) => {
  await page.goto('/');
  await page.getByTestId('header-open-pcb-btn').click();
  await page.getByTestId('pcb-mode-inspect-btn').click();
  await page.getByTestId('pcb-load-sample-esp32-btn').click();

  const completion = page.getByTestId('pcb-route-completion-label');
  await expect(completion).toContainText(/% PCB nets connected/);
  await expect(completion).not.toContainText(/routed/i);
  await expect(page.getByTestId('pcb-top-drc-status')).toContainText('GEOMETRIC DRC PASS');
  await expect(page.getByTestId('pcb-geometric-only-warning')).toContainText(
    /full electrical connectivity cannot be verified/i
  );

  const downloadPromise = page.waitForEvent('download');
  await page.getByTestId('pcb-export-validation-report-btn').click();
  const report = await downloadPromise;
  const reportPath = await report.path();
  if (!reportPath) throw new Error('PCB validation report download is unavailable');
  const markdown = await readFile(reportPath, 'utf8');
  expect(markdown).toContain('PCB Copper Connectivity:');
  expect(markdown).toContain('PCB nets connected');
  expect(markdown).toContain('full electrical connectivity cannot be verified');
  expect(markdown).not.toContain('Routed Completion:');
});

test('keeps the PCB design canvas visible at compact and minimum desktop sizes', async ({ page }) => {
  for (const viewport of [
    { width: 844, height: 900 },
    { width: 1024, height: 680 },
  ]) {
    await page.setViewportSize(viewport);
    await openElectronicBoardEditor(page);
    const board = page.getByTestId('pcb-board-svg');
    await expect(board).toBeVisible();
    const bounds = await board.boundingBox();
    expect(bounds, `PCB canvas should have bounds at ${viewport.width}×${viewport.height}`).not.toBeNull();
    expect(bounds!.width, `PCB canvas should have width at ${viewport.width}×${viewport.height}`).toBeGreaterThan(100);
    expect(bounds!.height, `PCB canvas should have height at ${viewport.width}×${viewport.height}`).toBeGreaterThan(160);
    await page.getByRole('button', { name: /^2D$/ }).click();
  }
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

test('blocks estimated Gerber export in legacy SPICE studio while allowing KiCad review', async ({ page }) => {
  const client = new Client({ name: 'mechasim-pcb-estimated-gerber-test', version: '1.0.0' });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ['--import', 'tsx', 'src/mcp/server.ts'],
    cwd: process.cwd(),
    stderr: 'pipe',
  });

  try {
    await client.connect(transport);
    await client.callTool({ name: 'start_circuit', arguments: { name: 'PCB Estimate Gate', mode: 'electrical' } });
    await client.callTool({ name: 'add_component', arguments: { type: 'dc_supply', id: 'source', x: 80, y: 160, properties: { voltage: 24 } } });
    await client.callTool({ name: 'add_component', arguments: { type: 'resistor', id: 'r1', x: 220, y: 160, properties: { resistance: 220 } } });
    await client.callTool({ name: 'add_component', arguments: { type: 'led_indicator', id: 'd1', x: 360, y: 160 } });
    await client.callTool({ name: 'add_component', arguments: { type: 'ground', id: 'g1', x: 500, y: 160 } });
    await client.callTool({ name: 'connect_components', arguments: { fromComponent: 'source', fromPort: '+', toComponent: 'r1', toPort: '1' } });
    await client.callTool({ name: 'connect_components', arguments: { fromComponent: 'r1', fromPort: '2', toComponent: 'd1', toPort: 'A' } });
    await client.callTool({ name: 'connect_components', arguments: { fromComponent: 'd1', fromPort: 'K', toComponent: 'g1', toPort: 'G' } });
    await client.callTool({ name: 'connect_components', arguments: { fromComponent: 'source', fromPort: '-', toComponent: 'g1', toPort: 'G' } });
    const exported = await client.callTool({ name: 'export_circuit', arguments: {} });
    const text = exported.content.find(item => item.type === 'text');
    if (text?.type !== 'text') throw new Error('MCP export returned no circuit data');
    const file = JSON.parse(text.text) as { fileName: string; contents: string };

    await page.goto('/');
    await page.locator('input[type="file"][multiple]').first().setInputFiles({
      name: file.fileName,
      mimeType: 'application/json',
      buffer: Buffer.from(file.contents),
    });
    await expect(page.locator('header')).toContainText('PCB Estimate Gate');
    await page.getByTestId('header-more-menu-btn').click();
    const moreMenu = page.getByTestId('header-more-menu');
    await moreMenu.getByTestId('more-submenu-instruments-btn').click();
    await moreMenu.getByTestId('more-action-spice-sweeps').click();
    await page.getByTestId('workbench-tab-pcb').click();

    await expect(page.getByTestId('pcb-fabrication-blocked-notice')).toContainText(/generated package footprints are estimates/i);
    await expect(page.getByTestId('pcb-export-all-gerbers-btn')).toBeDisabled();
    await expect(page.getByRole('button', { name: /^Download .*TopCopper\.GTL$/i })).toBeDisabled();
    await expect(page.getByTestId('pcb-export-kicad-pcb-btn')).toBeEnabled();
  } finally {
    await client.close();
  }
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

test('shift-selects PCB footprints and moves the group together on the board grid', async ({ page }) => {
  await openElectronicBoardEditor(page);
  const first = page.locator('[data-testid^="pcb-footprint-"]').nth(0);
  const second = page.locator('[data-testid^="pcb-footprint-"]').nth(1);
  const beforeX1 = Number(await first.getAttribute('data-footprint-x-mm'));
  const beforeX2 = Number(await second.getAttribute('data-footprint-x-mm'));

  await first.click();
  await second.click({ modifiers: ['Shift'] });
  await expect(first).toHaveAttribute('data-selected', 'true');
  await expect(second).toHaveAttribute('data-selected', 'true');
  await expect(page.getByTestId('pcb-selection-summary')).toContainText('2 part(s) selected');

  const bounds = await first.boundingBox();
  if (!bounds) throw new Error('Selected footprint has no draggable bounds');
  const startX = bounds.x + bounds.width / 2;
  const startY = bounds.y + bounds.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 48, startY + 24, { steps: 5 });
  await page.mouse.up();

  const afterX1 = Number(await first.getAttribute('data-footprint-x-mm'));
  const afterX2 = Number(await second.getAttribute('data-footprint-x-mm'));
  expect(afterX1).not.toBe(beforeX1);
  expect(afterX2).not.toBe(beforeX2);
  expect(Number((afterX1 - beforeX1).toFixed(2))).toBe(Number((afterX2 - beforeX2).toFixed(2)));
  await expect(page.locator('footer')).toContainText(/Moved 2 selected footprints/);

  await page.getByTestId('pcb-undo-btn').click();
  await expect(first).toHaveAttribute('data-footprint-x-mm', String(beforeX1));
  await expect(second).toHaveAttribute('data-footprint-x-mm', String(beforeX2));
  await page.getByTestId('pcb-redo-btn').click();
  await expect(first).toHaveAttribute('data-footprint-x-mm', String(afterX1));
  await expect(second).toHaveAttribute('data-footprint-x-mm', String(afterX2));

  await page.getByTitle('Nudge Right 2.54mm').click();
  await expect(first).toHaveAttribute('data-footprint-x-mm', String(Number((afterX1 + 2.54).toFixed(2))));
  await expect(second).toHaveAttribute('data-footprint-x-mm', String(Number((afterX2 + 2.54).toFixed(2))));
});

test('duplicates and removes parts through the source schematic with undo support', async ({ page }) => {
  await openElectronicBoardEditor(page);
  const footprints = page.locator('[data-testid^="pcb-footprint-"]');
  const initialCount = await footprints.count();
  await footprints.first().click();
  await page.getByTestId('pcb-duplicate-components-btn').click();
  await expect(footprints).toHaveCount(initialCount + 1);

  await page.getByTestId('pcb-delete-components-btn').click();
  const deleteDialog = page.getByRole('alertdialog', { name: 'Remove selected parts?' });
  await expect(deleteDialog).toContainText(/source schematic and PCB/i);
  await expect(deleteDialog).toContainText(/connected wires/i);
  await page.keyboard.press('Escape');
  await expect(deleteDialog).toHaveCount(0);
  await expect(footprints).toHaveCount(initialCount + 1);

  await page.getByTestId('pcb-delete-components-btn').click();
  await page.getByTestId('pcb-cancel-delete-btn').click();
  await expect(footprints).toHaveCount(initialCount + 1);

  await page.getByTestId('pcb-delete-components-btn').click();
  await page.getByTestId('pcb-confirm-delete-btn').click();
  await expect(footprints).toHaveCount(initialCount);

  const undoButton = page.getByTestId('pcb-history-undo-btn');
  await expect(undoButton).toBeEnabled();
  await page.keyboard.press('Control+Z');
  await expect(footprints).toHaveCount(initialCount + 1);
  await undoButton.click();
  await expect(footprints).toHaveCount(initialCount);
});

test('adds a mapped electronic symbol through the source schematic and PCB', async ({ page }) => {
  await openElectronicBoardEditor(page);
  const footprints = page.locator('[data-testid^="pcb-footprint-"]');
  const initialFootprintCount = await footprints.count();
  const sourceSummary = page.locator('aside').getByText(/Source: .* \(\d+ parts\)/);
  const before = await sourceSummary.textContent();
  const beforeCount = Number(before?.match(/\((\d+) parts\)/)?.[1]);
  expect(Number.isFinite(beforeCount)).toBe(true);

  await page.getByTestId('pcb-add-component-type').selectOption('resistor');
  await page.getByTestId('pcb-add-component-btn').click();

  await expect(footprints).toHaveCount(initialFootprintCount + 1);
  await expect(sourceSummary).toContainText(`(${beforeCount + 1} parts)`);
  await expect(page.getByTestId('pcb-selected-estimated-footprint')).toContainText('Estimated package');
  await expect(page.getByRole('button', { name: 'Download Active Gerber' })).toBeDisabled();

  const addedComponentId = await footprints.last().getAttribute('data-testid');
  expect(addedComponentId).toMatch(/^pcb-footprint-/);
  await page.getByRole('group', { name: 'Workspace Views' }).getByRole('button', { name: '2D' }).click();
  await expect(page.getByTestId(`canvas-component-${addedComponentId?.replace('pcb-footprint-', '')}`)).toBeVisible();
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
