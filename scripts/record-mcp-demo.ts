/** Records real MCP tool calls and a Chromium workbench import for a factual demo. */
import { spawn, execFile } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { join, resolve, dirname } from 'node:path';
import { promisify } from 'node:util';
import { chromium } from '@playwright/test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const run = promisify(execFile);
const output = resolve(process.argv[2] ?? '../mechasim-mcp-demo.mp4');
const temporaryDirectory = resolve(process.cwd(), 'test-results/mcp-demo-recording');
const url = 'http://127.0.0.1:4180';

async function waitForServer() {
  const deadline = Date.now() + 45_000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch { /* Vite is still starting. */ }
    await new Promise(r => setTimeout(r, 250));
  }
  throw new Error('The Vite preview did not start on port 4180');
}

async function main() {
  await mkdir(temporaryDirectory, { recursive: true });
  await mkdir(dirname(output), { recursive: true });
  const vite = spawn('node_modules/.bin/vite', ['--host', '127.0.0.1', '--port', '4180', '--strictPort'], {
    cwd: process.cwd(), stdio: 'ignore',
  });
  const client = new Client({ name: 'mechasim-demo-recorder', version: '1.0.0' });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ['--import', 'tsx', 'src/mcp/server.ts'],
    cwd: process.cwd(),
    stderr: 'pipe',
  });
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  try {
    await waitForServer();
    browser = await chromium.launch({ headless: true, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl'] });
    const context = await browser.newContext({
      viewport: { width: 1600, height: 900 },
      recordVideo: { dir: temporaryDirectory, size: { width: 1600, height: 900 } },
    });
    const page = await context.newPage();
    const recordingStartedAt = Date.now();
    await page.goto(url);
    await page.getByTestId('circuit-canvas').waitFor();
    await page.getByRole('combobox', { name: 'Simulation mode' }).selectOption('electrical');
    await page.getByRole('button', { name: 'File', exact: true }).click();
    await page.getByRole('button', { name: 'New Circuit (.ct)' }).click();
    await page.waitForFunction(() => document.querySelectorAll('[data-testid^="canvas-port-"]').length === 0);
    await page.evaluate(() => {
      const panel = document.createElement('div');
      panel.id = 'mcp-demo-overlay';
      panel.setAttribute('aria-label', 'Demo overlay showing real MCP tool calls');
      panel.style.cssText = 'position:fixed;z-index:2147483647;right:24px;top:65px;width:430px;padding:20px;border:1px solid #55c4dd;border-radius:12px;background:rgba(9,18,34,.96);color:#eaf8ff;font:18px/1.4 system-ui;box-shadow:0 18px 60px #0009;pointer-events:none';
      panel.innerHTML = '<div style="color:#6ee7ff;font-size:13px;letter-spacing:.1em">DEMO OVERLAY · MCP TOOL CALLS</div><div id="mcp-demo-step" style="margin-top:12px;font-weight:700">MechaSim circuit drafting</div><div id="mcp-demo-detail" style="margin-top:8px;color:#b8cad9;font-size:15px">Prepared MCP workflow</div><ol id="mcp-demo-progress" style="margin:12px 0 0;padding-left:22px;color:#d8e7f2;font-size:14px;line-height:1.55"></ol>';
      document.body.append(panel);
    });
    const trimSeconds = Math.max(0, (Date.now() - recordingStartedAt) / 1000 - 0.5);
    const caption = async (step: string, detail: string, holdMs = 650) => {
      await page.evaluate(({ step, detail }) => {
        const title = document.getElementById('mcp-demo-step');
        const sub = document.getElementById('mcp-demo-detail');
        if (title) title.textContent = step;
        if (sub) sub.textContent = detail;
      }, { step, detail });
      await page.waitForTimeout(holdMs);
    };
    const completedSteps: string[] = [];
    const call = async (name: string, args: Record<string, unknown>, detail: string) => {
      const result = await client.callTool({ name, arguments: args });
      if (result.isError) throw new Error(`${name} failed: ${JSON.stringify(result.content)}`);
      await caption(name, detail);
      completedSteps.push(detail);
      await page.evaluate((steps) => {
        const list = document.getElementById('mcp-demo-progress');
        if (!list) return;
        list.replaceChildren(...steps.map((step) => {
          const item = document.createElement('li');
          item.textContent = step;
          return item;
        }));
      }, completedSteps);
      return result;
    };

    await caption('MechaSim · Simulation to Creation', 'MCP circuit drafting · prepared demo workflow', 900);
    await client.connect(transport);
    await caption('MCP connected', 'Building a 24 V lamp circuit', 600);
    await call('start_circuit', { name: 'AI Lamp Demo', mode: 'electrical' }, 'New electrical schematic');
    await call('add_component', { type: 'dc_supply', id: 'source', x: 80, y: 160, properties: { voltage: 24 } }, '24 V DC supply');
    await call('add_component', { type: 'lamp', id: 'lamp', x: 280, y: 160 }, 'Lamp');
    await call('add_component', { type: 'ground', id: 'ground', x: 480, y: 160 }, 'Ground');
    await call('connect_components', { fromComponent: 'source', fromPort: '+', toComponent: 'lamp', toPort: 'A' }, 'Supply + → lamp A');
    await call('connect_components', { fromComponent: 'lamp', fromPort: 'K', toComponent: 'ground', toPort: 'G' }, 'Lamp K → ground');
    await call('connect_components', { fromComponent: 'source', fromPort: '-', toComponent: 'ground', toPort: 'G' }, 'Supply − → ground');
    const exported = await call('export_circuit', {}, 'Validated .ct file');
    const text = exported.content.find(item => item.type === 'text');
    if (text?.type !== 'text') throw new Error('MCP returned no circuit file');
    const file = JSON.parse(text.text) as { fileName: string; contents: string };
    await page.locator('input[type="file"][multiple]').first().setInputFiles({
      name: file.fileName, mimeType: 'application/json', buffer: Buffer.from(file.contents),
    });
    await page.getByTestId('canvas-port-source-+').waitFor();
    await page.getByTestId('canvas-port-lamp-A').waitFor();
    await page.getByTestId('canvas-port-ground-G').waitFor();
    const wireCount = await page.locator('[data-testid^="wire-path-"]').count();
    if (wireCount !== 3) throw new Error(`Expected 3 MCP-generated wires, found ${wireCount}`);
    const tabs = page.getByRole('tablist', { name: 'Open circuits' }).getByRole('tab');
    if (await tabs.count() > 1) {
      for (let index = await tabs.count() - 1; index >= 0; index--) {
        const tab = tabs.nth(index);
        if (!(await tab.innerText()).toLowerCase().includes('ai-lamp-demo')) {
          await tab.getByRole('button', { name: 'Close circuit tab' }).click();
        }
      }
    }
    await caption('Imported into MechaSim', '3 components · 3 wires · editable schematic', 1500);
    await page.evaluate(() => document.getElementById('mcp-demo-overlay')?.remove());
    await page.getByRole('button', { name: /^Run$/ }).click();
    await page.waitForTimeout(3500);
    await page.screenshot({ path: resolve('docs/release/screenshots/mcp-built-circuit.png') });
    const video = page.video();
    await context.close();
    if (!video) throw new Error('Playwright video recording was not created');
    const webm = join(temporaryDirectory, 'mcp-demo.webm');
    await video.saveAs(webm);
    // Playwright records setup; trim to shortly before the first branded overlay.
    await run('ffmpeg', ['-y', '-ss', trimSeconds.toFixed(2), '-i', webm, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-preset', 'medium', '-movflags', '+faststart', output]);
    const screenshots = await browser.newContext({ viewport: { width: 1600, height: 900 } });
    const capturePage = await screenshots.newPage();
    await capturePage.goto(url);
    await capturePage.getByTestId('circuit-canvas').waitFor();
    await capturePage.screenshot({ path: resolve('docs/release/screenshots/workbench-start.png') });
    await capturePage.setViewportSize({ width: 1024, height: 680 });
    await capturePage.waitForTimeout(500);
    await capturePage.screenshot({ path: resolve('docs/release/screenshots/minimum-window.png') });
    await capturePage.setViewportSize({ width: 1600, height: 900 });
    await capturePage.waitForTimeout(250);
    await capturePage.getByTestId('header-open-power-fft-btn').click();
    await capturePage.getByTestId('power-electronics-modal').waitFor();
    await capturePage.screenshot({ path: resolve('docs/release/screenshots/fft-analysis.png') });
    await capturePage.getByTestId('power-modal-close-btn').click();
    await capturePage.getByTestId('header-open-pcb-btn').click();
    await capturePage.getByTestId('pcb-workbench-modal').waitFor();
    await capturePage.screenshot({ path: resolve('docs/release/screenshots/pcb-source-warning.png') });
    await capturePage.getByTestId('pcb-mode-inspect-btn').click();
    await capturePage.getByTestId('pcb-load-sample-esp32-btn').click();
    await capturePage.getByTestId('pcb-board-svg').waitFor();
    await capturePage.screenshot({ path: resolve('docs/release/screenshots/pcb-workbench.png') });
    await capturePage.goto(url);
    await capturePage.getByRole('button', { name: 'Examples' }).click();
    await capturePage.getByText('Electro-Hydraulic Solenoid Control', { exact: true }).click();
    await capturePage.getByTestId('header-open-pcb-btn').click();
    await capturePage.getByTestId('pcb-mode-create-btn').click();
    await capturePage.locator('[data-testid^="pcb-footprint-"]').first().click();
    await capturePage.getByRole('spinbutton', { name: 'Footprint X position (mm)' }).waitFor();
    await capturePage.screenshot({ path: resolve('docs/release/screenshots/pcb-editor-controls.png') });
    await screenshots.close();
    console.log(output);
  } finally {
    await client.close();
    await browser?.close();
    vite.kill('SIGTERM');
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
