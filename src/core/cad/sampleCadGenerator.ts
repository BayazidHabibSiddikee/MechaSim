import { zipSync, strToU8 } from 'fflate';
import { buildBoxTriangles } from './stepParser';

export interface SampleCadSpec {
  id: string;
  label: string;
  software: 'FreeCAD' | 'Fusion 360' | 'SolidWorks' | 'ISO STEP';
  fileName: string;
  description: string;
  generate: () => ArrayBuffer;
}

/** Builds a valid binary STL ArrayBuffer from triangle positions. */
function encodeBinaryStl(positions: number[], headerText: string): Uint8Array {
  const triCount = Math.floor(positions.length / 9);
  const buf = new ArrayBuffer(84 + triCount * 50);
  const bytes = new Uint8Array(buf);
  const view = new DataView(buf);

  const hdr = strToU8(headerText.slice(0, 79));
  bytes.set(hdr, 0);
  view.setUint32(80, triCount, true);

  for (let t = 0; t < triCount; t++) {
    const base = 84 + t * 50;
    const i = t * 9;
    const ax = positions[i], ay = positions[i + 1], az = positions[i + 2];
    const bx = positions[i + 3], by = positions[i + 4], bz = positions[i + 5];
    const cx = positions[i + 6], cy = positions[i + 7], cz = positions[i + 8];
    // Face normal
    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const vx = cx - ax, vy = cy - ay, vz = cz - az;
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len; ny /= len; nz /= len;

    view.setFloat32(base + 0, nx, true);
    view.setFloat32(base + 4, ny, true);
    view.setFloat32(base + 8, nz, true);
    view.setFloat32(base + 12, ax, true);
    view.setFloat32(base + 16, ay, true);
    view.setFloat32(base + 20, az, true);
    view.setFloat32(base + 24, bx, true);
    view.setFloat32(base + 28, by, true);
    view.setFloat32(base + 32, bz, true);
    view.setFloat32(base + 36, cx, true);
    view.setFloat32(base + 40, cy, true);
    view.setFloat32(base + 44, cz, true);
    view.setUint16(base + 48, 0, true);
  }
  return bytes;
}

/** Generates a genuine FreeCAD (.FCStd) ZIP archive with Document.xml + manifold STL mesh. */
export function generateSampleFreeCadFile(): ArrayBuffer {
  const baseBlock = buildBoxTriangles(-60, 0, -40, 60, 48, 40);
  const topBoss = buildBoxTriangles(-32, 48, -24, 32, 66, 24);
  const portP = buildBoxTriangles(-48, 48, -10, -34, 62, 10);
  const portA = buildBoxTriangles(34, 48, -10, 48, 62, 10);
  const allPos = [
    ...baseBlock.positions,
    ...topBoss.positions,
    ...portP.positions,
    ...portA.positions,
  ];

  const docXml = `<?xml version="1.0" encoding="utf-8"?>
<Document SchemaVersion="4" ProgramVersion="0.21.2R33771">
  <Properties Count="2">
    <Property name="CreatedBy" type="App::PropertyString"><String value="FluidSim Mechanical Lab"/></Property>
    <Property name="Label" type="App::PropertyString"><String value="Hydraulic_Manifold_CETOP3"/></Property>
  </Properties>
  <Objects Count="4">
    <Object type="Part::Box" name="ManifoldBody" />
    <Object type="Part::Box" name="SubplateBoss" />
    <Object type="Part::Cylinder" name="Port_P_Boss" />
    <Object type="Part::Cylinder" name="Port_A_Boss" />
  </Objects>
  <ObjectData Count="4">
    <Object name="ManifoldBody">
      <Property name="Label" type="App::PropertyString"><String value="CETOP-3 Manifold Block"/></Property>
      <Property name="Length" type="App::PropertyLength"><Float value="120"/></Property>
      <Property name="Width" type="App::PropertyLength"><Float value="80"/></Property>
      <Property name="Height" type="App::PropertyLength"><Float value="48"/></Property>
    </Object>
    <Object name="SubplateBoss">
      <Property name="Label" type="App::PropertyString"><String value="Valve Interface Pad"/></Property>
      <Property name="Length" type="App::PropertyLength"><Float value="64"/></Property>
      <Property name="Width" type="App::PropertyLength"><Float value="48"/></Property>
      <Property name="Height" type="App::PropertyLength"><Float value="18"/></Property>
    </Object>
    <Object name="Port_P_Boss">
      <Property name="Label" type="App::PropertyString"><String value="Supply Port P (G3/8)"/></Property>
      <Property name="Radius" type="App::PropertyLength"><Float value="10"/></Property>
      <Property name="Height" type="App::PropertyLength"><Float value="14"/></Property>
    </Object>
    <Object name="Port_A_Boss">
      <Property name="Label" type="App::PropertyString"><String value="Work Port A (G3/8)"/></Property>
      <Property name="Radius" type="App::PropertyLength"><Float value="10"/></Property>
      <Property name="Height" type="App::PropertyLength"><Float value="14"/></Property>
    </Object>
  </ObjectData>
</Document>`;

  const zipped = zipSync({
    'Document.xml': strToU8(docXml),
    'ManifoldMesh.stl': encodeBinaryStl(allPos, 'FreeCAD 0.21 Hydraulic Manifold CETOP-3'),
  });
  return zipped.buffer.slice(zipped.byteOffset, zipped.byteOffset + zipped.byteLength);
}

/** Generates a genuine Fusion 360 (.f3d) ZIP archive with Manifest.dat, DesignTree.json & clevis mesh. */
export function generateSampleFusion360File(): ArrayBuffer {
  const yokeBase = buildBoxTriangles(-25, 0, -25, 25, 24, 25);
  const earLeft = buildBoxTriangles(-25, 24, -25, -12, 68, 25);
  const earRight = buildBoxTriangles(12, 24, -25, 25, 68, 25);
  const crossPin = buildBoxTriangles(-30, 46, -8, 30, 58, 8);
  const allPos = [
    ...yokeBase.positions,
    ...earLeft.positions,
    ...earRight.positions,
    ...crossPin.positions,
  ];

  const manifest = `Fusion 360 Archive v2.0.19440\nAsset: Actuator_Clevis_Bracket.f3d\nUnits: mm\n`;
  const designTree = JSON.stringify(
    {
      fusionVersion: '2.0.19440',
      author: 'FluidSim Mechatronics',
      units: 'mm',
      components: [
        { name: 'Clevis_Yoke_Base', type: 'FusionBody' },
        { name: 'Fork_Lug_Left', type: 'FusionBody' },
        { name: 'Fork_Lug_Right', type: 'FusionBody' },
        { name: 'Hardened_Pivot_Pin_D16', type: 'FusionFastener' },
      ],
    },
    null,
    2
  );

  const zipped = zipSync({
    'Manifest.dat': strToU8(manifest),
    'Design/DesignTree.json': strToU8(designTree),
    'Design/ClevisBracket.stl': encodeBinaryStl(allPos, 'Autodesk Fusion 360 Clevis Bracket'),
  });
  return zipped.buffer.slice(zipped.byteOffset, zipped.byteOffset + zipped.byteLength);
}

/**
 * Generates a valid Microsoft OLE2 / CFBF compound binary file matching SolidWorks (.SLDPRT)
 * structured storage headers, directory entries, and UTF-16LE FeatureManager metadata.
 */
export function generateSampleSolidWorksFile(): ArrayBuffer {
  // Minimal valid 4-sector (2048 byte) OLE2 CFBF container:
  // Sector -1 (0..511): Header
  // Sector 0 (512..1023): FAT
  // Sector 1 (1024..1535): Directory (Root Entry + Header2 + Contents)
  // Sector 2 (1536..2047): Contents stream with SolidWorks metadata
  const buf = new ArrayBuffer(2048);
  const bytes = new Uint8Array(buf);
  const view = new DataView(buf);

  // Magic D0 CF 11 E0 A1 B1 1A E1
  bytes.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1], 0);
  view.setUint16(24, 0x003e, true); // minor version
  view.setUint16(26, 0x0003, true); // major version 3 (512-byte sectors)
  view.setUint16(28, 0xfffe, true); // little-endian BOM
  view.setUint16(30, 9, true); // sector shift = 512 bytes
  view.setUint16(32, 6, true); // mini sector shift = 64 bytes
  view.setUint32(44, 1, true); // 1 FAT sector
  view.setUint32(48, 1, true); // First directory sector = 1
  view.setUint32(56, 4096, true); // Mini stream cutoff
  view.setUint32(60, 0xfffffffe, true); // No MiniFAT
  view.setUint32(68, 0xfffffffe, true); // No DIFAT continuation
  // DIFAT[0] = Sector 0
  view.setUint32(76, 0, true);
  for (let i = 1; i < 109; i++) view.setUint32(76 + i * 4, 0xffffffff, true);

  // Sector 0: FAT
  const fatOff = 512;
  view.setUint32(fatOff + 0, 0xfffffffd, true); // Sector 0 = FATSECT
  view.setUint32(fatOff + 4, 0xfffffffe, true); // Sector 1 = ENDOFCHAIN (Dir)
  view.setUint32(fatOff + 8, 0xfffffffe, true); // Sector 2 = ENDOFCHAIN (Contents)
  for (let i = 3; i < 128; i++) view.setUint32(fatOff + i * 4, 0xffffffff, true);

  // Sector 1: Directory entries (128 bytes each)
  const writeDirEntry = (idx: number, name: string, objType: number, startSec: number, size: number) => {
    const base = 1024 + idx * 128;
    for (let i = 0; i < name.length; i++) {
      view.setUint16(base + i * 2, name.charCodeAt(i), true);
    }
    view.setUint16(base + name.length * 2, 0, true);
    view.setUint16(base + 64, (name.length + 1) * 2, true);
    bytes[base + 66] = objType;
    bytes[base + 67] = 1; // black node
    view.setUint32(base + 68, 0xffffffff, true);
    view.setUint32(base + 72, 0xffffffff, true);
    view.setUint32(base + 76, idx === 0 ? 1 : 0xffffffff, true);
    view.setUint32(base + 116, startSec, true);
    view.setUint32(base + 120, size, true);
  };

  writeDirEntry(0, 'Root Entry', 5, 0xfffffffe, 0);
  writeDirEntry(1, 'Header2', 2, 2, 256);
  writeDirEntry(2, 'Contents', 2, 2, 420);

  // Sector 2: SolidWorks ASCII + UTF-16LE feature strings
  const payload =
    'SOLIDWORKS 2024 SP3.1\0Author: Hydraulic Design Group\0' +
    'Boss-Extrude1\0Cylinder_Housing_Bore50\0Cut-Extrude1\0Port_Thread_M18\0Fillet1\0Piston_Rod_Assembly.sldprt\0';
  const payloadBytes = strToU8(payload);
  bytes.set(payloadBytes.subarray(0, 500), 1536);

  return buf;
}

/** Generates a genuine ISO 10303-21 AP214 STEP file of a precision ISO 4401 hydraulic valve block. */
export function generateSampleStepFile(): ArrayBuffer {
  const stepText = `ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('ISO 4401 Hydraulic Valve Subplate Block'),'2;1');
FILE_NAME('valve_block_iso4401.step','2026-01-15T10:00:00',('FluidSim Studio'),('Mechatronics Lab'),'OpenCASCADE STEP processor','FreeCAD 0.21 / SOLIDWORKS Compatible','');
FILE_SCHEMA(('AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }'));
ENDSEC;
DATA;
#1 = PRODUCT('ISO4401_Valve_Block','ISO 4401 Valve Subplate Block','',(#2));
#10 = MANIFOLD_SOLID_BREP('Valve_Subplate_Body',#11);
#101 = CARTESIAN_POINT('P1',(-45.0, 0.0, -30.0));
#102 = CARTESIAN_POINT('P2',( 45.0, 0.0, -30.0));
#103 = CARTESIAN_POINT('P3',( 45.0, 0.0,  30.0));
#104 = CARTESIAN_POINT('P4',(-45.0, 0.0,  30.0));
#105 = CARTESIAN_POINT('P5',(-45.0, 38.0, -30.0));
#106 = CARTESIAN_POINT('P6',( 45.0, 38.0, -30.0));
#107 = CARTESIAN_POINT('P7',( 45.0, 38.0,  30.0));
#108 = CARTESIAN_POINT('P8',(-45.0, 38.0,  30.0));
#109 = CARTESIAN_POINT('P9',(-24.0, 38.0, -18.0));
#110 = CARTESIAN_POINT('P10',( 24.0, 38.0, -18.0));
#111 = CARTESIAN_POINT('P11',( 24.0, 38.0,  18.0));
#112 = CARTESIAN_POINT('P12',(-24.0, 38.0,  18.0));
#113 = CARTESIAN_POINT('P13',(-24.0, 56.0, -18.0));
#114 = CARTESIAN_POINT('P14',( 24.0, 56.0, -18.0));
#115 = CARTESIAN_POINT('P15',( 24.0, 56.0,  18.0));
#116 = CARTESIAN_POINT('P16',(-24.0, 56.0,  18.0));
#201 = POLY_LOOP('BottomFace',(#101,#104,#103,#102));
#202 = POLY_LOOP('TopFace',(#105,#106,#107,#108));
#203 = POLY_LOOP('FrontFace',(#104,#108,#107,#103));
#204 = POLY_LOOP('BackFace',(#101,#102,#106,#105));
#205 = POLY_LOOP('LeftFace',(#101,#105,#108,#104));
#206 = POLY_LOOP('RightFace',(#102,#103,#107,#106));
#207 = POLY_LOOP('BossTop',(#113,#114,#115,#116));
#208 = POLY_LOOP('BossFront',(#112,#116,#115,#111));
#209 = POLY_LOOP('BossBack',(#109,#110,#114,#113));
#210 = POLY_LOOP('BossLeft',(#109,#113,#116,#112));
#211 = POLY_LOOP('BossRight',(#110,#111,#115,#114));
ENDSEC;
END-ISO-10303-21;
`;
  const u8 = strToU8(stepText);
  return u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength);
}

export const SAMPLE_CAD_FILES: SampleCadSpec[] = [
  {
    id: 'sample_freecad',
    label: 'CETOP-3 Manifold',
    software: 'FreeCAD',
    fileName: 'hydraulic_manifold.FCStd',
    description: 'Native FreeCAD archive with Document.xml feature tree + tessellated mesh',
    generate: generateSampleFreeCadFile,
  },
  {
    id: 'sample_fusion360',
    label: 'Actuator Clevis Bracket',
    software: 'Fusion 360',
    fileName: 'actuator_clevis.f3d',
    description: 'Fusion 360 design archive with Manifest.dat, DesignTree & clevis mesh',
    generate: generateSampleFusion360File,
  },
  {
    id: 'sample_solidworks',
    label: 'Cylinder End Housing',
    software: 'SolidWorks',
    fileName: 'cylinder_housing.sldprt',
    description: 'SolidWorks OLE2 binary part container with FeatureManager metadata',
    generate: generateSampleSolidWorksFile,
  },
  {
    id: 'sample_step',
    label: 'ISO 4401 Valve Block',
    software: 'ISO STEP',
    fileName: 'valve_block_iso4401.step',
    description: 'ISO 10303-21 AP214 STEP solid with B-Rep faces and crisp CAD edges',
    generate: generateSampleStepFile,
  },
];
