/**
 * Minimal Google OAuth + Drive v3 client for the export (no SDK: a handful of
 * REST calls). https://developers.google.com/identity/protocols/oauth2/web-server
 * https://developers.google.com/workspace/drive/api/reference/rest/v3
 */

export const GOOGLE_AUTHORIZE_URL =
  'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const GOOGLE_REVOKE_URL = 'https://oauth2.googleapis.com/revoke';
const DRIVE_API_URL = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_URL = 'https://www.googleapis.com/upload/drive/v3';

/** Only the files the app creates: no access to the rest of the user's Drive. */
export const DRIVE_FILE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const SCOPES = ['openid', 'email', DRIVE_FILE_SCOPE];

export const FOLDER_MIME_TYPE = 'application/vnd.google-apps.folder';
export const DOCUMENT_MIME_TYPE = 'application/vnd.google-apps.document';
const FILE_FIELDS = 'id,name,webViewLink,trashed';

/** Google answers 429 / 5xx under load; a few waits cover normal bursts. */
const MAX_RETRIES = 3;
const RETRY_BASE_MS = 500;
const RETRYABLE = new Set([429, 500, 502, 503, 504]);

export interface GoogleCredentials {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

export interface GoogleTokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  scope: string;
  id_token?: string;
}

export interface DriveFile {
  id: string;
  name: string;
  webViewLink?: string;
  trashed?: boolean;
}

export class GoogleApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'GoogleApiError';
  }
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Reads Google's two error shapes: OAuth (`error`) and APIs (`error.message`). */
function toError(status: number, payload: unknown): GoogleApiError {
  const body = (payload ?? {}) as {
    error?: string | { status?: string; message?: string };
    error_description?: string;
  };
  if (typeof body.error === 'string') {
    return new GoogleApiError(
      status,
      body.error,
      body.error_description ?? body.error,
    );
  }
  return new GoogleApiError(
    status,
    body.error?.status ?? 'google_error',
    body.error?.message ?? `Google answered ${status}`,
  );
}

async function send<T>(url: string, init: RequestInit): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    const response = await fetch(url, init);
    if (RETRYABLE.has(response.status) && attempt < MAX_RETRIES) {
      await wait(RETRY_BASE_MS * 2 ** attempt);
      continue;
    }
    const text = await response.text();
    const payload: unknown = text ? safeJson(text) : {};
    if (!response.ok) throw toError(response.status, payload);
    return payload as T;
  }
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return { error: { message: text.slice(0, 200) } };
  }
}

const form = (fields: Record<string, string>) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams(fields).toString(),
});

export function buildAuthorizeUrl(
  credentials: GoogleCredentials,
  state: string,
): string {
  const url = new URL(GOOGLE_AUTHORIZE_URL);
  url.searchParams.set('client_id', credentials.clientId);
  url.searchParams.set('redirect_uri', credentials.redirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', SCOPES.join(' '));
  // A refresh token, so the export keeps working after the first hour.
  url.searchParams.set('access_type', 'offline');
  url.searchParams.set('prompt', 'consent select_account');
  url.searchParams.set('include_granted_scopes', 'true');
  url.searchParams.set('state', state);
  return url.toString();
}

export function exchangeCode(
  credentials: GoogleCredentials,
  code: string,
): Promise<GoogleTokenResponse> {
  return send(
    GOOGLE_TOKEN_URL,
    form({
      code,
      client_id: credentials.clientId,
      client_secret: credentials.clientSecret,
      redirect_uri: credentials.redirectUri,
      grant_type: 'authorization_code',
    }),
  );
}

export function refreshAccessToken(
  credentials: GoogleCredentials,
  refreshToken: string,
): Promise<GoogleTokenResponse> {
  return send(
    GOOGLE_TOKEN_URL,
    form({
      refresh_token: refreshToken,
      client_id: credentials.clientId,
      client_secret: credentials.clientSecret,
      grant_type: 'refresh_token',
    }),
  );
}

/** Revoking the refresh token removes the whole grant. */
export async function revokeToken(token: string): Promise<void> {
  await send(GOOGLE_REVOKE_URL, form({ token }));
}

/** Whether the user kept the Drive permission (Google lets them untick it). */
export function grantsDriveAccess(scope: string): boolean {
  return scope.split(' ').includes(DRIVE_FILE_SCOPE);
}

/**
 * E-mail from the ID token of the token response. It came straight from
 * Google's token endpoint over TLS, so reading the payload is enough.
 */
export function emailFromIdToken(idToken: string | undefined): string | null {
  const payload = idToken?.split('.')[1];
  if (!payload) return null;
  try {
    const claims = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf8'),
    ) as { email?: unknown };
    return typeof claims.email === 'string' ? claims.email : null;
  } catch {
    return null;
  }
}

const bearer = (accessToken: string) => ({
  Authorization: `Bearer ${accessToken}`,
});

export function getFile(accessToken: string, id: string): Promise<DriveFile> {
  return send(
    `${DRIVE_API_URL}/files/${encodeURIComponent(id)}?fields=${FILE_FIELDS}`,
    { headers: bearer(accessToken) },
  );
}

export function createFolder(
  accessToken: string,
  name: string,
): Promise<DriveFile> {
  return send(`${DRIVE_API_URL}/files?fields=${FILE_FIELDS}`, {
    method: 'POST',
    headers: { ...bearer(accessToken), 'Content-Type': 'application/json' },
    body: JSON.stringify({ name, mimeType: FOLDER_MIME_TYPE }),
  });
}

/** Metadata + HTML in one multipart body; Drive converts the HTML to a Google Doc. */
function multipart(metadata: Record<string, unknown>, html: string) {
  const boundary = `pocket-${Date.now().toString(36)}`;
  const body = [
    `--${boundary}`,
    'Content-Type: application/json; charset=UTF-8',
    '',
    JSON.stringify(metadata),
    `--${boundary}`,
    'Content-Type: text/html; charset=UTF-8',
    '',
    html,
    `--${boundary}--`,
    '',
  ].join('\r\n');
  return { body, contentType: `multipart/related; boundary=${boundary}` };
}

export function createDocument(
  accessToken: string,
  input: { name: string; folderId: string; html: string },
): Promise<DriveFile> {
  const { body, contentType } = multipart(
    {
      name: input.name,
      mimeType: DOCUMENT_MIME_TYPE,
      parents: [input.folderId],
    },
    input.html,
  );
  return send(
    `${DRIVE_UPLOAD_URL}/files?uploadType=multipart&fields=${FILE_FIELDS}`,
    {
      method: 'POST',
      headers: { ...bearer(accessToken), 'Content-Type': contentType },
      body,
    },
  );
}

/** Replaces the content (and name) of a Doc the app created; its link stays the same. */
export function replaceDocument(
  accessToken: string,
  input: { id: string; name: string; html: string },
): Promise<DriveFile> {
  const { body, contentType } = multipart({ name: input.name }, input.html);
  return send(
    `${DRIVE_UPLOAD_URL}/files/${encodeURIComponent(input.id)}?uploadType=multipart&fields=${FILE_FIELDS}`,
    {
      method: 'PATCH',
      headers: { ...bearer(accessToken), 'Content-Type': contentType },
      body,
    },
  );
}
