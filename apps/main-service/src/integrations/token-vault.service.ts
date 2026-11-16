import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { decryptToken, deriveTokenKey, encryptToken } from './token-cipher';

const ENCRYPTION_KEY_ENV = 'ENCRYPTION_KEY';

/** Seals / opens the third-party tokens of the integrations (key from ENCRYPTION_KEY). */
@Injectable()
export class TokenVault {
  private key: Buffer | null = null;

  constructor(private readonly config: ConfigService) {}

  seal(token: string): string {
    return encryptToken(token, this.tokenKey());
  }

  open(sealed: string): string {
    return decryptToken(sealed, this.tokenKey());
  }

  private tokenKey(): Buffer {
    this.key ??= deriveTokenKey(
      this.config.get<string>(ENCRYPTION_KEY_ENV) ?? '',
    );
    return this.key;
  }
}
