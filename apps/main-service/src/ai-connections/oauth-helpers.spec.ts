import { createHash } from 'crypto';
import { describe, expect, it } from 'vitest';
import { escapeHtml, pickLanguage } from './authorization-page';
import {
  buildRedirect,
  generateUserCode,
  isAllowedRedirectUri,
  normalizeUserCode,
  verifyPkce,
} from './oauth-helpers';

const VERIFIER = 'dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk';
const challengeOf = (verifier: string) =>
  createHash('sha256').update(verifier).digest('base64url');

describe('verifyPkce', () => {
  it('accepts the verifier of the challenge (RFC 7636 example)', () => {
    expect(
      verifyPkce(VERIFIER, 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM'),
    ).toBe(true);
  });

  it('rejects another verifier', () => {
    expect(verifyPkce(`${VERIFIER}x`, challengeOf(VERIFIER))).toBe(false);
  });

  it('rejects verifiers that are too short', () => {
    const short = 'abc';
    expect(verifyPkce(short, challengeOf(short))).toBe(false);
  });
});

describe('user codes', () => {
  it('generates XXXX-XXXX codes without ambiguous characters', () => {
    for (let i = 0; i < 50; i += 1) {
      expect(generateUserCode()).toMatch(
        /^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/,
      );
    }
  });

  it('normalizes what the user typed', () => {
    expect(normalizeUserCode(' kq7m 2xpd ')).toBe('KQ7M-2XPD');
    expect(normalizeUserCode('KQ7M2XPD')).toBe('KQ7M-2XPD');
    expect(normalizeUserCode('KQ7M-2XP')).toBeNull();
  });
});

describe('isAllowedRedirectUri', () => {
  it.each([
    'https://claude.ai/api/mcp/auth_callback',
    'https://chatgpt.com/connector_platform_oauth_redirect',
    'http://localhost:6274/oauth/callback',
    'http://127.0.0.1:33418/callback',
    'cursor://anysphere.cursor-retrieval/oauth/callback',
  ])('allows %s', (uri) => {
    expect(isAllowedRedirectUri(uri)).toBe(true);
  });

  it.each([
    'http://evil.example.com/callback',
    'javascript:alert(1)',
    'data:text/html,hi',
    'https://claude.ai/callback#fragment',
    'not a url',
  ])('rejects %s', (uri) => {
    expect(isAllowedRedirectUri(uri)).toBe(false);
  });
});

describe('buildRedirect', () => {
  it('keeps existing query parameters and skips undefined values', () => {
    expect(
      buildRedirect('https://app.example/cb?x=1', {
        code: 'abc',
        state: undefined,
      }),
    ).toBe('https://app.example/cb?x=1&code=abc');
  });
});

describe('authorization page helpers', () => {
  it('escapes HTML', () => {
    expect(escapeHtml(`<script>"x" & 'y'</script>`)).toBe(
      '&lt;script&gt;&quot;x&quot; &amp; &#39;y&#39;&lt;/script&gt;',
    );
  });

  it('picks Spanish only when the browser prefers it', () => {
    expect(pickLanguage('es-AR,es;q=0.9,en;q=0.8')).toBe('es');
    expect(pickLanguage('en-US,es;q=0.5')).toBe('en');
    expect(pickLanguage(undefined)).toBe('en');
  });
});
