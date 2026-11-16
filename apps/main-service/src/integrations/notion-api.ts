/**
 * Minimal Notion REST client (OAuth + the few endpoints the export needs).
 * https://developers.notion.com/reference
 */

export const NOTION_API_URL = 'https://api.notion.com/v1';
export const NOTION_AUTHORIZE_URL = `${NOTION_API_URL}/oauth/authorize`;
export const NOTION_VERSION = '2026-03-11';

/** Notion answers 429 with Retry-After; a few waits cover normal bursts. */
const MAX_RATE_LIMIT_RETRIES = 3;
const DEFAULT_RETRY_AFTER_SEC = 1;
const MS_PER_SECOND = 1000;

export interface NotionCredentials {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

export interface NotionTokenResponse {
  access_token: string;
  refresh_token?: string | null;
  bot_id: string;
  workspace_id: string;
  workspace_name: string | null;
  workspace_icon: string | null;
}

export class NotionApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'NotionApiError';
  }
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function send<T>(
  path: string,
  init: { method: string; headers: Record<string, string>; body?: unknown },
): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    const response = await fetch(`${NOTION_API_URL}${path}`, {
      method: init.method,
      headers: {
        'Content-Type': 'application/json',
        'Notion-Version': NOTION_VERSION,
        ...init.headers,
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
    if (response.status === 429 && attempt < MAX_RATE_LIMIT_RETRIES) {
      const retryAfter = Number(response.headers.get('retry-after'));
      await wait(
        (Number.isFinite(retryAfter) && retryAfter > 0
          ? retryAfter
          : DEFAULT_RETRY_AFTER_SEC) * MS_PER_SECOND,
      );
      continue;
    }
    const payload: unknown = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = payload as {
        code?: string;
        error?: string;
        message?: string;
      };
      throw new NotionApiError(
        response.status,
        error.code ?? error.error ?? 'notion_error',
        error.message ?? `Notion answered ${response.status}`,
      );
    }
    return payload as T;
  }
}

const basicAuth = (credentials: NotionCredentials) =>
  `Basic ${Buffer.from(`${credentials.clientId}:${credentials.clientSecret}`).toString('base64')}`;

export function buildAuthorizeUrl(
  credentials: NotionCredentials,
  state: string,
): string {
  const url = new URL(NOTION_AUTHORIZE_URL);
  url.searchParams.set('client_id', credentials.clientId);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('owner', 'user');
  url.searchParams.set('redirect_uri', credentials.redirectUri);
  url.searchParams.set('state', state);
  return url.toString();
}

export function exchangeCode(
  credentials: NotionCredentials,
  code: string,
): Promise<NotionTokenResponse> {
  return send('/oauth/token', {
    method: 'POST',
    headers: { Authorization: basicAuth(credentials) },
    body: {
      grant_type: 'authorization_code',
      code,
      redirect_uri: credentials.redirectUri,
    },
  });
}

export function refreshToken(
  credentials: NotionCredentials,
  token: string,
): Promise<NotionTokenResponse> {
  return send('/oauth/token', {
    method: 'POST',
    headers: { Authorization: basicAuth(credentials) },
    body: { grant_type: 'refresh_token', refresh_token: token },
  });
}

export async function revokeToken(
  credentials: NotionCredentials,
  token: string,
): Promise<void> {
  await send('/oauth/revoke', {
    method: 'POST',
    headers: { Authorization: basicAuth(credentials) },
    body: { token },
  });
}

/** Authenticated call with the user's access token. */
export function notionRequest<T>(
  accessToken: string,
  method: 'GET' | 'POST' | 'PATCH',
  path: string,
  body?: unknown,
): Promise<T> {
  return send<T>(path, {
    method,
    headers: { Authorization: `Bearer ${accessToken}` },
    body,
  });
}

// ---------- response shapes we read ----------

interface NotionRichText {
  plain_text?: string;
}

interface NotionIcon {
  type?: string;
  emoji?: string;
  external?: { url?: string };
  file?: { url?: string };
}

export interface NotionPage {
  object: 'page';
  id: string;
  url?: string;
  in_trash?: boolean;
  icon?: NotionIcon | null;
  properties?: Record<string, { type?: string; title?: NotionRichText[] }>;
}

export interface NotionList<T> {
  results: T[];
  next_cursor: string | null;
  has_more: boolean;
}

export function pageTitle(page: NotionPage): string {
  for (const property of Object.values(page.properties ?? {})) {
    if (property.type === 'title' && property.title) {
      return property.title
        .map((part) => part.plain_text ?? '')
        .join('')
        .trim();
    }
  }
  return '';
}

/** Emoji, or the URL of an uploaded / external image. */
export function pageIcon(page: NotionPage): string | null {
  const icon = page.icon;
  if (!icon) return null;
  return icon.emoji ?? icon.external?.url ?? icon.file?.url ?? null;
}
