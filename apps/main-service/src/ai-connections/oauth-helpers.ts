import { createHash, randomBytes, randomInt } from 'crypto';
import type { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { PUBLIC_API_URL_ENV } from '../common/constants/api.constants';

/** The only permission an assistant can get today: read the user's library. */
export const MCP_SCOPE = 'recordings:read';
export const MCP_PATH = 'mcp';

export const ACCESS_TOKEN_TTL_SEC = 60 * 60;
export const REFRESH_TOKEN_TTL_SEC = 30 * 24 * 60 * 60;
/** Time the user has to approve a request from the app. */
export const AUTHORIZATION_REQUEST_TTL_SEC = 10 * 60;
export const AUTHORIZATION_CODE_TTL_SEC = 2 * 60;

const TOKEN_BYTES = 32;
/** No 0/O, 1/I/L: easy to read on one screen and type on another. */
const USER_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const USER_CODE_HALF = 4;
const PKCE_VERIFIER_REGEX = /^[A-Za-z0-9\-._~]{43,128}$/;
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
const FORBIDDEN_SCHEMES = new Set([
  'javascript:',
  'data:',
  'file:',
  'vbscript:',
]);

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export function randomToken(): string {
  return randomBytes(TOKEN_BYTES).toString('base64url');
}

/** e.g. `KQ7M-2XPD`. */
export function generateUserCode(): string {
  const pick = () =>
    Array.from(
      { length: USER_CODE_HALF },
      () => USER_CODE_ALPHABET[randomInt(USER_CODE_ALPHABET.length)],
    ).join('');
  return `${pick()}-${pick()}`;
}

/** Accepts what the user typed (`kq7m 2xpd`, `KQ7M2XPD`...) and returns `KQ7M-2XPD`. */
export function normalizeUserCode(input: string): string | null {
  const compact = input.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (compact.length !== USER_CODE_HALF * 2) return null;
  return `${compact.slice(0, USER_CODE_HALF)}-${compact.slice(USER_CODE_HALF)}`;
}

/** PKCE S256 (RFC 7636): BASE64URL(SHA256(verifier)) must equal the challenge. */
export function verifyPkce(verifier: string, challenge: string): boolean {
  if (!PKCE_VERIFIER_REGEX.test(verifier)) return false;
  const computed = createHash('sha256').update(verifier).digest('base64url');
  return computed === challenge;
}

/**
 * Redirect URIs a client may register: HTTPS, plain HTTP only on loopback
 * (desktop apps, CLIs), or a private app scheme (e.g. `cursor://...`).
 */
export function isAllowedRedirectUri(uri: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(uri);
  } catch {
    return false;
  }
  if (parsed.hash) return false;
  if (parsed.protocol === 'https:') return true;
  if (parsed.protocol === 'http:') return LOOPBACK_HOSTS.has(parsed.hostname);
  return !FORBIDDEN_SCHEMES.has(parsed.protocol);
}

export function buildRedirect(
  redirectUri: string,
  params: Record<string, string | undefined>,
): string {
  const url = new URL(redirectUri);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined) url.searchParams.set(key, value);
  }
  return url.toString();
}

/**
 * Public origin of the server (`https://host`), used as OAuth issuer and to
 * build the MCP URL. `PUBLIC_API_URL` wins; otherwise the request host, which
 * also works behind a tunnel because `trust proxy` honours X-Forwarded-*.
 */
export function publicOrigin(req: Request, config: ConfigService): string {
  const configured = config.get<string>(PUBLIC_API_URL_ENV);
  if (configured) return configured.replace(/\/+$/, '');
  return `${req.protocol}://${req.get('host')}`;
}

export function secondsFromNow(seconds: number, now = new Date()): Date {
  return new Date(now.getTime() + seconds * 1000);
}
