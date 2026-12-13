import { expect, test } from '@playwright/test';
import { serializeCtFile } from '../src/core/filesystem/ctFormat';
import type { CircuitComponent, CircuitData } from '../src/types/circuit';

const component = (id: string, type: string, x: number, properties: CircuitComponent['properties'] = {}): CircuitComponent => ({
  id, type, name: id, x, y: 160, width: 80, height: 60, rotation: 0, properties,
});

test('text labels and notes edit on a single click and support right-drag panning', async ({ page }) => {
  await page.goto('/');

  await page.getByTitle('Add text labels and notes onto canvas (T)').click();
  const canvas = page.getByTestId('circuit-canvas');
  const canvasBox = await canvas.boundingBox();
  expect(canvasBox).not.toBeNull();
  await page.mouse.click(canvasBox!.x + canvasBox!.width * 0.76, canvasBox!.y + canvasBox!.height * 0.34);

  const editor = page.getByRole('textbox', { name: 'Edit text label in place' });
  await expect(editor).toBeVisible();
  await expect(editor).toBeFocused();
  await editor.fill('Power Supply');
  await editor.press('Enter');
  await expect(page.locator('svg text').filter({ hasText: 'Power Supply' }).last()).toBeVisible();

  const updatedLabel = page.locator('svg text').filter({ hasText: 'Power Supply' }).last();
  await updatedLabel.click();
  await expect(editor).toBeVisible();
  await expect(editor).toBeFocused();
  await editor.fill('Grounding Notes');
  await editor.press('Enter');
  await expect(page.locator('svg text').filter({ hasText: 'Grounding Notes' }).last()).toBeVisible();
  await expect(editor).toBeHidden();

  const savedLabel = page.locator('svg text').filter({ hasText: 'Grounding Notes' }).last();
  await savedLabel.dblclick();
  await expect(editor).toBeVisible();
  await editor.fill('Discard this edit');
  await editor.press('Escape');
  await expect(editor).toBeHidden();
  await expect(page.locator('svg text').filter({ hasText: 'Grounding Notes' }).last()).toBeVisible();
  await expect(page.locator('svg text').filter({ hasText: 'Discard this edit' })).toHaveCount(0);

  const noteCircuit: CircuitData = {
    name: 'Editable Note',
    mode: 'electrical',
    components: [{ ...component('note', 'sticky_note', 220, {
      title: 'Note',
      text: 'Document circuit section or safety warning here.',
      note_color: 'amber',
    }), width: 160, height: 110 }],
    connections: [],
  };
  await page.locator('input[type="file"][multiple]').first().setInputFiles({
    name: 'editable-note.ct',
    mimeType: 'application/json',
    buffer: Buffer.from(serializeCtFile(noteCircuit)),
  });

  const noteBody = canvas.getByText('Document circuit section or safety warning here.');
  await expect(noteBody).toBeVisible();
  await noteBody.click();
  const noteEditor = page.getByRole('textbox', { name: 'Edit sticky note content in place' });
  await expect(noteEditor).toBeVisible();
  await expect(noteEditor).toBeFocused();
  await noteEditor.fill('Single-click selection works');
  await noteEditor.press('Control+Enter');
  await expect(canvas.getByText('Single-click selection works')).toBeVisible();

  const updatedNoteBody = canvas.getByText('Single-click selection works');
  const noteBoxBeforePan = await updatedNoteBody.boundingBox();
  expect(noteBoxBeforePan).not.toBeNull();
  await page.mouse.move(noteBoxBeforePan!.x + 5, noteBoxBeforePan!.y + 5);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(noteBoxBeforePan!.x + 45, noteBoxBeforePan!.y + 30, { steps: 6 });
  await page.mouse.up({ button: 'right' });
  const noteBoxAfterPan = await updatedNoteBody.boundingBox();
  expect(noteBoxAfterPan).not.toBeNull();
  expect(noteBoxAfterPan!.x - noteBoxBeforePan!.x).toBeGreaterThan(25);
  expect(noteBoxAfterPan!.y - noteBoxBeforePan!.y).toBeGreaterThan(15);
  await expect(page.getByTestId('canvas-context-menu')).toHaveCount(0);
  await updatedNoteBody.click();
  await expect(noteEditor).toBeVisible();
  await noteEditor.fill('Review clearance\nCheck board edges');
  await noteEditor.press('Control+Enter');
  await expect(canvas.getByText('Review clearance\nCheck board edges', { exact: true })).toBeVisible();
});
