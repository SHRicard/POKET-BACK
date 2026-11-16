import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { SIGNED_URL_TTL_SECONDS, STORAGE_ENV } from './storage.types';

export type StorageOperation = 'put' | 'get';

interface TokenPayload {
  /** Storage key. */
  k: string;
  /** Allowed operation. */
  o: StorageOperation;
  /** Expiration, epoch seconds. */
  e: number;
}

const TOKEN_SEPARATOR = '.';
const HMAC_ALGORITHM = 'sha256';
const EPHEMERAL_SECRET_BYTES = 32;
const MS_PER_SECOND = 1000;

/** Signs short-lived tokens that authorize one operation on one storage key. */
@Injectable()
export class StorageTokenService {
  private readonly logger = new Logger(StorageTokenService.name);
  private readonly secret: string;

  constructor(config: ConfigService) {
    const configured = config.get<string>(STORAGE_ENV.SIGNING_SECRET);
    if (!configured) {
      this.logger.warn(
        `${STORAGE_ENV.SIGNING_SECRET} is not set: using an ephemeral secret, signed storage URLs will not survive a restart`,
      );
    }
    this.secret =
      configured || randomBytes(EPHEMERAL_SECRET_BYTES).toString('hex');
  }

  sign(key: string, operation: StorageOperation): string {
    const payload: TokenPayload = {
      k: key,
      o: operation,
      e: Math.floor(Date.now() / MS_PER_SECOND) + SIGNED_URL_TTL_SECONDS,
    };
    const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
    return `${body}${TOKEN_SEPARATOR}${this.signature(body)}`;
  }

  /** Returns the storage key, or `null` if the token is invalid or expired. */
  verify(token: string, operation: StorageOperation): string | null {
    const [body, signature] = token.split(TOKEN_SEPARATOR);
    if (!body || !signature || !this.isSignatureValid(body, signature)) {
      return null;
    }
    const payload = this.parsePayload(body);
    if (!payload || payload.o !== operation) return null;
    const isExpired = payload.e < Math.floor(Date.now() / MS_PER_SECOND);
    return isExpired ? null : payload.k;
  }

  private signature(body: string): string {
    return createHmac(HMAC_ALGORITHM, this.secret)
      .update(body)
      .digest('base64url');
  }

  private isSignatureValid(body: string, signature: string): boolean {
    const expected = Buffer.from(this.signature(body));
    const received = Buffer.from(signature);
    return (
      expected.length === received.length && timingSafeEqual(expected, received)
    );
  }

  private parsePayload(body: string): TokenPayload | null {
    try {
      return JSON.parse(
        Buffer.from(body, 'base64url').toString('utf8'),
      ) as TokenPayload;
    } catch {
      // A malformed body is simply an invalid token.
      return null;
    }
  }
}
