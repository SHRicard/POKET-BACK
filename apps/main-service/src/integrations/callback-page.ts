import {
  escapeHtml,
  type PageLanguage,
} from '../ai-connections/authorization-page';

export type CallbackResult = 'connected' | 'denied' | 'expired' | 'failed';

/** Providers with a consent flow: `provider` in the return URL and their display name. */
export const CALLBACK_PROVIDERS = {
  notion: 'Notion',
  google_drive: 'Google Drive',
  onedrive: 'OneDrive',
} as const;
export type CallbackProvider = keyof typeof CALLBACK_PROVIDERS;

/** Deep link the app listens to (its `scheme` in app.json) to close the browser. */
export const APP_RETURN_URL = 'useteampocket://integrations';

const COPY = {
  es: {
    connected: (name: string) => [
      `${name} conectado`,
      'Ya puedes volver a useTeam Pocket.',
    ],
    denied: (name: string) => [
      'Conexión cancelada',
      `No se conectó ${name}. Puedes intentarlo de nuevo desde la app.`,
    ],
    expired: (name: string) => [
      'El enlace venció',
      `Vuelve a la app y toca «Conectar ${name}» otra vez.`,
    ],
    failed: (name: string) => [
      `No se pudo conectar ${name}`,
      'Inténtalo de nuevo en unos minutos.',
    ],
    back: 'Volver a la app',
  },
  en: {
    connected: (name: string) => [
      `${name} connected`,
      'You can go back to useTeam Pocket.',
    ],
    denied: (name: string) => [
      'Connection cancelled',
      `${name} was not connected. You can try again from the app.`,
    ],
    expired: (name: string) => [
      'The link expired',
      `Go back to the app and tap “Connect ${name}” again.`,
    ],
    failed: (name: string) => [
      `${name} could not be connected`,
      'Try again in a few minutes.',
    ],
    back: 'Back to the app',
  },
} as const;

/** Page shown after the provider's redirect: sends the user back to the app right away. */
export function renderCallbackPage(
  language: PageLanguage,
  provider: CallbackProvider,
  result: CallbackResult,
): string {
  const copy = COPY[language];
  const [title, message] = copy[result](CALLBACK_PROVIDERS[provider]);
  const returnUrl = `${APP_RETURN_URL}?provider=${provider}&status=${result}`;
  const target = JSON.stringify(returnUrl).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="${language}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(title)} · useTeam Pocket</title>
<style>
  :root { color-scheme: light dark; --bg:#f4f5f7; --card:#fff; --text:#0b1220; --muted:#60646c; --accent:#2563eb; }
  @media (prefers-color-scheme: dark) { :root { --bg:#0a0a0a; --card:#1e1e1e; --text:#f5f5f5; --muted:#a3a3a3; --accent:#60a5fa; } }
  body { margin:0; min-height:100vh; display:flex; align-items:center; justify-content:center; padding:16px;
         background:var(--bg); color:var(--text); font:16px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif; }
  main { width:100%; max-width:420px; background:var(--card); border-radius:16px; padding:28px 24px; text-align:center; }
  h1 { font-size:22px; margin:0 0 8px; } p { margin:0 0 20px; color:var(--muted); }
  a { display:inline-block; background:var(--accent); color:#fff; text-decoration:none; font-weight:600; padding:12px 20px; border-radius:12px; }
</style>
</head>
<body><main>
<h1>${escapeHtml(title)}</h1>
<p>${escapeHtml(message)}</p>
<a href="${escapeHtml(returnUrl)}">${escapeHtml(copy.back)}</a>
</main>
<script>window.location.replace(${target});</script>
</body>
</html>`;
}
