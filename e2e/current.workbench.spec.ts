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
    await expect(page.getByTestId(`wire-current-dot-${id}`)).toBeVisible();
  }

  const returnDot = page.getByTestId('wire-current-dot-source_return');
  await expect(page.getByTestId('wire-current-dot-positive')).toHaveAttribute('data-current-direction', 'forward');
  await expect(returnDot).toHaveAttribute('data-current-direction', 'reverse');
  const travel = await returnDot.evaluate(element => {
    const dot = element as SVGGraphicsElement;
    const svg = dot.ownerSVGElement;
    const motion = dot.querySelector('animateMotion');
    if (!svg || !motion) throw new Error('Missing SVG motion path');
    const duration = Number.parseFloat(motion.getAttribute('dur') ?? '0');
    svg.setCurrentTime(duration * 0.2);
    const firstX = dot.getCTM()?.e;
    svg.setCurrentTime(duration * 0.8);
    const lastX = dot.getCTM()?.e;
    if (firstX === undefined || lastX === undefined) throw new Error('SVG motion transform unavailable');
    return { firstX, lastX };
  });
  expect(travel.firstX - travel.lastX).toBeGreaterThan(20);

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(returnDot).toBeHidden();
  await expect(page.getByTestId('wire-current-flow-badge-source_return')).toBeVisible();

  await page.getByRole('button', { name: /^Pause$/ }).click();
  await expect(page.locator('[data-testid^="wire-current-dot-"]')).toHaveCount(0);
});
