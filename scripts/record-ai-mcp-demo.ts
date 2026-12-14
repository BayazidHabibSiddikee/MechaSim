/** Records a live Codex AI session using MechaSim's local MCP tools, then runs the exported circuit in the UI. */
import { execFile, spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { dirname, resolve } from 'node:path';
import { promisify } from 'node:util';
import { chromium } from '@playwright/test';

const repo = process.cwd();
const output = resolve(process.argv[2] ?? 'docs/ai-assisted-circuit-demo.mp4');
const temp = resolve(repo, 'test-results/ai-mcp-demo');
const url = 'http://127.0.0.1:4180';
const codex = process.env.CODEX_CLI ?? 'codex';
const run = promisify(execFile);

type ExportedCircuit = { fileName: string; contents: string };
type JsonEvent = { type?: string; item?: { type?: string; tool?: string; text?: string; result?: { content?: Array<{ type: string; text?: string }> }; error?: { message?: string } } };

async function waitForServer() {
  const deadline = Date.now() + 45_000;
  while (Date.now() < deadline) {
    try { if ((await fetch(url)).ok) return; } catch { /* Vite is starting. */ }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('Vite preview did not start on port 4180');
}

async function main() {
  await mkdir(temp, { recursive: true });
  await mkdir(dirname(output), { recursive: true });
  const vite = spawn('node_modules/.bin/vite', ['--host', '127.0.0.1', '--port', '4180', '--strictPort'], { cwd: repo, stdio: 'ignore' });
  let agent: ReturnType<typeof spawn> | undefined;
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  try {
    await waitForServer();
    browser = await chromium.launch({ headless: true, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl'] });
    const context = await browser.newContext({
      viewport: { width: 1600, height: 900 },
      recordVideo: { dir: temp, size: { width: 1600, height: 900 } },
    });
    const page = await context.newPage();
    await page.goto(url);
    await page.getByTestId('circuit-canvas').waitFor();
    await page.getByRole('combobox', { name: 'Simulation mode' }).selectOption('electrical');
    await page.getByRole('button', { name: 'File', exact: true }).click();
    await page.getByRole('button', { name: 'New Circuit (.ct)' }).click();
    await page.waitForFunction(() => document.querySelectorAll('[data-testid^="canvas-port-"]').length === 0);
    await page.evaluate(() => {
      const panel = document.createElement('aside');
      panel.id = 'ai-mcp-overlay';
      panel.setAttribute('aria-label', 'Live Codex AI session using MechaSim MCP');
      panel.style.cssText = 'position:fixed;z-index:2147483647;right:28px;top:62px;width:450px;padding:20px;border:1px solid #55c4dd;border-radius:14px;background:rgba(9,18,34,.97);color:#eaf8ff;font:18px/1.45 system-ui;box-shadow:0 18px 60px #0009;pointer-events:none';
  panel.innerHTML = '<div style="color:#6ee7ff;font-size:13px;letter-spacing:.1em">CODEX AI · LIVE MECHASIM MCP · TIME-LAPSED</div><div id="ai-mcp-title" style="margin-top:12px;font-weight:700">Building a validated 24 V circuit</div><div id="ai-mcp-detail" style="margin-top:7px;color:#b8cad9;font-size:15px">AI assistant connected to local MechaSim tools</div><ol id="ai-mcp-tools" style="margin:12px 0 0;padding-left:22px;color:#d8e7f2;font-size:14px;line-height:1.5"></ol>';
      document.body.append(panel);
    });
    const toolSteps: string[] = [];
    const updateOverlay = async (title: string, detail: string) => page.evaluate(({ title, detail, steps }) => {
      const heading = document.getElementById('ai-mcp-title');
      const caption = document.getElementById('ai-mcp-detail');
      const list = document.getElementById('ai-mcp-tools');
      if (heading) heading.textContent = title;
      if (caption) caption.textContent = detail;
      if (list) list.replaceChildren(...steps.map((step) => { const li = document.createElement('li'); li.textContent = step; return li; }));
    }, { title, detail, steps: toolSteps });

    const args = [
      'exec', '--approve-for-me', '--ephemeral', '--json', '--model', 'gpt-6.2-sol', '-C', temp,
      '-o', resolve(temp, 'agent-summary.md'),
      '-c', 'mcp_servers.mechasim.command="node"',
      '-c', `mcp_servers.mechasim.args=["--import","tsx","${repo}/src/mcp/server.ts"]`,
      '-c', `mcp_servers.mechasim.cwd="${repo}"`,
      'Use only the MechaSim MCP tools to build a safe, simple 24 V DC circuit with one 48 ohm resistor and a ground return. Discover components and ports, start the circuit, add the supply/resistor/ground, connect a closed series loop, run ERC/coverage and schema validation, then export the .ct. Do not edit source files. Report the tool sequence and validation result.'
    ];
    agent = spawn(codex, args, { cwd: temp, stdio: ['ignore', 'pipe', 'pipe'], env: process.env, detached: true });
    const agentClosed = new Promise<number | null>((resolve) => agent.once('close', resolve));
    let stderr = '';
    agent.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString().slice(0, 6000); });
    let exported: ExportedCircuit | undefined;
    for await (const line of createInterface({ input: agent.stdout! })) {
      let event: JsonEvent;
      try { event = JSON.parse(line) as JsonEvent; } catch { continue; }
      const item = event.item;
      if (item?.type === 'mcp_tool_call' && item.tool) {
        if (event.type === 'item.started') await updateOverlay('AI is calling MechaSim MCP', item.tool);
        if (event.type === 'item.completed') {
          if (item.error) throw new Error(`MCP ${item.tool} failed: ${item.error.message}`);
          toolSteps.push(`${item.tool} ✓`);
          await updateOverlay(item.tool === 'export_circuit' ? 'Circuit exported from MCP' : 'AI is building the circuit', item.tool);
          if (item.tool === 'export_circuit') {
            const text = item.result?.content?.find((entry) => entry.type === 'text')?.text;
            if (!text) throw new Error('MCP export returned no text');
            exported = JSON.parse(text) as ExportedCircuit;
          }
        }
      } else if (item?.type === 'agent_message' && event.type === 'item.completed' && item.text) {
        await updateOverlay('Codex AI · circuit reasoning', item.text.replace(/\s+/g, ' ').slice(0, 115));
      }
    }
    const exitCode = await agentClosed;
    if (exitCode !== 0) throw new Error(`Codex MCP run exited ${exitCode}: ${stderr}`);
    if (!exported) throw new Error(`Codex finished without exporting a circuit: ${stderr}`);

    await writeFile(resolve(temp, exported.fileName), exported.contents);
    await page.locator('input[type="file"][multiple]').first().setInputFiles({ name: exported.fileName, mimeType: 'application/json', buffer: Buffer.from(exported.contents) });
    await page.waitForFunction(() => document.querySelectorAll('[data-testid^="canvas-component-"]').length === 3, { timeout: 15_000 });
    await page.waitForFunction(() => document.querySelectorAll('[data-testid^="canvas-port-"]').length >= 5, { timeout: 15_000 });
    const circuitTabs = page.getByRole('tablist', { name: 'Open circuits' }).getByRole('tab');
    const targetTab = exported.fileName.replace(/\.ct$/i, '').toLowerCase();
    for (let index = await circuitTabs.count() - 1; index >= 0; index--) {
      const tab = circuitTabs.nth(index);
      if (!(await tab.innerText()).toLowerCase().includes(targetTab)) {
        await tab.getByRole('button', { name: 'Close circuit tab' }).click();
      }
    }
    await page.getByTestId('circuit-canvas').click({ position: { x: 30, y: 30 } });
    await updateOverlay('MCP circuit imported', '24 V supply · 48 Ω resistor · closed ground return');
    await page.waitForTimeout(1200);
    await page.evaluate(() => document.getElementById('ai-mcp-overlay')?.remove());
    await page.getByRole('button', { name: /^Run$/ }).click();
    await page.waitForTimeout(3500);
    await page.screenshot({ path: resolve(repo, 'docs/release/screenshots/mcp-built-circuit.png') });
    const video = page.video();
    await context.close();
    if (!video) throw new Error('No video was recorded');
    const webm = resolve(temp, 'ai-mcp-demo.webm');
    await video.saveAs(webm);
    await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', webm, '-vf', "setpts=0.65*PTS,drawtext=font='DejaVu Sans':text='TIME-LAPSED 1.54x':fontcolor=white:fontsize=18:box=1:boxcolor=black@0.65:boxborderw=7:x=w-text_w-18:y=h-text_h-18", '-r', '25', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '18', '-preset', 'fast', '-movflags', '+faststart', output]);
    console.log(`Recorded ${output}`);
  } finally {
    await browser?.close();
    if (agent && !agent.killed) agent.kill('SIGTERM');
    vite.kill('SIGTERM');
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
