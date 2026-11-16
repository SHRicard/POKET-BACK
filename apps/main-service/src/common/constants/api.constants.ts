import type { ConfigService } from '@nestjs/config';
import type { Request } from 'express';

export const API_GLOBAL_PREFIX = 'api/v1';
export const PUBLIC_API_URL_ENV = 'PUBLIC_API_URL';

/**
 * Absolute base URL of the API as seen by the client, used to build links
 * (e.g. local storage upload URLs). `PUBLIC_API_URL` overrides the request
 * host when the API sits behind a proxy.
 */
export function resolveApiBaseUrl(req: Request, config: ConfigService): string {
  const configured = config.get<string>(PUBLIC_API_URL_ENV);
  const origin = configured
    ? configured.replace(/\/+$/, '')
    : `${req.protocol}://${req.get('host')}`;
  return `${origin}/${API_GLOBAL_PREFIX}`;
}
