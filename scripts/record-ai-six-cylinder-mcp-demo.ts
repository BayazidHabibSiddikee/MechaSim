/** Records a real Codex AI session selecting and exporting the MTE 3205 example through MechaSim MCP. */
import { execFile, spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { join, resolve, dirname } from 'node:path';
import { createInterface } from 'node:readline';
import { promisify } from 'node:util';
import { chromium } from '@playwright/test';

const repo = process.cwd();
const output = resolve(process.argv[2] ?? 'docs/ai-assisted-six-cylinder-codex-demo.mp4');
const temp = resolve(repo, 'test-results/ai-six-cylinder-mcp-demo');
const url = 'http://127.0.0.1:4180';
const codex = process.env.CODEX_CLI ?? 'codex';
const run = promisify(execFile);
const exampleId = 'mte3205_carton_packaging_machine';
const expectedTitle = 'MTE 3205: 6-Cylinder Carton Packaging Machine (PLC 16I/16O)';

type ExportedCircuit = { fileName: string; contents: string; circuit: { components: unknown[]; connections: unknown[] } };
type JsonEvent = {
  type?: string;
  item?: {
    type?: string;
    tool?: string;
    text?: string;
    result?: { content?: Array<{ type: string; text?: string }> };
    error?: { message?: string };
  };
};

async function waitForServer() {
  const deadline = Date.now() + 45_000;
  while (Date.now() < deadline) {
    try { if ((await fetch(url)).ok) return; } catch { /* Vite is starting. */ }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('Vite did not start on port 4180');
}

async function main() {
  await mkdir(temp, { recursive: true });
  await mkdir(dirname(output), { recursive: true });
  const vite = spawn('node_modules/.bin/vite', ['--host', '127.0.0.1', '--port', '4180', '--strictPort'], {
    cwd: repo,
    stdio: 'ignore',
  });
  let agent: ReturnType<typeof spawn> | undefined;
  let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;
  try {
    await waitForServer();
    browser = await chromium.launch({ headless: true, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-webgl'] });
    const context = await browser.newContext({
      viewport: { width: 1920, height: 1080 },
      recordVideo: { dir: temp, size: { width: 1920, height: 1080 } },
    });
    const page = await context.newPage();
    await page.goto(url);
    await page.getByTestId('circuit-canvas').waitFor();
    await page.getByRole('combobox', { name: 'Simulation mode' }).selectOption('pneumatic');
    await page.getByRole('button', { name: 'File', exact: true }).click();
    await page.getByRole('button', { name: 'New Circuit (.ct)' }).click();
    const tabs = page.getByRole('tablist', { name: 'Open circuits' }).getByRole('tab');
    for (let index = await tabs.count() - 2; index >= 0; index--) {
      await tabs.nth(index).getByRole('button', { name: 'Close circuit tab' }).click();
    }
    await page.waitForFunction(() => document.querySelectorAll('[data-testid^="canvas-component-"]').length === 0);
    await page.evaluate(() => {
      const panel = document.createElement('aside');
      panel.id = 'ai-six-cylinder-overlay';
      panel.setAttribute('aria-label', 'Codex AI using the MechaSim MCP server; explanatory video overlay');
      panel.style.cssText = 'position:fixed;z-index:2147483647;right:30px;bottom:42px;width:480px;padding:20px 22px;border:1px solid #63d8cd;border-radius:16px;background:rgba(8,20,31,.96);color:#ecfbff;font:18px/1.45 system-ui;box-shadow:0 18px 60px #0009;pointer-events:none';
      panel.innerHTML = '<div style="color:#7ce4d6;font-size:13px;letter-spacing:.12em;font-weight:700">CODEX AI SESSION · MECHASIM MCP · TIME-LAPSED VIDEO OVERLAY</div><div id="ai-six-title" style="margin-top:10px;font-size:22px;font-weight:750">Loading the six-cylinder packaging example</div><div id="ai-six-detail" style="margin-top:6px;color:#c5d5df;font-size:15px">Request: find and load the MTE 3205 example using MechaSim MCP</div><div style="display:flex;gap:12px;margin-top:16px"><div style="flex:1;border-radius:10px;background:#102b39;padding:10px"><div style="font-size:12px;color:#92aebd">COMPONENTS</div><div id="ai-six-components" style="font-size:24px;font-weight:750">0 / 61</div></div><div style="flex:1;border-radius:10px;background:#102b39;padding:10px"><div style="font-size:12px;color:#92aebd">CONNECTIONS</div><div id="ai-six-connections" style="font-size:24px;font-weight:750">0 / 94</div></div></div><div id="ai-six-tool" style="margin-top:12px;color:#7ce4d6;font-size:14px">Codex AI connecting to the local MCP server</div><div style="height:4px;background:#253c48;border-radius:8px;margin-top:10px;overflow:hidden"><div id="ai-six-progress" style="height:100%;width:0;background:linear-gradient(90deg,#36b8c2,#8ae8bb);transition:width .2s linear"></div></div><div style="margin-top:10px;color:#93a9b4;font-size:12px">This floating panel visualizes actual Codex/MCP events; it is not part of MechaSim.</div>';
      document.body.append(panel);
    });

    const updateOverlay = async (title: string, detail: string, tool: string, components = 0, connections = 0) => page.evaluate((state) => {
      const titleEl = document.getElementById('ai-six-title');
      const detailEl = document.getElementById('ai-six-detail');
      const toolEl = document.getElementById('ai-six-tool');
      const componentEl = document.getElementById('ai-six-components');
      const connectionEl = document.getElementById('ai-six-connections');
      if (titleEl) titleEl.textContent = state.title;
      if (detailEl) detailEl.textContent = state.detail;
      if (toolEl) toolEl.textContent = state.tool;
      if (componentEl) componentEl.textContent = `${state.components} / 61`;
      if (connectionEl) connectionEl.textContent = `${state.connections} / 94`;
      const bar = document.getElementById('ai-six-progress');
      if (bar) bar.style.width = `${Math.min(100, ((state.components + state.connections) / 155) * 100)}%`;
    }, { title, detail, tool, components, connections });

    const args = [
      'exec', '--approve-for-me', '--ephemeral', '--json', '--model', 'gpt-6.2-sol', '-C', temp,
      '-c', 'mcp_servers.mechasim.command="node"',
      '-c', `mcp_servers.mechasim.args=["--import","tsx","${repo}/src/mcp/server.ts"]`,
      '-c', `mcp_servers.mechasim.cwd="${repo}"`,
      `Use only the MechaSim MCP server tools. First call list_circuit_examples and find the exact saved example titled "${expectedTitle}" with id "${exampleId}". Call load_circuit_example with that id to create the draft. Then call export_circuit and pass the returned circuit object to validate_circuit. Confirm the result is valid and contains exactly 61 components and 94 connections. Do not use shell tools, read or edit files, or call unrelated tools. Give a concise final status.`,
    ];
    agent = spawn(codex, args, { cwd: temp, stdio: ['ignore', 'pipe', 'pipe'], env: process.env });
    const agentClosed = new Promise<number | null>((resolve, reject) => {
      agent!.once('error', reject);
      agent!.once('close', resolve);
    });
    let stderr = '';
    agent.stderr.on('data', (chunk: Buffer) => { stderr = (stderr + chunk.toString()).slice(-12_000); });
    let exported: ExportedCircuit | undefined;
    let validated = false;
    let loadedCounts: { componentCount: number; connectionCount: number } | undefined;
    const toolSteps: string[] = [];

    for await (const line of createInterface({ input: agent.stdout! })) {
      let event: JsonEvent;
      try { event = JSON.parse(line) as JsonEvent; } catch { continue; }
      const item = event.item;
      if (item?.type === 'mcp_tool_call' && item.tool) {
        if (event.type === 'item.started') {
          await updateOverlay('Codex AI is loading the MTE 3205 example', 'Selecting a saved MechaSim circuit template', `${item.tool} · running`, loadedCounts?.componentCount, loadedCounts?.connectionCount);
        }
        if (event.type === 'item.completed') {
          if (item.error) throw new Error(`Codex MCP call ${item.tool} failed: ${item.error.message}`);
          const resultText = item.result?.content?.find((entry) => entry.type === 'text')?.text;
          if (item.tool === 'load_circuit_example' && resultText) {
            const loadResult = JSON.parse(resultText) as { componentCount: number; connectionCount: number; loaded: boolean; title: string };
            if (!loadResult.loaded || loadResult.title !== expectedTitle) throw new Error('Codex loaded a different example than requested');
            loadedCounts = { componentCount: loadResult.componentCount, connectionCount: loadResult.connectionCount };
          }
          if (item.tool === 'export_circuit') {
            if (!resultText) throw new Error('MCP export returned no circuit');
            exported = JSON.parse(resultText) as ExportedCircuit;
          }
          if (item.tool === 'validate_circuit') {
            const validation = JSON.parse(resultText) as { valid: boolean; errors?: string[] };
            if (!validation.valid) throw new Error(`MCP validation failed: ${(validation.errors ?? []).join('; ')}`);
            validated = true;
          }
          toolSteps.push(`${item.tool} ✓`);
          await updateOverlay(
            item.tool === 'validate_circuit' ? 'Codex AI validated the circuit' : 'Codex AI is loading the MTE 3205 example',
            item.tool === 'load_circuit_example' ? 'Loading the six-cylinder pneumatic line through MCP' : 'Using live MechaSim MCP tools',
            toolSteps.slice(-3).join('  ·  '),
            loadedCounts?.componentCount,
            loadedCounts?.connectionCount,
          );
        }
      }
    }
    const exitCode = await agentClosed;
    if (exitCode !== 0) throw new Error(`Codex MCP session exited ${exitCode}: ${stderr}`);
    if (!exported || !validated || !loadedCounts) throw new Error(`Codex did not complete the validated MCP workflow: ${stderr}`);
    if (exported.circuit.components.length !== 61 || exported.circuit.connections.length !== 94) {
      throw new Error('Codex MCP export did not contain the expected 61 components and 94 connections');
    }

    await page.locator('input[type="file"][multiple]').first().setInputFiles({
      name: exported.fileName,
      mimeType: 'application/json',
      buffer: Buffer.from(exported.contents),
    });
    await page.waitForFunction(() =>
      document.querySelectorAll('[data-testid^="canvas-component-"]').length === 61 &&
      document.querySelectorAll('[data-testid^="wire-path-"]').length === 94,
    { timeout: 30_000 });
    const startCycle = page.getByTestId('canvas-component-mte_start');
    if (!(await startCycle.isVisible())) throw new Error('Imported example components are not visible on the active canvas');
    await page.getByTestId('canvas-fit-view-btn').click();
    await updateOverlay('Codex AI circuit imported', 'MTE 3205 · pneumatic · PLC 16I/16O', '61 components · 94 connections · schema valid', 61, 94);
    await page.waitForTimeout(2200);
    const video = page.video();
    await page.getByRole('button', { name: 'Run', exact: true }).click();
    await page.getByTestId('tool-toggle-button').click();
    await startCycle.click();
    await page.waitForFunction(() => document.querySelector('footer')?.textContent?.includes('Start Cycle (I0.0) → ACTUATED'));
    if (!(await page.getByRole('button', { name: 'Pause', exact: true }).isVisible())) {
      throw new Error('The circuit did not enter the running state after pressing Run');
    }
    await updateOverlay('Codex AI started the packaging line', 'Actuated Start Cycle · six pneumatic cylinders · PLC simulation', 'Codex → MCP → validated .ct → MechaSim', 61, 94);
    await page.waitForTimeout(12_000);
    await page.waitForTimeout(1800);
    await page.evaluate(() => document.getElementById('ai-six-cylinder-overlay')?.remove());
    await page.waitForTimeout(900);
    await page.screenshot({ path: resolve(repo, 'docs/release/screenshots/ai-six-cylinder-mcp-build.png') });

    await context.close();
    if (!video) throw new Error('Playwright did not create a video recording');
    const webm = join(temp, 'ai-six-cylinder-mcp-demo.webm');
    await video.saveAs(webm);
    await run('ffmpeg', [
      '-y', '-loglevel', 'error', '-ss', '2', '-i', webm,
      '-filter_complex', "[0:v]trim=start=0:end=13.6,setpts=(PTS-STARTPTS)/2[intro];[0:v]trim=start=13.6:end=42.4,setpts=(PTS-STARTPTS)/5.76[build];[0:v]trim=start=42.4:end=59.64,setpts=(PTS-STARTPTS)/2[finish];[intro][build][finish]concat=n=3:v=1:a=0,fps=30,format=yuv420p,drawtext=font='DejaVu Sans':text='TIME-LAPSED AI SESSION':fontcolor=white:fontsize=16:box=1:boxcolor=black@0.65:boxborderw=6:x=18:y=h-text_h-18[out]",
      '-map', '[out]',
      '-r', '30', '-c:v', 'libx264',
      '-pix_fmt', 'yuv420p', '-crf', '23', '-preset', 'fast', '-movflags', '+faststart', output,
    ]);
    console.log(JSON.stringify({ output, model: 'gpt-6.2-sol', components: 61, connections: 94, validated, aiSession: true, startCycleActuated: true, speed: 'time-lapse' }));
  } finally {
    await browser?.close();
    if (agent && agent.exitCode === null && !agent.killed) agent.kill('SIGTERM');
    vite.kill('SIGTERM');
  }
}

main().catch((error) => { console.error(error); process.exitCode = 1; });
