const ALLOWED_EXTERNAL_SCHEMES = new Set(['https:']);
const APPROVED_EXTERNAL_HOSTS = new Set(['github.com', 'p.redotpay.com']);

/** Returns true only for explicit external-link schemes understood by the UI. */
export function isAllowedExternalUrl(rawUrl: string): boolean {
  if (typeof rawUrl !== 'string' || rawUrl.length === 0 || /[\u0000-\u001f\u007f]/.test(rawUrl)) {
    return false;
  }
  try {
    const url = new URL(rawUrl);
    if (!ALLOWED_EXTERNAL_SCHEMES.has(url.protocol) || url.username || url.password) return false;
    if (url.protocol === 'https:') {
      return APPROVED_EXTERNAL_HOSTS.has(url.hostname.toLowerCase());
    }
    return false;
  } catch {
    return false;
  }
}

/** Returns a validated destination or null when navigation must be blocked. */
export function getAllowedExternalUrl(rawUrl: string): string | null {
  return isAllowedExternalUrl(rawUrl) ? rawUrl : null;
}
