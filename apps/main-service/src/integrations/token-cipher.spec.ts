import { describe, expect, it } from 'vitest';
import { decryptToken, deriveTokenKey, encryptToken } from './token-cipher';

describe('token cipher', () => {
  const key = deriveTokenKey('a-test-secret');

  it('round-trips and never stores the plain token', () => {
    const sealed = encryptToken('secret_abc', key);
    expect(sealed).not.toContain('secret_abc');
    expect(decryptToken(sealed, key)).toBe('secret_abc');
  });

  it('uses a fresh IV every time', () => {
    expect(encryptToken('same', key)).not.toBe(encryptToken('same', key));
  });

  it('rejects a tampered value or another key', () => {
    const sealed = encryptToken('secret_abc', key);
    const parts = sealed.split('.');
    parts[3] = Buffer.from('other').toString('base64url');
    expect(() => decryptToken(parts.join('.'), key)).toThrow();
    expect(() => decryptToken(sealed, deriveTokenKey('other'))).toThrow();
  });
});
