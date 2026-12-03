/**
 * Reliable browser & iframe-safe file download utilities.
 *
 * Key guarantees:
 * 1. Always attaches `<a download>` to `document.body` before clicking (required by Firefox/Safari
 *    and many embedded Chromium/iframe webviews).
 * 2. Never revokes `blob:` URLs synchronously — defers `URL.revokeObjectURL` so the browser
 *    download scheduler finishes reading the Blob before its handle is released.
 * 3. Copies typed array slices into standalone `ArrayBuffer` instances so `DataView` / partial
 *    views (e.g. Three.js `STLExporter` or `fflate` outputs) never serialize extra padding bytes.
 */

const BLOB_REVOKE_DELAY_MS = 60_000;
const ANCHOR_REMOVE_DELAY_MS = 250;

export function sanitizeDownloadFilename(
  rawName: string,
  extension: string,
  fallbackBase = 'mechasim-export'
): string {
  const cleanExt = extension.replace(/^\.+/, '').toLowerCase();
  const base = rawName
    .replace(new RegExp(`\\.${cleanExt}$`, 'i'), '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  const safeBase = base || fallbackBase;
  return cleanExt ? `${safeBase}.${cleanExt}` : safeBase;
}

export function triggerBlobDownload(blob: Blob, filename: string): boolean {
  if (typeof document === 'undefined' || !document.body) return false;
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
    return false;
  }

  const safeFilename = filename.trim() || 'download';
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = safeFilename;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);

  try {
    a.click();
  } finally {
    const schedule =
      typeof window !== 'undefined' && typeof window.setTimeout === 'function'
        ? window.setTimeout.bind(window)
        : setTimeout;

    schedule(() => {
      try {
        if (a.parentNode) {
          a.parentNode.removeChild(a);
        }
      } catch {
        // Ignore if DOM already torn down
      }
    }, ANCHOR_REMOVE_DELAY_MS);

    schedule(() => {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // Ignore cleanup failures
      }
    }, BLOB_REVOKE_DELAY_MS);
  }

  return true;
}

export function triggerDataUrlDownload(dataUrl: string, filename: string): boolean {
  if (typeof document === 'undefined' || !document.body) return false;
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename.trim() || 'download';
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  try {
    a.click();
  } finally {
    const schedule =
      typeof window !== 'undefined' && typeof window.setTimeout === 'function'
        ? window.setTimeout.bind(window)
        : setTimeout;
    schedule(() => {
      try {
        if (a.parentNode) a.parentNode.removeChild(a);
      } catch {
        // Ignore cleanup failures
      }
    }, ANCHOR_REMOVE_DELAY_MS);
  }
  return true;
}

export function triggerTextDownload(
  content: string,
  filename: string,
  mimeType = 'text/plain;charset=utf-8'
): boolean {
  const blob = new Blob([content], { type: mimeType });
  return triggerBlobDownload(blob, filename);
}

export function toStandaloneArrayBuffer(data: ArrayBuffer | ArrayBufferView): ArrayBuffer {
  if (data instanceof ArrayBuffer) {
    return data.slice(0);
  }
  const view = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  const copy = new Uint8Array(view.byteLength);
  copy.set(view);
  return copy.buffer;
}

export function triggerBinaryDownload(
  data: ArrayBuffer | ArrayBufferView,
  filename: string,
  mimeType = 'application/octet-stream'
): boolean {
  const buffer = toStandaloneArrayBuffer(data);
  const blob = new Blob([buffer], { type: mimeType });
  return triggerBlobDownload(blob, filename);
}
