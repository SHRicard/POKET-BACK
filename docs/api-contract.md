# API contract (MVP v1)

Single source of truth shared by the mobile app and the backend. It is the implemented subset of
`../docs/21-api-contrato.md`, adapted to this codebase (MongoDB, existing auth module).

- Base URL: `http://<host>:<port>/api/v1`
- Auth: `Authorization: Bearer <accessToken>` on every route except the ones marked **public**.
- Domain payloads (recordings, transcripts, ...) use `snake_case`. The pre-existing auth/users
  endpoints keep their original `camelCase`.
- Ids are opaque strings. Dates are ISO-8601 UTC strings.

## Envelope

Every JSON success response is wrapped by the global `TransformInterceptor`:

```json
{ "data": <payload>, "statusCode": 200, "message": "Success", "timestamp": "...", "path": "/api/v1/..." }
```

The payloads documented below are the content of `data`. `204` responses have no body.
The SSE endpoint and the raw storage endpoints are **not** wrapped.

Errors:

```json
{ "statusCode": 404, "code": "recording_not_found", "message": "Recording not found", "timestamp": "...", "path": "...", "method": "GET" }
```

`code` is a stable machine-readable string (falls back to `http_<status>`); `message` may be a string or a
string array (validation errors).

Pagination: `?cursor=&limit=` (limit default 20, max 100) → `{ "items": [...], "next_cursor": "..." | null }`.

## Auth (pre-existing, camelCase)

| Method | Route | Body | Response (`data`) |
|---|---|---|---|
| POST | `/users` **public** | `{ fullName, email, password }` | `{ id, email, fullName, role, profileImage?, language }` |
| POST | `/auth/login` **public** | `{ email, password }` (password ≥ 8 chars) | `{ user: { id, email, fullName, role, profileImage?, language }, accessToken, refreshToken }` |
| POST | `/auth/google` **public** | `{ idToken }` (Google ID token, audience = GOOGLE_CLIENT_ID) | `{ user: { id, email, fullName, ... }, accessToken, refreshToken }` |
| POST | `/auth/refresh` **public** | `{ refreshToken }` | `{ accessToken, refreshToken }` |
| POST | `/auth/logout` | — | `{ message }` |

`fullName` only accepts letters and spaces (2–100 chars).

## Settings

| Method | Route | Body | Response |
|---|---|---|---|
| GET | `/settings` | — | `Settings` |
| PATCH | `/settings` | partial `Settings` (`tour_completed` is stored on the user profile) | `Settings` |
| PUT | `/settings/language` | `{ language: "es" \| "en" }` | `Settings` — stores it on the user profile (`language`, `languageConfirmed: true`) and sets `transcription_language` / `summary_language` to it |
| GET | `/app-defaults` | — | `{ max_upload_file_size_mb, allowed_audio_extensions: ["mp3", ...] }` |

```ts
interface Settings {
  language: string;               // user profile language ("es" | "en"): app UI and AI output
  language_confirmed: boolean;    // false until the user picks it (the app then shows a mandatory picker)
  tour_completed: boolean;        // user profile (`tourCompleted`, default false): true once the app tour was finished or skipped; PATCH false to show it again
  transcription_language: string; // "auto" | ISO 639-1 code ("es", "en", ...)
  summary_language: string;       // "auto" (same as the transcript) | ISO 639-1 code
  default_template_id: string;    // template id, default "general_summary"
  auto_upload: boolean;
  privacy_mode: boolean;          // when true the app must not sync device files
  delete_after_sync: boolean | null; // true: delete device files after a confirmed upload; false: keep them; null: not asked yet
}
```

## AI connections (OAuth 2.1 + MCP)

External assistants (Claude, ChatGPT, Cursor...) connect to the user's library through an MCP
server, with the user's permission. Read-only: scope `recordings:read`.

**Root routes** (no `/api/v1` prefix, no `{ data }` envelope; bodies follow the OAuth RFCs):

| Method | Route | Purpose |
|---|---|---|
| GET | `/.well-known/oauth-protected-resource[/mcp]` | RFC 9728 resource metadata |
| GET | `/.well-known/oauth-authorization-server` | RFC 8414 server metadata (issuer = public origin) |
| POST | `/oauth/register` | RFC 7591 dynamic client registration (public clients, PKCE, no secret). `redirect_uris`: HTTPS, loopback HTTP or an app scheme |
| GET | `/oauth/authorize` | HTML page showing a code (`XXXX-XXXX`, 10 min) that the user approves **in the mobile app**; the page polls and redirects with `code` + `state` + `iss` (or `error=access_denied`). PKCE `S256` required |
| GET | `/oauth/authorize/status?request=` | polled by that page: `{ status: "pending" \| "expired" \| "done", redirect? }` |
| POST | `/oauth/token` | `authorization_code` (+ `code_verifier`) or `refresh_token` (rotated). Access token 1 h, refresh token 30 days |
| POST | `/oauth/revoke` | RFC 7009 |
| POST | `/mcp` | Streamable HTTP MCP endpoint, stateless, `Authorization: Bearer <access token>`; `401` + `WWW-Authenticate: Bearer resource_metadata=...` without a valid token |

MCP tools: `search_recordings`, `list_recordings`, `get_recording`, `get_transcript`, `list_tasks`.

The origin comes from the request (`trust proxy` honours `X-Forwarded-*` from a local tunnel) or
`PUBLIC_API_URL`. `MCP_PUBLIC_URL` overrides the URL the app displays.

**App routes** (`/api/v1`, signed-in user):

| Method | Route | Body | Response |
|---|---|---|---|
| GET | `/ai-connections` | — | `{ mcp_url, items: AiConnection[] }` |
| DELETE | `/ai-connections/:id` | — | `204` · `404 connection_not_found` |
| POST | `/ai-connections/requests/lookup` | `{ code }` | `{ user_code, client_name, scope, expires_at }` · `404 connection_request_not_found` |
| POST | `/ai-connections/requests/approve` | `{ code }` | `204` · `404 connection_request_not_found` |
| POST | `/ai-connections/requests/deny` | `{ code }` | `204` · `404 connection_request_not_found` |

```ts
interface AiConnection {
  id: string;
  client_name: string;   // as registered by the assistant
  scope: string;         // "recordings:read"
  created_at: string;
  last_used_at: string | null;
}
```

## Integrations (export to Notion, Google Drive, OneDrive)

| Method | Route | Body / Query | Response |
|---|---|---|---|
| GET | `/integrations` | — | `{ notion: NotionOverview, google_drive: FolderExportOverview, onedrive: FolderExportOverview }` |
| POST | `/integrations/notion/connect` | — | `{ url }` (Notion consent page to open in a browser) |
| GET | `/integrations/notion/callback` | `?code&state&error` (public, Notion redirects here) | HTML that redirects to `useteampocket://integrations?provider=notion&status=connected\|denied\|expired\|failed` |
| GET | `/integrations/notion/pages` | `?q` | `{ items: { id, title, icon: string \| null }[] }` (pages shared with the connection) |
| PATCH | `/integrations/notion` | `{ target_id?, auto_export? }` | `NotionOverview` (`400 notion_page_not_shared`) |
| DELETE | `/integrations/notion` | — | `204` (revokes the token) |
| POST | `/integrations/notion/export/:recordingId` | — | `{ url }` (`409 notion_target_missing`, `400 notion_export_failed`) |
| POST | `/integrations/google-drive/connect` | — | `{ url }` (Google consent page; scopes `openid email drive.file`) |
| GET | `/integrations/google-drive/callback` | `?code&state&error` (public, Google redirects here) | HTML that redirects to `useteampocket://integrations?provider=google_drive&status=…` (`denied` also when the Drive permission was unticked) |
| PATCH | `/integrations/google-drive` | `{ auto_export? }` | `GoogleDriveOverview` |
| DELETE | `/integrations/google-drive` | — | `204` (revokes the grant) |
| POST | `/integrations/google-drive/export/:recordingId` | — | `{ url }` (the Google Doc; `400 google_drive_export_failed`) |
| POST | `/integrations/onedrive/connect` | — | `{ url }` (Microsoft consent page; scopes `openid email profile offline_access Files.ReadWrite`) |
| GET | `/integrations/onedrive/callback` | `?code&state&error` (public, Microsoft redirects here) | HTML that redirects to `useteampocket://integrations?provider=onedrive&status=…` |
| PATCH | `/integrations/onedrive` | `{ auto_export? }` | `FolderExportOverview` |
| DELETE | `/integrations/onedrive` | — | `204` (removes the stored tokens; Microsoft has no per-app revoke) |
| POST | `/integrations/onedrive/export/:recordingId` | — | `{ url }` (the Word document; `400 onedrive_export_failed`) |

```ts
interface NotionOverview {
  available: boolean;           // false: NOTION_* not configured on the server
  connection: {
    workspace_name: string | null; workspace_icon: string | null;
    target: { id: string; title: string } | null;
    auto_export: boolean; last_export_at: string | null; last_error: string | null;
  } | null;                     // null: not connected
}

interface FolderExportOverview { // Google Drive and OneDrive
  available: boolean;           // false: the provider's credentials are missing
  connection: {
    account_email: string | null;
    folder: { id: string; title: string; url: string | null } | null; // "useTeam Pocket", created by the app
    auto_export: boolean; last_export_at: string | null; last_error: string | null;
  } | null;
}
```

With `auto_export`, every recording is written right after its summary is ready: Notion, as a page
under `target` (a new summary replaces the previous page); Google Drive / OneDrive, as a Google Doc / Word document in the app's
folder (a new summary rewrites the same Doc, so its link keeps working; a deleted folder or Doc is
created again). Errors are stored in `last_error`, never fail the
pipeline. `integration_not_connected` (404) / `integration_not_configured` (409).

## Devices

| Method | Route | Body / Query | Response |
|---|---|---|---|
| GET | `/devices` | — | `Device[]` |
| POST | `/devices` | `{ kind, name, model?, hardware_id, firmware_version? }` | `Device` · `409 device_already_linked` (other account). Re-posting your own `hardware_id` returns the existing device |
| PATCH | `/devices/:id` | `{ name?, firmware_version?, settings? }` | `Device` |
| DELETE | `/devices/:id` | — | `204` |
| GET | `/devices/:id/files` | `?folder=` | `{ paths: ["2026-11-14/20261114093000.mp3"] }` (device paths already in the cloud) |

```ts
type DeviceKind = 'pocket' | 'generic_ble' | 'usb' | 'phone_mic' | 'import';
interface Device {
  id: string; kind: DeviceKind; name: string; model?: string; hardware_id: string;
  firmware_version?: string; last_seen_at?: string; settings: Record<string, unknown>;
  created_at: string; updated_at: string;
}
```

## Recordings

| Method | Route | Body / Query | Response |
|---|---|---|---|
| GET | `/recordings` | `?cursor&limit&q&favorite=true&tag&from&to&device_id&device_path` | page of `Recording` (newest `recorded_at` first; excludes trash) |
| POST | `/recordings` | `CreateRecording` | `{ recording, upload: Upload \| null, already_exists: boolean }` |
| POST | `/recordings/:id/upload-complete` | — | `202 { recording }` (starts the pipeline) |
| GET | `/recordings/:id` | — | `{ recording, summary: Summary \| null, action_items_count: number }` |
| GET | `/recordings/:id/status` | — | `{ upload_status, transcription_status, summarization_status, error? }` |
| PATCH | `/recordings/:id` | `{ title?, is_favorite?, tags?: string[], language?, calendar_event?: CalendarEvent \| null }` | `Recording` |
| DELETE | `/recordings/:id` | — | `204` (moves to trash) |
| GET | `/recordings/:id/audio` | — | `{ url }` (time-limited GET url, no auth header needed) |
| GET | `/recycle-bin` | `?cursor&limit` | page of `Recording` |
| POST | `/recycle-bin/recordings/:id/restore` | — | `Recording` |
| DELETE | `/recycle-bin/recordings/:id` | — | `204` (permanent: audio + derived data) |

```ts
interface CreateRecording {
  title?: string;
  recorded_at: string;
  device_id?: string;
  device_kind: DeviceKind;
  device_path?: string;       // e.g. "2026-11-14/20261114093000.mp3"
  mime: string;               // audio/mpeg, audio/wav, audio/mp4, audio/ogg, audio/webm, audio/flac, audio/aac ...
  size_bytes: number;
  sha256?: string;            // hex, used for de-duplication
  calendar_event?: CalendarEvent; // meeting matched on the phone calendar
}
interface CalendarEvent {
  title: string;              // 1..200
  starts_at: string; ends_at: string; // ISO-8601
  location?: string | null;   // ≤ 300
  attendees?: string[];       // ≤ 50 names, ≤ 120 chars each
  notes?: string | null;      // event description, ≤ 2000
}
interface Upload { url: string; method: 'PUT'; headers: Record<string, string>; }
```

De-duplication: if a recording with the same `(device_id, device_path)` or the same `sha256` already exists
for the user, it is returned with `already_exists: true`. `upload` is `null` when its audio is already uploaded.

Calendar events: the app reads the phone calendar (the backend never does) and sends the meeting running
when the recording started. It becomes the title (when none is given), is never overwritten by the generated
summary title, is added as context to the summary and per-recording chat prompts, and `?q=` also matches
attendee names. `PATCH` with an event links it (and renames the recording unless `title_edited_by_user`);
`null` unlinks it.

Upload flow: `POST /recordings` → `PUT upload.url` with the raw file bytes as body and `upload.headers`
→ `POST /recordings/:id/upload-complete`.

```ts
type UploadStatus = 'pending' | 'uploading' | 'uploaded' | 'failed';
type StepStatus = 'none' | 'queued' | 'processing' | 'completed' | 'failed';
interface Recording {
  id: string; title: string; title_edited_by_user: boolean;
  recorded_at: string; duration_sec: number | null;
  source: { device_id?: string; device_kind: DeviceKind; device_path?: string };
  audio: { mime?: string; size_bytes?: number; sha256?: string };
  upload_status: UploadStatus;
  transcription_status: StepStatus;
  summarization_status: StepStatus;
  error?: { step: 'upload' | 'transcription' | 'summarization'; code: string; message: string };
  calendar_event: CalendarEvent | null; // null or missing: not linked
  tags: string[]; is_favorite: boolean; language?: string;
  created_at: string; updated_at: string; deleted_at?: string;
}
```

Clients poll `GET /recordings/:id/status` every 4 s while any step is `queued`/`processing`.
Error codes: `file_corrupted`, `file_too_large`, `empty_transcript`, `stt_failed`, `llm_failed`, `ai_not_configured`.

## Transcription

| Method | Route | Body | Response |
|---|---|---|---|
| POST | `/recordings/:id/transcribe` | `{ language? }` | `202 { recording }` (re-transcribes, then re-summarizes) |
| GET | `/recordings/:id/transcript` | `?version` | `Transcript` · `404 transcript_not_found` |
| POST | `/recordings/:id/speakers/rename` | `{ speaker_label, name }` | `Transcript` |
| POST | `/transcript-edit` | `{ recording_id, base_version, edits: [{ segment_id, text }] }` | `Transcript` (new version) · `409 version_conflict` |

```ts
interface Transcript {
  recording_id: string; version: number; language: string; provider: string;
  segments: { id: string; speaker_label: string; speaker_name?: string; start_time: number; end_time: number; text: string }[];
}
```

## Summaries and templates

| Method | Route | Body | Response |
|---|---|---|---|
| POST | `/recordings/:id/summaries` | `{ template_id?, language? }` | `202 { recording }` |
| GET | `/recordings/:id/summaries` | — | `Summary[]` (newest version first) |
| GET | `/templates` | — | `Template[]` (system + own) |
| POST | `/custom-templates` | `{ name, description?, sections: [{ title, instructions }] }` | `Template` |
| PATCH | `/custom-templates/:id` | partial of the above | `Template` |
| DELETE | `/custom-templates/:id` | — | `204` |

```ts
interface Summary {
  id: string; recording_id: string; template_id: string; version: number;
  title: string; markdown: string; key_points: string[];
  model: string; language: string; created_at: string;
}
interface Template {
  id: string;            // system templates use their key as id, e.g. "meeting_actionable_summary"
  name: string; description?: string;
  sections: { title: string; instructions: string }[];
  is_system: boolean;
}
```

System template ids: `general_summary`, `meeting_actionable_summary`, `meeting_detailed_summary`,
`meeting_executive_summary`, `meeting_super_summarizer`, `event_summary`, `legal_document_summary`.

## Action items (tasks)

| Method | Route | Body / Query | Response |
|---|---|---|---|
| GET | `/global-action-items` | `?status=open\|done&recording_id&cursor&limit` | page of `ActionItem` |
| POST | `/global-action-items` | `{ text, due_date_time?, recording_id?, client_temp_id? }` | `ActionItem` (+ echoed `client_temp_id`) |
| PATCH | `/global-action-items/:id` | `{ text?, is_completed?, due_date_time? \| null }` | `ActionItem` |
| DELETE | `/global-action-items/:id` | — | `204` |

```ts
interface ActionItem {
  id: string; recording_id?: string; text: string; is_completed: boolean;
  due_date_time?: string; assignee?: string;
  origin: 'summary' | 'manual';
  // Only for detected tasks (origin "summary"); older tasks get them when the summary is regenerated
  mentioned_by?: string;      // speaker who said it, as in the transcript ("SPEAKER_0" or the renamed name)
  source_start_sec?: number;  // second of the recording where it is said
  source_quote?: string;      // short verbatim excerpt of that line
  created_at: string; updated_at: string;
}
```

## Chat ("Ask")

| Method | Route | Body / Query | Response |
|---|---|---|---|
| POST | `/chat/sessions` | `{ scope: "recording" \| "global", recording_id? }` | `ChatSession` |
| GET | `/chat/sessions` | `?scope&recording_id` | `ChatSession[]` (newest first) |
| DELETE | `/chat/sessions/:id` | — | `204` |
| GET | `/chat/sessions/:id/messages` | — | `ChatMessage[]` (oldest first) |
| POST | `/chat/sessions/:id/messages/stream` | `{ content }` | **SSE** stream (not wrapped) |
| GET | `/chat/suggestions` | `?recording_id` | `{ suggestions: string[] }` |

```ts
interface ChatSession { id: string; scope: 'recording' | 'global'; recording_id?: string; title?: string; created_at: string; }
interface Citation { recording_id: string; recording_title: string; start_time?: number; quote: string; }
interface ChatMessage { id: string; session_id: string; role: 'user' | 'assistant'; content: string; citations: Citation[]; created_at: string; }
```

SSE (`Content-Type: text/event-stream`), each event is `event: <name>\ndata: <json>\n\n`:

```
event: delta
data: {"text":"It was decided "}

event: citation
data: {"recording_id":"r1","recording_title":"Weekly sync","start_time":312.4,"quote":"We leave it for the 22nd"}

event: done
data: {"message_id":"m9"}

event: error
data: {"code":"llm_failed","message":"..."}
```

## Mind map

| Method | Route | Body | Response |
|---|---|---|---|
| POST | `/recordings/:id/mindmap` | `{ type?: "tree" \| "radial" \| "cluster" }` | `MindMap` (generated synchronously, may take ~10–30 s) |
| GET | `/recordings/:id/mindmap` | — | `MindMap` · `404 mindmap_not_found` |

```ts
interface MindNode { label: string; children: MindNode[]; }
interface MindMap { id: string; recording_id: string; type: 'tree' | 'radial' | 'cluster'; root: MindNode; created_at: string; }
```

## Speech (guide voice)

`POST /speech` with `{ text, language }` (`text` 1-600 characters, `language` `es` | `en`: picks the
voice) answers **raw MP3 audio** (`audio/mpeg`, not the
`{ data }` envelope): the text read aloud by ElevenLabs, used by the app's step-by-step guide.
Cached by text on the server. Header `X-Speech-Fallback: true` (and `Cache-Control: no-store`):
the language's voice needs a paid ElevenLabs plan, so a premade voice read it; do not keep that audio. Errors: `503 speech_not_configured` (no `ELEVENLABS_API_KEY`, or no voice for that language),
`502 speech_failed` (ElevenLabs refused or failed). Limit: 40 requests per minute.

## Storage (local driver, used when `STORAGE_DRIVER=local`)

| Method | Route | Notes |
|---|---|---|
| PUT | `/storage/local/:token` **public** | raw body upload; `:token` is a signed, expiring token issued by `POST /recordings` |
| GET | `/storage/local/:token` **public** | audio download/stream (supports `Range`); token issued by `GET /recordings/:id/audio` |

With `STORAGE_DRIVER=s3` the same `upload.url` / `audio.url` fields contain S3 pre-signed URLs instead.

## Not implemented yet

Email OTP / Apple login, MFA, folders, global speakers and voiceprints, custom vocabulary, merge, share links,
search endpoint (use `GET /recordings?q=`), live transcription, firmware, calendar, integrations, webhooks,
push notifications.
