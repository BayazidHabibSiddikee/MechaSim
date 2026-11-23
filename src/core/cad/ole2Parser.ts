/**
 * Pure TypeScript Microsoft OLE2 / Compound Binary File Format (CFBF) Parser.
 * Used to inspect real SolidWorks (.SLDPRT, .SLDASM, .SLDDRW) structured storage containers:
 * extracts directory streams, embedded PNG previews, SolidWorks version headers,
 * part/configuration metadata, and referenced assembly components.
 */

export interface Ole2DirectoryEntry {
  name: string;
  objectType: number; // 1 = storage (folder), 2 = stream (file), 5 = root
  startSector: number;
  size: number;
}

export interface Ole2ParseResult {
  valid: boolean;
  sectorSize: number;
  entries: Ole2DirectoryEntry[];
  streams: Record<string, Uint8Array>;
  previewPngBytes?: Uint8Array;
  solidWorksVersion?: string;
  extractedFeatures: string[];
  referencedParts: string[];
  author?: string;
}

const OLE2_MAGIC = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
const ENDOFCHAIN = 0xfffffffe;
const FREESECT = 0xffffffff;
const MAXREGSECT = 0xfffffffa;

export function isOle2CompoundFile(bytes: Uint8Array): boolean {
  if (bytes.length < 512) return false;
  for (let i = 0; i < OLE2_MAGIC.length; i++) {
    if (bytes[i] !== OLE2_MAGIC[i]) return false;
  }
  return true;
}

function readUtf16Name(bytes: Uint8Array, offset: number, nameLenBytes: number): string {
  const safeLen = Math.min(Math.max(0, nameLenBytes - 2), 62);
  let out = '';
  for (let i = 0; i + 1 < safeLen; i += 2) {
    const code = bytes[offset + i] | (bytes[offset + i + 1] << 8);
    if (code === 0) break;
    out += String.fromCharCode(code);
  }
  return out;
}

function extractEmbeddedPng(bytes: Uint8Array): Uint8Array | undefined {
  // Search for standard PNG signature: 89 50 4E 47 0D 0A 1A 0A ... IEND AE 42 60 82
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  const iend = [0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82];
  const maxScan = Math.min(bytes.length, 4 * 1024 * 1024);

  for (let i = 0; i + 16 < maxScan; i++) {
    if (bytes[i] !== 0x89 || bytes[i + 1] !== 0x50) continue;
    let match = true;
    for (let k = 2; k < sig.length; k++) {
      if (bytes[i + k] !== sig[k]) {
        match = false;
        break;
      }
    }
    if (!match) continue;

    // Locate IEND chunk terminator
    for (let j = i + 8; j + 8 <= maxScan; j++) {
      if (bytes[j] === 0x49 && bytes[j + 1] === 0x45 && bytes[j + 2] === 0x4e && bytes[j + 3] === 0x44) {
        let endMatch = true;
        for (let m = 4; m < iend.length; m++) {
          if (bytes[j + m] !== iend[m]) {
            endMatch = false;
            break;
          }
        }
        if (endMatch) {
          return bytes.slice(i, j + 8);
        }
      }
    }
  }
  return undefined;
}

function extractReadableStrings(bytes: Uint8Array): string[] {
  const found = new Set<string>();
  const limit = Math.min(bytes.length, 512 * 1024);

  // Scan ASCII strings
  let run = '';
  for (let i = 0; i < limit; i++) {
    const b = bytes[i];
    if (b >= 32 && b <= 126) {
      run += String.fromCharCode(b);
    } else {
      if (run.length >= 4 && run.length <= 80) found.add(run);
      run = '';
    }
  }
  if (run.length >= 4 && run.length <= 80) found.add(run);

  // Scan UTF-16LE strings (SolidWorks stores feature names & references in UTF-16LE)
  let uRun = '';
  for (let i = 0; i + 1 < limit; i += 2) {
    const lo = bytes[i];
    const hi = bytes[i + 1];
    if (hi === 0 && lo >= 32 && lo <= 126) {
      uRun += String.fromCharCode(lo);
    } else {
      if (uRun.length >= 4 && uRun.length <= 80) found.add(uRun);
      uRun = '';
    }
  }
  if (uRun.length >= 4 && uRun.length <= 80) found.add(uRun);

  return Array.from(found);
}

export function parseOle2CompoundFile(buffer: ArrayBuffer): Ole2ParseResult {
  const bytes = new Uint8Array(buffer);
  const view = new DataView(buffer);

  if (!isOle2CompoundFile(bytes)) {
    return {
      valid: false,
      sectorSize: 512,
      entries: [],
      streams: {},
      extractedFeatures: [],
      referencedParts: [],
    };
  }

  const sectorShift = view.getUint16(30, true);
  const sectorSize = 1 << Math.min(Math.max(sectorShift, 9), 12);
  const firstDirSector = view.getUint32(48, true);
  const miniStreamCutoff = view.getUint32(56, true) || 4096;
  const firstMiniFatSector = view.getUint32(60, true);

  // Build FAT table from first 109 DIFAT entries in header (offset 76..511)
  const fatSectors: number[] = [];
  for (let i = 0; i < 109; i++) {
    const sec = view.getUint32(76 + i * 4, true);
    if (sec === FREESECT || sec === ENDOFCHAIN || sec > MAXREGSECT) break;
    fatSectors.push(sec);
  }

  const fat: number[] = [];
  for (const fatSec of fatSectors) {
    const base = (fatSec + 1) * sectorSize;
    if (base + sectorSize > bytes.length) break;
    const count = sectorSize / 4;
    for (let i = 0; i < count; i++) {
      fat.push(view.getUint32(base + i * 4, true));
    }
  }

  const readSectorChain = (startSector: number, maxBytes?: number): Uint8Array => {
    const chunks: Uint8Array[] = [];
    let cur = startSector;
    let total = 0;
    const visited = new Set<number>();
    while (cur !== ENDOFCHAIN && cur !== FREESECT && cur <= MAXREGSECT && !visited.has(cur)) {
      visited.add(cur);
      const offset = (cur + 1) * sectorSize;
      if (offset >= bytes.length) break;
      const end = Math.min(offset + sectorSize, bytes.length);
      chunks.push(bytes.subarray(offset, end));
      total += end - offset;
      if (maxBytes !== undefined && total >= maxBytes) break;
      cur = cur < fat.length ? fat[cur] : ENDOFCHAIN;
    }
    const finalLen = maxBytes !== undefined ? Math.min(total, maxBytes) : total;
    const out = new Uint8Array(finalLen);
    let pos = 0;
    for (const c of chunks) {
      const take = Math.min(c.length, finalLen - pos);
      if (take <= 0) break;
      out.set(c.subarray(0, take), pos);
      pos += take;
    }
    return out;
  };

  // Read directory entries (128 bytes each)
  const dirBytes = readSectorChain(firstDirSector);
  const dirView = new DataView(dirBytes.buffer, dirBytes.byteOffset, dirBytes.byteLength);
  const entries: Ole2DirectoryEntry[] = [];
  for (let off = 0; off + 128 <= dirBytes.length; off += 128) {
    const nameLen = dirView.getUint16(off + 64, true);
    const objectType = dirBytes[off + 66];
    if (objectType === 0) continue;
    const name = readUtf16Name(dirBytes, off, nameLen);
    const startSector = dirView.getUint32(off + 116, true);
    const size = dirView.getUint32(off + 120, true);
    if (name) {
      entries.push({ name, objectType, startSector, size });
    }
  }

  // Read Root mini-stream & mini-FAT if present
  const rootEntry = entries.find((e) => e.objectType === 5);
  const miniStream =
    rootEntry && rootEntry.startSector <= MAXREGSECT
      ? readSectorChain(rootEntry.startSector, rootEntry.size)
      : new Uint8Array(0);
  const miniFatBytes =
    firstMiniFatSector <= MAXREGSECT ? readSectorChain(firstMiniFatSector) : new Uint8Array(0);
  const miniFatView = new DataView(
    miniFatBytes.buffer,
    miniFatBytes.byteOffset,
    miniFatBytes.byteLength
  );
  const miniFat: number[] = [];
  for (let i = 0; i + 4 <= miniFatBytes.length; i += 4) {
    miniFat.push(miniFatView.getUint32(i, true));
  }

  const readMiniChain = (startSector: number, size: number): Uint8Array => {
    const out = new Uint8Array(size);
    let cur = startSector;
    let pos = 0;
    const visited = new Set<number>();
    while (cur !== ENDOFCHAIN && cur !== FREESECT && cur <= MAXREGSECT && pos < size && !visited.has(cur)) {
      visited.add(cur);
      const off = cur * 64;
      if (off >= miniStream.length) break;
      const take = Math.min(64, miniStream.length - off, size - pos);
      out.set(miniStream.subarray(off, off + take), pos);
      pos += take;
      cur = cur < miniFat.length ? miniFat[cur] : ENDOFCHAIN;
    }
    return out;
  };

  const streams: Record<string, Uint8Array> = {};
  for (const e of entries) {
    if (e.objectType !== 2 || e.size <= 0 || e.size > 4 * 1024 * 1024) continue;
    streams[e.name] =
      e.size < miniStreamCutoff && miniStream.length > 0
        ? readMiniChain(e.startSector, e.size)
        : readSectorChain(e.startSector, e.size);
  }

  // Inspect SolidWorks metadata across streams & raw container
  const previewPngBytes =
    (streams['PreviewPNG'] && extractEmbeddedPng(streams['PreviewPNG'])) ||
    extractEmbeddedPng(bytes);

  const allStrings = extractReadableStrings(bytes);
  let solidWorksVersion: string | undefined;
  let author: string | undefined;
  const featureSet = new Set<string>();
  const refParts = new Set<string>();

  const featureKeywords =
    /^(Boss-Extrude|Cut-Extrude|Revolve|Fillet|Chamfer|Shell|Sweep|Loft|Hole|Pattern|Mirror|Sketch|Plane|Axis|Origin|Body|Solid|Port|Manifold|Piston|Cylinder|Valve|Flange|Bracket|Housing|Shaft|Gear)/i;

  for (const s of allStrings) {
    if (!solidWorksVersion && /SOLIDWORKS\s*\d{4}|SW\s*20\d{2}/i.test(s)) {
      solidWorksVersion = s.trim();
    }
    if (!author && /^Author:\s*(.+)/i.test(s)) {
      author = s.replace(/^Author:\s*/i, '').trim();
    }
    if (/\.sld(prt|asm)$/i.test(s)) {
      refParts.add(s.trim());
    }
    if (featureKeywords.test(s) && s.length <= 42) {
      featureSet.add(s.trim());
    }
  }

  return {
    valid: true,
    sectorSize,
    entries,
    streams,
    previewPngBytes,
    solidWorksVersion,
    extractedFeatures: Array.from(featureSet).slice(0, 32),
    referencedParts: Array.from(refParts).slice(0, 32),
    author,
  };
}
