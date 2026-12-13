import { expect, test } from '@playwright/test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

test('an MCP-built circuit opens in the MechaSim workbench', async ({ page }) => {
  const client = new Client({ name: 'mechasim-browser-test', version: '1.0.0' });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ['--import', 'tsx', 'src/mcp/server.ts'],
    cwd: process.cwd(),
    stderr: 'pipe',
  });

  try {
    await client.connect(transport);
    await client.callTool({ name: 'start_circuit', arguments: { name: 'AI Lamp Demo', mode: 'electrical' } });
    await client.callTool({ name: 'add_component', arguments: { type: 'dc_supply', id: 'source', x: 80, y: 160, properties: { voltage: 24 } } });
    await client.callTool({ name: 'add_component', arguments: { type: 'lamp', id: 'lamp', x: 280, y: 160 } });
    await client.callTool({ name: 'add_component', arguments: { type: 'ground', id: 'ground', x: 480, y: 160 } });
    await client.callTool({ name: 'connect_components', arguments: { fromComponent: 'source', fromPort: '+', toComponent: 'lamp', toPort: 'A' } });
    await client.callTool({ name: 'connect_components', arguments: { fromComponent: 'lamp', fromPort: 'K', toComponent: 'ground', toPort: 'G' } });
    await client.callTool({ name: 'connect_components', arguments: { fromComponent: 'source', fromPort: '-', toComponent: 'ground', toPort: 'G' } });

    const response = await client.callTool({ name: 'export_circuit', arguments: {} });
    expect(response.isError).not.toBe(true);
    const text = response.content.find(item => item.type === 'text');
    expect(text?.type).toBe('text');
    if (text?.type !== 'text') throw new Error('MCP export returned no circuit data');
    const file = JSON.parse(text.text) as { fileName: string; contents: string };

    await page.goto('/');
    await page.locator('input[type="file"][multiple]').first().setInputFiles({
      name: file.fileName,
      mimeType: 'application/json',
      buffer: Buffer.from(file.contents),
    });

    await expect(page.getByTestId('circuit-canvas')).toBeVisible();
    await expect(page.getByTestId('canvas-port-source-+')).toBeVisible();
    await expect(page.getByTestId('canvas-port-lamp-A')).toBeVisible();
    await expect(page.getByTestId('canvas-port-ground-G')).toBeVisible();
    await expect(page.locator('[data-testid^="wire-path-"]')).toHaveCount(3);
    await expect(page.locator('header').first()).toContainText('AI Lamp Demo');
  } finally {
    await client.close();
  }
});
