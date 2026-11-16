import { Inject, Injectable, Logger } from '@nestjs/common';
import { CACHE_MANAGER } from '@nestjs/cache-manager';
import type { Cache } from 'cache-manager';

/** Login lockout after repeated failures and revocation of used refresh tokens (in cache). */
@Injectable()
export class SecurityService {
  private readonly logger = new Logger(SecurityService.name);
  private readonly MAX_LOGIN_ATTEMPTS = 5;
  private readonly LOCKOUT_DURATION = 15 * 60 * 1000;

  constructor(@Inject(CACHE_MANAGER) private cacheManager: Cache) {}

  async isUserLockedOut(email: string): Promise<boolean> {
    if (await this.cacheManager.get(`lockout:${email}`)) return true;
    const attempts = await this.cacheManager.get<number>(`attempts:${email}`);
    return (attempts || 0) >= this.MAX_LOGIN_ATTEMPTS;
  }

  async recordFailedAttempt(email: string): Promise<void> {
    const attempts =
      ((await this.cacheManager.get<number>(`attempts:${email}`)) || 0) + 1;
    await this.cacheManager.set(`attempts:${email}`, attempts, 60 * 60 * 1000);
    if (attempts >= this.MAX_LOGIN_ATTEMPTS) {
      await this.cacheManager.set(
        `lockout:${email}`,
        true,
        this.LOCKOUT_DURATION,
      );
      this.logger.warn(
        `User ${email} locked out after ${attempts} failed attempts`,
      );
    }
  }

  async clearFailedAttempts(email: string): Promise<void> {
    await this.cacheManager.del(`attempts:${email}`);
    await this.cacheManager.del(`lockout:${email}`);
  }

  async isTokenBlacklisted(tokenId: string): Promise<boolean> {
    return !!(await this.cacheManager.get(`blacklist:${tokenId}`));
  }

  async blacklistToken(tokenId: string, expirationTime: number): Promise<void> {
    const ttl = Math.max(0, expirationTime - Date.now());
    if (ttl > 0) {
      await this.cacheManager.set(`blacklist:${tokenId}`, true, ttl);
    }
  }
}
