/**
 * HTML of the browser step of the OAuth flow. The user reads the code here and
 * approves it in the mobile app; the page polls and continues by itself.
 * Self-contained (no external assets) and in the browser's language.
 */

export type PageLanguage = 'es' | 'en';

const APP_NAME = 'useTeam Pocket';
const POLL_INTERVAL_MS = 2000;

const COPY = {
  es: {
    title: (client: string) => `Conectar ${client}`,
    lead: (client: string) =>
      `${client} quiere leer tus grabaciones, transcripciones, resúmenes y tareas de ${APP_NAME}. No podrá modificar ni borrar nada.`,
    steps: [
      `Abre ${APP_NAME} en tu celular.`,
      'Ve a Ajustes → Conexiones con IA → Aprobar con código.',
      'Escribe este código y toca Permitir:',
    ],
    waiting: 'Esperando tu aprobación…',
    expiresIn: (minutes: number) => `El código vence en ${minutes} minutos.`,
    done: 'Listo. Ya puedes volver a tu asistente.',
    expired:
      'Este enlace venció o ya se usó. Vuelve a tu asistente e inténtalo de nuevo.',
    errorTitle: 'No se pudo iniciar la conexión',
  },
  en: {
    title: (client: string) => `Connect ${client}`,
    lead: (client: string) =>
      `${client} wants to read your ${APP_NAME} recordings, transcripts, summaries and tasks. It cannot change or delete anything.`,
    steps: [
      `Open ${APP_NAME} on your phone.`,
      'Go to Settings → AI connections → Approve with a code.',
      'Type this code and tap Allow:',
    ],
    waiting: 'Waiting for your approval…',
    expiresIn: (minutes: number) => `The code expires in ${minutes} minutes.`,
    done: 'Done. You can go back to your assistant.',
    expired:
      'This link expired or was already used. Go back to your assistant and try again.',
    errorTitle: 'The connection could not be started',
  },
} as const;

export function pickLanguage(acceptLanguage: string | undefined): PageLanguage {
  return acceptLanguage?.toLowerCase().trimStart().startsWith('es')
    ? 'es'
    : 'en';
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const STYLES = `
  :root { color-scheme: light dark; --bg:#f4f5f7; --card:#fff; --text:#0b1220; --muted:#60646c; --accent:#2563eb; --code-bg:#dbeafe; }
  @media (prefers-color-scheme: dark) { :root { --bg:#0a0a0a; --card:#1e1e1e; --text:#f5f5f5; --muted:#a3a3a3; --accent:#60a5fa; --code-bg:#1e3a8a; } }
  * { box-sizing: border-box; }
  body { margin:0; min-height:100vh; display:flex; align-items:center; justify-content:center; padding:16px;
         background:var(--bg); color:var(--text); font:16px/1.5 system-ui,-apple-system,Segoe UI,Roboto,sans-serif; }
  main { width:100%; max-width:440px; background:var(--card); border-radius:16px; padding:28px 24px; box-shadow:0 6px 24px rgba(0,0,0,.08); }
  .brand { color:var(--accent); font-weight:700; letter-spacing:.2px; margin:0 0 12px; }
  h1 { font-size:22px; margin:0 0 8px; }
  p { margin:0 0 12px; }
  .muted { color:var(--muted); font-size:14px; }
  ol { padding-left:20px; margin:16px 0; }
  .code { font:700 32px/1.2 ui-monospace,SFMono-Regular,Menlo,monospace; letter-spacing:4px; text-align:center;
          background:var(--code-bg); border-radius:12px; padding:16px; margin:8px 0 16px; user-select:all; }
  .status { display:flex; align-items:center; gap:10px; }
  .spinner { width:18px; height:18px; border:3px solid var(--code-bg); border-top-color:var(--accent); border-radius:50%; animation:spin 1s linear infinite; }
  @keyframes spin { to { transform: rotate(360deg); } }
`;

function layout(
  language: PageLanguage,
  title: string,
  body: string,
  script = '',
): string {
  return `<!doctype html>
<html lang="${language}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(title)} · ${APP_NAME}</title>
<style>${STYLES}</style>
</head>
<body><main><p class="brand">${APP_NAME}</p>${body}</main>${script}</body>
</html>`;
}

export function renderAuthorizationPage(options: {
  language: PageLanguage;
  clientName: string;
  userCode: string;
  statusUrl: string;
  expiresInMinutes: number;
}): string {
  const copy = COPY[options.language];
  const client = escapeHtml(options.clientName);
  const body = `
<h1>${copy.title(client)}</h1>
<p>${copy.lead(client)}</p>
<ol>${copy.steps.map((step) => `<li>${escapeHtml(step)}</li>`).join('')}</ol>
<div class="code" aria-label="code">${escapeHtml(options.userCode)}</div>
<p class="status" id="status" role="status"><span class="spinner" aria-hidden="true"></span><span>${escapeHtml(copy.waiting)}</span></p>
<p class="muted">${escapeHtml(copy.expiresIn(options.expiresInMinutes))}</p>`;
  // JSON.stringify + "<" escaping keeps the values inert inside the script.
  const data = JSON.stringify({
    url: options.statusUrl,
    done: copy.done,
    expired: copy.expired,
  }).replace(/</g, '\\u003c');
  const script = `<script>
(function () {
  var d = ${data};
  var status = document.getElementById('status');
  function show(text) { status.textContent = text; }
  function poll() {
    fetch(d.url, { headers: { Accept: 'application/json' }, cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (p) {
        if (p.status === 'done') { show(d.done); window.location.replace(p.redirect); }
        else if (p.status === 'expired') { show(d.expired); }
        else { setTimeout(poll, ${POLL_INTERVAL_MS}); }
      })
      .catch(function () { setTimeout(poll, ${POLL_INTERVAL_MS * 2}); });
  }
  setTimeout(poll, ${POLL_INTERVAL_MS});
})();
</script>`;
  return layout(options.language, copy.title(options.clientName), body, script);
}

export function renderErrorPage(
  language: PageLanguage,
  message: string,
): string {
  const copy = COPY[language];
  return layout(
    language,
    copy.errorTitle,
    `<h1>${escapeHtml(copy.errorTitle)}</h1><p class="muted">${escapeHtml(message)}</p>`,
  );
}
