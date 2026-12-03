import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { CIRCUIT_PRESETS } from '../presets/circuits';
import { parseCtFile, serializeCtFile } from '../core/filesystem/ctFormat';
import { buildBoxTriangles } from '../core/cad/stepParser';
import type { ImportedCadModel } from '../core/cad/types';
import {
  sanitizeDownloadFilename,
  toStandaloneArrayBuffer,
  triggerBinaryDownload,
  triggerBlobDownload,
  triggerTextDownload,
} from '../utils/download';
import {
  downloadExported3DModel,
  exportCadModelTo3DModel,
  exportCircuitAssemblyTo3DModel,
  exportLiveSceneTo3DModel,
  sanitize3DModelFilename,
} from '../utils/export3dModel';

// GLTFExporter uses FileReader.readAsArrayBuffer (.glb) and FileReader.readAsDataURL (.gltf),
// which aren't defined in bare Node Vitest.
class NodeBlobFileReaderShim {
  public result: ArrayBuffer | string | null = null;
  public onloadend: (() => void) | null = null;
  public onload: (() => void) | null = null;
  public onerror: ((err: unknown) => void) | null = null;

  readAsArrayBuffer(blob: Blob): void {
    blob
      .arrayBuffer()
      .then((buf) => {
        this.result = buf;
        this.onload?.();
        this.onloadend?.();
      })
      .catch((err) => {
        this.onerror?.(err);
      });
  }

  readAsDataURL(blob: Blob): void {
    blob
      .arrayBuffer()
      .then((buf) => {
        const mime = blob.type || 'application/octet-stream';
        const bytes = new Uint8Array(buf);
        let binary = '';
        for (let i = 0; i < bytes.length; i += 1) {
          binary += String.fromCharCode(bytes[i]);
        }
        const b64 = btoa(binary);
        this.result = `data:${mime};base64,${b64}`;
        this.onload?.();
        this.onloadend?.();
      })
      .catch((err) => {
        this.onerror?.(err);
      });
  }
}

function makeSampleCadModel(): ImportedCadModel {
  const { positions } = buildBoxTriangles(-50, 0, -30, 50, 40, 30);
  return {
    id: 'cad_test_manifold',
    name: 'Test Hydraulic Manifold',
    fileName: 'manifold.step',
    sourceApp: 'exchange',
    format: 'step',
    fidelity: 'step_brep_tessellated',
    fileSize: 4096,
    importedAt: '2026-12-03T00:00:00.000Z',
    metadata: {
      software: 'ISO STEP AP214',
      partCount: 1,
      triangleCount: Math.floor(positions.length / 9),
      edgeCount: 12,
      boundingBox: {
        min: [-50, 0, -30],
        max: [50, 40, 30],
        size: [100, 40, 60],
      },
      notes: [],
    },
    assemblyTree: [{ id: 'root', name: 'Manifold', type: 'solid' }],
    meshes: [
      {
        name: 'Manifold_Block',
        positions,
        colorHex: '#3b82f6',
      },
    ],
    transform: { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, scale: 1 },
    unitSystem: 'mm',
    materialFinish: 'anodized_aluminum',
    wireframeOverlay: false,
    visible: true,
    linkedComponentId: null,
    kinematicLink: 'static',
  };
}

describe('download utilities (.ct / .glb / .prj safe downloads)', () => {
  const originalDocument = globalThis.document;
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    if (originalDocument === undefined) {
      delete (globalThis as Record<string, unknown>).document;
    } else {
      globalThis.document = originalDocument;
    }
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  });

  it('sanitizes filenames cleanly while preserving exact extensions', () => {
    expect(sanitizeDownloadFilename('My Circuit: Rev 2!', 'ct')).toBe('My_Circuit_Rev_2.ct');
    expect(sanitizeDownloadFilename('pump_rig.ct', 'ct')).toBe('pump_rig.ct');
    expect(sanitize3DModelFilename('3-Phase Drive / Assembly', 'glb')).toBe(
      '3-Phase_Drive_Assembly.glb'
    );
    expect(sanitize3DModelFilename('   ', 'stl')).toBe('mechasim_3d_assembly.stl');
  });

  it('slices DataView/Uint8Array views cleanly into standalone ArrayBuffers', () => {
    const backing = new Uint8Array([99, 99, 10, 20, 30, 40, 88, 88]);
    const view = new DataView(backing.buffer, 2, 4);
    const sliced = toStandaloneArrayBuffer(view);
    expect(sliced.byteLength).toBe(4);
    expect(Array.from(new Uint8Array(sliced))).toEqual([10, 20, 30, 40]);
  });

  it('appends anchor to document.body, clicks it, and defers URL.revokeObjectURL', () => {
    const appendedChildren: unknown[] = [];
    const removedChildren: unknown[] = [];
    const clickSpy = vi.fn();

    const fakeAnchor = {
      href: '',
      download: '',
      rel: '',
      style: { display: '' },
      parentNode: null as unknown,
      click: clickSpy,
    };

    const fakeBody = {
      appendChild: vi.fn((node: typeof fakeAnchor) => {
        node.parentNode = fakeBody;
        appendedChildren.push(node);
      }),
      removeChild: vi.fn((node: typeof fakeAnchor) => {
        node.parentNode = null;
        removedChildren.push(node);
      }),
    };

    (globalThis as unknown as { document: unknown }).document = {
      body: fakeBody,
      createElement: vi.fn(() => fakeAnchor),
    };

    const createUrlSpy = vi.fn(() => 'blob:mechasim-test-url');
    const revokeUrlSpy = vi.fn();
    URL.createObjectURL = createUrlSpy;
    URL.revokeObjectURL = revokeUrlSpy;

    const ok = triggerBlobDownload(
      new Blob(['{"hello":1}'], { type: 'application/octet-stream' }),
      'hydraulic_rig.ct'
    );

    expect(ok).toBe(true);
    expect(createUrlSpy).toHaveBeenCalledTimes(1);
    expect(fakeBody.appendChild).toHaveBeenCalledTimes(1);
    expect(appendedChildren[0]).toBe(fakeAnchor);
    expect(fakeAnchor.download).toBe('hydraulic_rig.ct');
    expect(fakeAnchor.href).toBe('blob:mechasim-test-url');
    expect(clickSpy).toHaveBeenCalledTimes(1);

    // Crucial: URL must NOT be revoked synchronously so browser/iframe downloads succeed
    expect(revokeUrlSpy).not.toHaveBeenCalled();

    vi.advanceTimersByTime(500);
    expect(fakeBody.removeChild).toHaveBeenCalledTimes(1);
    expect(removedChildren[0]).toBe(fakeAnchor);
    expect(revokeUrlSpy).not.toHaveBeenCalled();

    vi.advanceTimersByTime(65_000);
    expect(revokeUrlSpy).toHaveBeenCalledWith('blob:mechasim-test-url');
  });

  it('supports .ct serialization round-trip and text/binary download helpers', () => {
    const preset = CIRCUIT_PRESETS[0];
    const ctText = serializeCtFile(preset.data);
    const parsed = parseCtFile(ctText, 'test_circuit.ct');
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) throw new Error(parsed.error);
    expect(parsed.data.name).toBe(preset.data.name);
    expect(parsed.data.components.length).toBe(preset.data.components.length);
    expect(parsed.data.connections.length).toBe(preset.data.connections.length);

    const createdAnchors: Array<{ download: string; href: string; click: () => void }> = [];
    const fakeBody = {
      appendChild: vi.fn(),
      removeChild: vi.fn(),
    };
    (globalThis as unknown as { document: unknown }).document = {
      body: fakeBody,
      createElement: vi.fn(() => {
        const a = {
          href: '',
          download: '',
          rel: '',
          style: { display: '' },
          parentNode: fakeBody,
          click: vi.fn(),
        };
        createdAnchors.push(a);
        return a;
      }),
    };
    URL.createObjectURL = vi.fn((blob: Blob) => `blob:size-${blob.size}`);
    URL.revokeObjectURL = vi.fn();

    expect(triggerTextDownload(ctText, 'test_circuit.ct', 'application/octet-stream')).toBe(true);
    expect(
      triggerBinaryDownload(new Uint8Array([0x50, 0x4b, 0x03, 0x04]), 'project_bundle.prj', 'application/zip')
    ).toBe(true);

    expect(createdAnchors.map((a) => a.download)).toEqual(['test_circuit.ct', 'project_bundle.prj']);
    expect(createdAnchors[0].click).toHaveBeenCalledTimes(1);
    expect(createdAnchors[1].click).toHaveBeenCalledTimes(1);
  });
});

describe('3D model exporters (.glb, .gltf, .stl, .obj)', () => {
  const originalFileReader = globalThis.FileReader;

  beforeEach(() => {
    if (typeof globalThis.FileReader === 'undefined') {
      (globalThis as unknown as { FileReader: unknown }).FileReader = NodeBlobFileReaderShim;
    }
  });

  afterEach(() => {
    if (originalFileReader === undefined) {
      delete (globalThis as Record<string, unknown>).FileReader;
    } else {
      globalThis.FileReader = originalFileReader;
    }
  });

  it('exports a circuit assembly + CAD model as binary .glb with valid glTF 2.0 magic header', async () => {
    const preset = CIRCUIT_PRESETS[0];
    const cadModel = makeSampleCadModel();
    const artifact = await exportCircuitAssemblyTo3DModel(
      {
        components: preset.data.components,
        connections: preset.data.connections,
        cadModels: [cadModel],
        circuitName: 'Hydraulic Press Assembly',
      },
      'glb'
    );

    expect(artifact.format).toBe('glb');
    expect(artifact.filename).toBe('Hydraulic_Press_Assembly.glb');
    expect(artifact.mimeType).toBe('model/gltf-binary');
    expect(artifact.meshCount).toBeGreaterThan(0);
    expect(artifact.data).toBeInstanceOf(ArrayBuffer);

    const buffer = artifact.data as ArrayBuffer;
    expect(buffer.byteLength).toBeGreaterThan(100);
    const headerView = new DataView(buffer);
    // Little-endian 'glTF' = 0x46546c67, version = 2
    expect(headerView.getUint32(0, true)).toBe(0x46546c67);
    expect(headerView.getUint32(4, true)).toBe(2);
    expect(headerView.getUint32(8, true)).toBe(buffer.byteLength);
  });

  it('exports a circuit assembly as JSON .gltf, binary .stl, and ASCII .obj', async () => {
    const preset = CIRCUIT_PRESETS[0];

    const gltf = await exportCircuitAssemblyTo3DModel(
      {
        components: preset.data.components,
        connections: preset.data.connections,
        circuitName: 'Twin Demo',
      },
      'gltf'
    );
    expect(gltf.filename).toBe('Twin_Demo.gltf');
    expect(typeof gltf.data).toBe('string');
    const gltfJson = JSON.parse(gltf.data as string) as {
      asset?: { version?: string };
      meshes?: unknown[];
    };
    expect(gltfJson.asset?.version).toBe('2.0');
    expect((gltfJson.meshes ?? []).length).toBeGreaterThan(0);

    const stl = await exportCircuitAssemblyTo3DModel(
      {
        components: preset.data.components,
        connections: preset.data.connections,
        circuitName: 'Twin Demo',
      },
      'stl'
    );
    expect(stl.filename).toBe('Twin_Demo.stl');
    expect(stl.data).toBeInstanceOf(ArrayBuffer);
    expect((stl.data as ArrayBuffer).byteLength).toBeGreaterThan(84);

    const obj = await exportCircuitAssemblyTo3DModel(
      {
        components: preset.data.components,
        connections: preset.data.connections,
        circuitName: 'Twin Demo',
      },
      'obj'
    );
    expect(obj.filename).toBe('Twin_Demo.obj');
    expect(typeof obj.data).toBe('string');
    expect(obj.data as string).toContain('v ');
    expect(obj.data as string).toContain('f ');
  });

  it('exports an individual ImportedCadModel to .glb and .stl', async () => {
    const cadModel = makeSampleCadModel();
    const glb = await exportCadModelTo3DModel(cadModel, 'glb');
    expect(glb.filename).toBe('Test_Hydraulic_Manifold.glb');
    expect(glb.meshCount).toBe(1);
    expect((glb.data as ArrayBuffer).byteLength).toBeGreaterThan(100);

    const stl = await exportCadModelTo3DModel(cadModel, 'stl');
    expect(stl.filename).toBe('Test_Hydraulic_Manifold.stl');
    expect((stl.data as ArrayBuffer).byteLength).toBe(84 + 12 * 50);
  });

  it('filters out helper overlays, gizmos, and invisible objects when exporting a live Three.js scene', async () => {
    const root = new THREE.Group();
    const realPart = new THREE.Mesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ color: 0x38bdf8 })
    );
    realPart.name = 'RealValveBody';

    const helperOverlay = new THREE.Mesh(
      new THREE.BoxGeometry(2, 2, 2),
      new THREE.MeshBasicMaterial({ color: 0xff0000 })
    );
    helperOverlay.userData.isHelperOverlay = true;

    const gizmo = new THREE.Mesh(
      new THREE.SphereGeometry(0.5),
      new THREE.MeshBasicMaterial({ color: 0x00ff00 })
    );
    gizmo.userData.isGizmo = true;

    const hiddenMesh = new THREE.Mesh(
      new THREE.BoxGeometry(3, 3, 3),
      new THREE.MeshBasicMaterial({ color: 0xffff00 })
    );
    hiddenMesh.visible = false;

    root.add(realPart, helperOverlay, gizmo, hiddenMesh);

    const artifact = await exportLiveSceneTo3DModel(root, 'Live Filter Test', 'gltf');
    expect(artifact.meshCount).toBe(1);
    const parsed = JSON.parse(artifact.data as string) as { nodes?: Array<{ name?: string }> };
    const nodeNames = (parsed.nodes ?? []).map((n) => n.name);
    expect(nodeNames).toContain('RealValveBody');

    // Clean up geometries/materials created in test
    realPart.geometry.dispose();
    realPart.material.dispose();
    helperOverlay.geometry.dispose();
    helperOverlay.material.dispose();
    gizmo.geometry.dispose();
    gizmo.material.dispose();
    hiddenMesh.geometry.dispose();
    hiddenMesh.material.dispose();

    // Ensure downloadExported3DModel handles missing DOM cleanly without throwing
    expect(downloadExported3DModel(artifact)).toBe(false);
  });
});
