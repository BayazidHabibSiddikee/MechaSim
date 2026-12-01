import { deflateSync, inflateSync } from 'fflate';
import { CircuitData } from '../types/circuit';
import { validateCircuitData } from '../core/validation/circuitSchema';

const SHARE_HASH_KEY = 'circuit';
const SHARE_PARAM_PREFIX_DEFLATE = 'z1.';
const SHARE_PARAM_PREFIX_RAW = 'j1.';
const MAX_SHARE_TOKEN_LENGTH = 160_000;

function uint8ToBase64Url(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  const b64 = btoa(binary);
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function base64UrlToUint8(b64url: string): Uint8Array {
  const padded = b64url.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64url.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Serializes and compresses a CircuitData object into a compact URL-safe token.
 */
export function encodeCircuitToShareParam(data: CircuitData): string {
  const payload: CircuitData = {
    name: data.name,
    mode: data.mode,
    components: data.components,
    connections: data.connections,
  };
  const jsonText = JSON.stringify(payload);
  const utf8 = new TextEncoder().encode(jsonText);
  const compressed = deflateSync(utf8, { level: 9 });
  return `${SHARE_PARAM_PREFIX_DEFLATE}${uint8ToBase64Url(compressed)}`;
}

/**
 * Decodes a share token and strictly validates it against CircuitSchema before loading.
 */
export function decodeCircuitFromShareParam(
  rawToken: string
): { ok: true; data: CircuitData } | { ok: false; error: string } {
  const token = rawToken.trim();
  if (!token) {
    return { ok: false, error: 'Empty shared circuit token.' };
  }
  if (token.length > MAX_SHARE_TOKEN_LENGTH) {
    return { ok: false, error: 'Shared circuit link exceeds maximum allowed size.' };
  }

  try {
    let jsonText: string;
    if (token.startsWith(SHARE_PARAM_PREFIX_DEFLATE)) {
      const compressed = base64UrlToUint8(token.slice(SHARE_PARAM_PREFIX_DEFLATE.length));
      const utf8 = inflateSync(compressed);
      jsonText = new TextDecoder().decode(utf8);
    } else if (token.startsWith(SHARE_PARAM_PREFIX_RAW)) {
      const utf8 = base64UrlToUint8(token.slice(SHARE_PARAM_PREFIX_RAW.length));
      jsonText = new TextDecoder().decode(utf8);
    } else {
      return { ok: false, error: 'Unsupported shared circuit link version.' };
    }

    const parsed: unknown = JSON.parse(jsonText);
    const validated = validateCircuitData(parsed);
    if (!validated.valid || !validated.data) {
      return {
        ok: false,
        error: validated.errors[0] || 'Shared circuit failed schema validation.',
      };
    }

    return { ok: true, data: validated.data };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to decode shared circuit link.',
    };
  }
}

/**
 * Builds a complete shareable URL containing the compressed circuit configuration in the hash.
 */
export function buildShareableCircuitUrl(data: CircuitData, baseHref?: string): string {
  const fallbackOrigin =
    typeof window !== 'undefined' && window.location?.href
      ? window.location.href
      : 'https://fluidsim-studio.local/';
  const url = new URL(baseHref ?? fallbackOrigin);
  url.searchParams.delete(SHARE_HASH_KEY);
  const token = encodeCircuitToShareParam(data);
  url.hash = `${SHARE_HASH_KEY}=${token}`;
  return url.toString();
}

/**
 * Extracts a shared circuit token from either `#circuit=...` (hash) or `?circuit=...` (query).
 */
export function extractShareParamFromUrl(urlOrFragment: string): string | null {
  const raw = urlOrFragment.trim();
  if (!raw) return null;

  try {
    const parsed = raw.startsWith('http://') || raw.startsWith('https://')
      ? new URL(raw)
      : new URL(raw, 'https://fluidsim-studio.local/');

    if (parsed.hash) {
      const hashBody = parsed.hash.startsWith('#') ? parsed.hash.slice(1) : parsed.hash;
      const hashParams = new URLSearchParams(hashBody);
      const fromHash = hashParams.get(SHARE_HASH_KEY);
      if (fromHash) return fromHash;
    }

    const fromSearch = parsed.searchParams.get(SHARE_HASH_KEY);
    if (fromSearch) return fromSearch;
  } catch {
    return null;
  }

  return null;
}

/**
 * Copies text to the clipboard using the async Clipboard API with a DOM fallback.
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback inside sandboxed iframes
    }
  }

  if (typeof document === 'undefined') return false;

  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.left = '-9999px';
  textarea.style.top = '0';
  document.body.appendChild(textarea);
  textarea.focus();
  textarea.select();

  let copied = false;
  try {
    copied = document.execCommand('copy');
  } catch {
    copied = false;
  }
  document.body.removeChild(textarea);
  return copied;
}
