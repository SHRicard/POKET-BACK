import {
  createCipheriv,
  createDecipheriv,
  hkdfSync,
  randomBytes,
} from 'crypto';

/**
 * AES-256-GCM for the third-party tokens stored in the database. The key is
 * derived (HKDF) from `ENCRYPTION_KEY`, so a database dump alone is useless.
 */

const ALGORITHM = 'aes-256-gcm';
const KEY_BYTES = 32;
const IV_BYTES = 12;
const VERSION = 'v1';
const HKDF_SALT = 'useteam-pocket/integrations';
const HKDF_INFO = 'token-encryption-v1';

export function deriveTokenKey(secret: string): Buffer {
  if (!secret) throw new Error('ENCRYPTION_KEY is required to store tokens');
  return Buffer.from(
    hkdfSync('sha256', secret, HKDF_SALT, HKDF_INFO, KEY_BYTES),
  );
}

/** `v1.<iv>.<tag>.<ciphertext>`, each part base64url. */
export function encryptToken(plain: string, key: Buffer): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv, tag, data]
    .map((part) =>
      typeof part === 'string' ? part : part.toString('base64url'),
    )
    .join('.');
}

export function decryptToken(sealed: string, key: Buffer): string {
  const [version, iv, tag, data] = sealed.split('.');
  if (version !== VERSION || !iv || !tag || data === undefined) {
    throw new Error('Unknown token format');
  }
  const decipher = createDecipheriv(
    ALGORITHM,
    key,
    Buffer.from(iv, 'base64url'),
  );
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([
    decipher.update(Buffer.from(data, 'base64url')),
    decipher.final(),
  ]).toString('utf8');
}
