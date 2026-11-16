/**
 * Minimal Microsoft identity platform + Graph (OneDrive) client for the export.
 * https://learn.microsoft.com/entra/identity-platform/v2-oauth2-auth-code-flow
 * https://learn.microsoft.com/graph/api/resources/onedrive
 */

/** `common`: personal Microsoft accounts and work / school accounts. */
const AUTHORITY = 'https://login.microsoftonline.com/common/oauth2/v2.0';
export const MICROSOFT_AUTHORIZE_URL = `${AUTHORITY}/authorize`;
const MICROSOFT_TOKEN_URL = `${AUTHORITY}/token`;
const GRAPH_URL = 'https://graph.microsoft.com/v1.0';

/** Files.ReadWrite: create the folder and the documents in the user's OneDrive. */
export const FILES_SCOPE = 'Files.ReadWrite';
const SCOPES = ['openid', 'email', 'profile', 'offline_access', FILES_SCOPE];

export const WORD_MIME_TYPE =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const ITEM_SELECT = 'id,name,webUrl,folder,deleted';
const FILE_NAME_MAX = 120;

/** Graph answers 429 / 503 with Retry-After under load. */
const MAX_RETRIES = 3;
const RETRY_BASE_MS = 500;
const MS_PER_SECOND = 1000;
const RETRYABLE = new Set([429, 500, 502, 503, 504]);

export interface MicrosoftCredentials {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

export interface MicrosoftTokenResponse {
  access_token: string;
  /** Microsoft rotates it: every refresh returns a new one. */
  refresh_token?: string;
  expires_in: number;
  scope: string;
  id_token?: string;
}

export interface GraphItem {
  id: string;
  name: string;
  webUrl?: string;
  folder?: unknown;
  deleted?: unknown;
}

export class MicrosoftApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'MicrosoftApiError';
  }
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Reads the identity platform (`error`) and Graph (`error.code`) error shapes. */
function toError(status: number, payload: unknown): MicrosoftApiError {
  const body = (payload ?? {}) as {
    error?: string | { code?: string; message?: string };
    error_description?: string;
  };
  if (typeof body.error === 'string') {
    // The description starts with a code such as "AADSTS70000:"; the first line is enough.
    const description = body.error_description?.split('\r\n')[0];
    return new MicrosoftApiError(status, body.error, description ?? body.error);
  }
  return new MicrosoftApiError(
    status,
    body.error?.code ?? 'microsoft_error',
    body.error?.message ?? `Microsoft answered ${status}`,
  );
}

async function send<T>(url: string, init: RequestInit): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    const response = await fetch(url, init);
    if (RETRYABLE.has(response.status) && attempt < MAX_RETRIES) {
      const retryAfter = Number(response.headers.get('retry-after'));
      await wait(
        Number.isFinite(retryAfter) && retryAfter > 0
          ? retryAfter * MS_PER_SECOND
          : RETRY_BASE_MS * 2 ** attempt,
      );
      continue;
    }
    const text = await response.text();
    let payload: unknown = {};
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch {
        payload = { error: { message: text.slice(0, 200) } };
      }
    }
    if (!response.ok) throw toError(response.status, payload);
    return payload as T;
  }
}

const form = (fields: Record<string, string>) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams(fields).toString(),
});

export function buildAuthorizeUrl(
  credentials: MicrosoftCredentials,
  state: string,
): string {
  const url = new URL(MICROSOFT_AUTHORIZE_URL);
  url.searchParams.set('client_id', credentials.clientId);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('redirect_uri', credentials.redirectUri);
  url.searchParams.set('response_mode', 'query');
  url.searchParams.set('scope', SCOPES.join(' '));
  url.searchParams.set('prompt', 'select_account');
  url.searchParams.set('state', state);
  return url.toString();
}

export function exchangeCode(
  credentials: MicrosoftCredentials,
  code: string,
): Promise<MicrosoftTokenResponse> {
  return send(
    MICROSOFT_TOKEN_URL,
    form({
      client_id: credentials.clientId,
      client_secret: credentials.clientSecret,
      redirect_uri: credentials.redirectUri,
      grant_type: 'authorization_code',
      code,
      scope: SCOPES.join(' '),
    }),
  );
}

export function refreshAccessToken(
  credentials: MicrosoftCredentials,
  refreshToken: string,
): Promise<MicrosoftTokenResponse> {
  return send(
    MICROSOFT_TOKEN_URL,
    form({
      client_id: credentials.clientId,
      client_secret: credentials.clientSecret,
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      scope: SCOPES.join(' '),
    }),
  );
}

/** Whether the user granted access to their files. */
export function grantsFilesAccess(scope: string): boolean {
  return scope
    .split(' ')
    .some((granted) => granted.toLowerCase().endsWith('files.readwrite'));
}

/**
 * E-mail from the ID token (it came straight from the token endpoint over TLS):
 * `email`, or `preferred_username` for accounts without that claim.
 */
export function emailFromIdToken(idToken: string | undefined): string | null {
  const payload = idToken?.split('.')[1];
  if (!payload) return null;
  try {
    const claims = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf8'),
    ) as { email?: unknown; preferred_username?: unknown };
    if (typeof claims.email === 'string') return claims.email;
    return typeof claims.preferred_username === 'string'
      ? claims.preferred_username
      : null;
  } catch {
    return null;
  }
}

/** A name OneDrive accepts: no reserved characters, not empty, not too long. */
export function safeFileName(title: string, fallback: string): string {
  const cleaned = title
    .replace(/["*:<>?/\\|#%]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+|\.+$/g, '')
    .slice(0, FILE_NAME_MAX)
    .trim();
  return cleaned || fallback;
}

const bearer = (accessToken: string) => ({
  Authorization: `Bearer ${accessToken}`,
});

const json = (accessToken: string) => ({
  ...bearer(accessToken),
  'Content-Type': 'application/json',
});

export function getItem(accessToken: string, id: string): Promise<GraphItem> {
  return send(
    `${GRAPH_URL}/me/drive/items/${encodeURIComponent(id)}?$select=${ITEM_SELECT}`,
    { headers: bearer(accessToken) },
  );
}

/** The folder at the root of the user's OneDrive, reused when it already exists. */
export async function getOrCreateRootFolder(
  accessToken: string,
  name: string,
): Promise<GraphItem> {
  try {
    const existing = await send<GraphItem>(
      `${GRAPH_URL}/me/drive/root:/${encodeURIComponent(name)}?$select=${ITEM_SELECT}`,
      { headers: bearer(accessToken) },
    );
    if (existing.folder) return existing;
  } catch (error) {
    if (!(error instanceof MicrosoftApiError && error.status === 404))
      throw error;
  }
  return send(`${GRAPH_URL}/me/drive/root/children`, {
    method: 'POST',
    headers: json(accessToken),
    body: JSON.stringify({
      name,
      folder: {},
      '@microsoft.graph.conflictBehavior': 'rename',
    }),
  });
}

/** New Word file in the folder (renamed with a suffix if the name is taken). */
export function uploadNewDocument(
  accessToken: string,
  input: { folderId: string; fileName: string; data: Buffer },
): Promise<GraphItem> {
  const path = encodeURIComponent(input.fileName);
  return send(
    `${GRAPH_URL}/me/drive/items/${encodeURIComponent(input.folderId)}:/${path}:/content?@microsoft.graph.conflictBehavior=rename`,
    {
      method: 'PUT',
      headers: { ...bearer(accessToken), 'Content-Type': WORD_MIME_TYPE },
      body: new Uint8Array(input.data),
    },
  );
}

/** Replaces the content of a file the app created; its link stays the same. */
export function replaceDocumentContent(
  accessToken: string,
  input: { id: string; data: Buffer },
): Promise<GraphItem> {
  return send(
    `${GRAPH_URL}/me/drive/items/${encodeURIComponent(input.id)}/content`,
    {
      method: 'PUT',
      headers: { ...bearer(accessToken), 'Content-Type': WORD_MIME_TYPE },
      body: new Uint8Array(input.data),
    },
  );
}

export function renameItem(
  accessToken: string,
  id: string,
  name: string,
): Promise<GraphItem> {
  return send(`${GRAPH_URL}/me/drive/items/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: json(accessToken),
    body: JSON.stringify({ name }),
  });
}
