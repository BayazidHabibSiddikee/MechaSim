/** Browser storage is for recoverable product state, never secrets. */
const SENSITIVE_KEY = /(?:^|_)(?:password|passwd|secret|api[_-]?key|access[_-]?token|refresh[_-]?token|credential|private[_-]?key)(?:$|_)/i;

function isSafeSimulationToken(key: string): boolean {
  return /^(?:reset|pulse)_token$/i.test(key);
}

export function sanitizeBrowserStorageValue<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item) => sanitizeBrowserStorageValue(item)) as T;
  if (!value || typeof value !== 'object') return value;
  const result: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (SENSITIVE_KEY.test(key) && !isSafeSimulationToken(key)) continue;
    result[key] = sanitizeBrowserStorageValue(child);
  }
  return result as T;
}

export function serializeBrowserStorageValue(value: unknown): string {
  return JSON.stringify(sanitizeBrowserStorageValue(value));
}
