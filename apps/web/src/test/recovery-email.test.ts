import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearRecoveryEmail, readRecoveryEmail, saveRecoveryEmail } from '../lib/recovery-email';

afterEach(() => vi.unstubAllGlobals());

describe('password recovery email handoff', () => {
  it('keeps the normalized address in session storage and removes it after use', () => {
    const values = new Map<string, string>();
    vi.stubGlobal('sessionStorage', {
      setItem: (key: string, value: string) => values.set(key, value),
      getItem: (key: string) => values.get(key) ?? null,
      removeItem: (key: string) => values.delete(key),
    });
    saveRecoveryEmail('  Student@Example.Test  ');
    expect(readRecoveryEmail(null)).toBe('student@example.test');
    expect(readRecoveryEmail('undefined')).toBe('student@example.test');
    expect(readRecoveryEmail('other@example.test')).toBe('other@example.test');
    clearRecoveryEmail();
    expect(readRecoveryEmail(null)).toBe('');
  });

  it('allows manual entry if storage is blocked', () => {
    vi.stubGlobal('sessionStorage', {
      setItem: () => { throw new Error('blocked'); },
      getItem: () => { throw new Error('blocked'); },
      removeItem: () => { throw new Error('blocked'); },
    });
    expect(() => saveRecoveryEmail('student@example.test')).not.toThrow();
    expect(readRecoveryEmail(null)).toBe('');
    expect(() => clearRecoveryEmail()).not.toThrow();
  });
});
