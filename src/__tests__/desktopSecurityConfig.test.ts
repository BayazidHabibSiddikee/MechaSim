import { describe, expect, it } from 'vitest';
import config from '../../src-tauri/tauri.conf.json';

describe('Tauri desktop security baseline', () => {
  it('uses the MechaSim package identity and an explicit non-permissive CSP', () => {
    const csp = config.app?.security?.csp ?? '';

    expect(config.identifier).toBe('io.github.bayazidhabibsiddikee.mechasim');
    expect(csp).not.toBe('');
    expect(csp).not.toBe('*');
    expect(csp).not.toContain("default-src *");
    expect(csp).not.toContain("script-src *");
    expect(csp).not.toContain('unsafe-eval');
    expect(csp).toContain("default-src 'self'");
    expect(csp).toContain("object-src 'none'");
    expect(csp).toContain("worker-src 'self' blob:");
  });
});
