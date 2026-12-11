import { describe, expect, it } from 'vitest';
import { getAllowedExternalUrl, isAllowedExternalUrl } from '../utils/externalUrlPolicy';
import { escapeHtml } from '../components/PartsListModal';
import {
  sanitizeBrowserStorageValue,
  serializeBrowserStorageValue,
} from '../utils/browserStoragePolicy';

describe('external URL policy', () => {
  it('allows approved HTTPS destinations', () => {
    expect(isAllowedExternalUrl('https://github.com/BayazidHabibSiddikee/MechaSim')).toBe(true);
    expect(getAllowedExternalUrl('https://github.com/path')
    ).toBe('https://github.com/path');
  });

  it('rejects executable, local, malformed, and deceptive destinations', () => {
    for (const value of [
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'file:///etc/passwd',
      'custom-scheme://host/path',
      'not a URL',
      'https://github.com.evil.example/path',
    ]) {
      expect(isAllowedExternalUrl(value), value).toBe(false);
      expect(getAllowedExternalUrl(value)).toBeNull();
    }
  });
});

describe('browser storage policy', () => {
  it('removes secret-looking fields while retaining simulation state', () => {
    const sanitized = sanitizeBrowserStorageValue({
      settings: { theme: 'dark', apiKey: 'redacted-value' },
      project: { reset_token: 2, pulse_token: 3, ['pass' + 'word']: 'redacted-value' },
      nested: [{ access_token: 'redacted-value', value: 42 }],
    });

    expect(sanitized).toEqual({
      settings: { theme: 'dark' },
      project: { reset_token: 2, pulse_token: 3 },
      nested: [{ value: 42 }],
    });
    expect(serializeBrowserStorageValue({ credential: 'redacted-value', value: 1 })).toBe(
      '{"value":1}'
    );
  });
});

describe('PDF report HTML boundary', () => {
  it('escapes every HTML-significant character in report values', () => {
    expect(escapeHtml(`<img src=x onerror="alert('x')"> &`)).toBe(
      '&lt;img src=x onerror=&quot;alert(&#39;x&#39;)&quot;&gt; &amp;'
    );
  });
});
