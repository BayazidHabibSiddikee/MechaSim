import { expect, test } from '@playwright/test';
import { serializeCtFile } from '../src/core/filesystem/ctFormat';
import type { CircuitComponent, CircuitData } from '../src/types/circuit';

const component = (id: string, type: string, x: number, properties: CircuitComponent['properties'] = {}): CircuitComponent => ({
  id, type, name: id, x, y: 160, width: 80, height: 60, rotation: 0, properties,
});

test('a grounded series loop shows the same current on every wire', async ({ page }) => {
  const circuit: CircuitData = {
    name: 'Grounded Current Reference',
    mode: 'electrical',
    components: [
      component('source', 'dc_supply', 80, { voltage: 24, running: true }),
      component('load', 'lamp', 280, { resistance: 48 }),
      component('ground', 'ground', 480),
    ],
    connections: [
      { id: 'positive', from_component: 'source', from_port: '+', to_component: 'load', to_port: 'A', points: [] },
      { id: 'load_return', from_component: 'load', from_port: 'K', to_component: 'ground', to_port: 'G', points: [] },
      { id: 'source_return', from_component: 'source', from_port: '-', to_component: 'ground', to_port: 'G', points: [] },
    ],
  };

  await page.goto('/');
  await page.locator('input[type="file"][multiple]').first().setInputFiles({
    name: 'grounded-current-reference.ct',
    mimeType: 'application/json',
    buffer: Buffer.from(serializeCtFile(circuit)),
  });
  await expect(page.getByTestId('canvas-port-source-+')).toBeVisible();
  await page.getByRole('button', { name: /^Run$/ }).click();

  for (const id of ['positive', 'load_return', 'source_return']) {
    await expect(page.getByTestId(`wire-current-flow-badge-${id}`).locator('text')).toHaveText('0.50 A');
  }
});
