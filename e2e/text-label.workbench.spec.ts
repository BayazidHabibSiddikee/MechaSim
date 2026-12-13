import { expect, test } from '@playwright/test';
import { serializeCtFile } from '../src/core/filesystem/ctFormat';
import type { CircuitComponent, CircuitData } from '../src/types/circuit';

const component = (id: string, type: string, x: number, properties: CircuitComponent['properties'] = {}): CircuitComponent => ({
  id, type, name: id, x, y: 160, width: 80, height: 60, rotation: 0, properties,
});

test('text labels and notes edit on a single click and support right-drag panning', async ({ page }) => {
  await page.goto('/');

  const canvas = page.getByTestId('circuit-canvas');
  const noteCircuit: CircuitData = {
    name: 'Editable Annotations',
    mode: 'electrical',
    components: [
      { ...component('label', 'text_label', 220, { text: 'Circuit Section Title', font_size: 14 }), width: 180, height: 40 },
      { ...component('note', 'sticky_note', 440, {
        title: 'Note',
        text: 'Document circuit section or safety warning here.',
        note_color: 'amber',
      }), width: 160, height: 110 },
    ],
    connections: [],
  };
  await page.locator('input[type="file"][multiple]').first().setInputFiles({
    name: 'editable-note.ct',
    mimeType: 'application/json',
    buffer: Buffer.from(serializeCtFile(noteCircuit)),
  });

  const label = canvas.getByText('Circuit Section Title');
  await expect(label).toBeVisible();
  await label.click();
  const editor = page.getByRole('textbox', { name: 'Edit text label in place' });
  await expect(editor).toBeVisible();
  await expect(editor).toBeFocused();
  await editor.fill('Power Supply');
  await editor.press('Enter');
  await expect(canvas.getByText('Power Supply')).toBeVisible();

  const updatedLabel = canvas.getByText('Power Supply');
  await updatedLabel.click();
  await expect(editor).toBeVisible();
  await expect(editor).toBeFocused();
  await editor.fill('Grounding Notes');
  await editor.press('Enter');
  await expect(canvas.getByText('Grounding Notes')).toBeVisible();
  await expect(editor).toBeHidden();

  const savedLabel = canvas.getByText('Grounding Notes');
  await savedLabel.dblclick();
  await expect(editor).toBeVisible();
  await editor.fill('Discard this edit');
  await editor.press('Escape');
  await expect(editor).toBeHidden();
  await expect(canvas.getByText('Grounding Notes')).toBeVisible();
  await expect(canvas.getByText('Discard this edit')).toHaveCount(0);

  const noteBody = canvas.getByText('Document circuit section or safety warning here.');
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
