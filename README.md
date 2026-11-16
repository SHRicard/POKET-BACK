<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/brand/useteam-pocket-color-oscuro-sin-fondo.svg">
  <img alt="useTeam Pocket" src="assets/brand/useteam-pocket-color-claro-sin-fondo.svg" width="360">
</picture>

### API de notas de voz con IA

El backend de **useTeam Pocket**: recibe las grabaciones, las **transcribe separando hablantes**,
genera **resúmenes**, **tareas** y **mapas mentales**, responde **preguntas en streaming**
y expone tus grabaciones a otros asistentes por **MCP**.

![NestJS 12](https://img.shields.io/badge/NestJS-12-E0234E?logo=nestjs&logoColor=white)
![Node 22+](https://img.shields.io/badge/Node.js-22.19%2B-339933?logo=nodedotjs&logoColor=white)
![MongoDB](https://img.shields.io/badge/MongoDB-Mongoose%209-47A248?logo=mongodb&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-6-3178C6?logo=typescript&logoColor=white)
![OpenAI](https://img.shields.io/badge/IA-OpenAI-412991?logo=openai&logoColor=white)
![MCP](https://img.shields.io/badge/MCP-servidor%20OAuth-0EA5E9)
![Vitest](https://img.shields.io/badge/tests-Vitest-6E9F18?logo=vitest&logoColor=white)

[**📖 Manual de usuario (PDF)**](MANUAL/manual-de-usuario.pdf) ·
[Contrato de la API](docs/api-contract.md) ·
Swagger en `/api/docs` ·
[App móvil](../USETEAM-POKET-FRONT)

</div>

---

## 📱 Lo que alimenta

Cada pantalla de la app consume esta API. Estas son algunas, con datos de ejemplo:

<table align="center">
  <tr>
    <td align="center"><img src="MANUAL/FOTO%20CAPTURA/oscuro/05-detalle-resumen.png" width="200" alt="Resumen"><br><sub><b>Resumen</b><br><code>/recordings/:id/summaries</code></sub></td>
    <td align="center"><img src="MANUAL/FOTO%20CAPTURA/oscuro/07-detalle-transcripcion.png" width="200" alt="Transcripción"><br><sub><b>Transcripción</b><br><code>/recordings/:id/transcript</code></sub></td>
    <td align="center"><img src="MANUAL/FOTO%20CAPTURA/oscuro/09-detalle-mapa-mental.png" width="200" alt="Mapa mental"><br><sub><b>Mapa mental</b><br><code>/recordings/:id/mindmap</code></sub></td>
    <td align="center"><img src="MANUAL/FOTO%20CAPTURA/oscuro/08-detalle-tareas.png" width="200" alt="Tareas"><br><sub><b>Tareas</b><br><code>/global-action-items</code></sub></td>
  </tr>
  <tr>
    <td align="center"><img src="MANUAL/FOTO%20CAPTURA/claro/19-preguntar-respuesta.png" width="200" alt="Chat"><br><sub><b>Preguntar</b><br><code>/chat/sessions/…/stream</code></sub></td>
    <td align="center"><img src="MANUAL/FOTO%20CAPTURA/claro/26-plantilla-editar.png" width="200" alt="Plantillas"><br><sub><b>Plantillas</b><br><code>/templates</code></sub></td>
    <td align="center"><img src="MANUAL/FOTO%20CAPTURA/claro/29-integraciones.png" width="200" alt="Integraciones"><br><sub><b>Integraciones</b><br><code>/integrations</code></sub></td>
    <td align="center"><img src="MANUAL/FOTO%20CAPTURA/claro/30-conexiones-ia.png" width="200" alt="Conexiones con IA"><br><sub><b>Conexiones con IA</b><br><code>/ai-connections</code> · <code>/mcp</code></sub></td>
  </tr>
</table>

<p align="center"><sub>Tema oscuro arriba, claro abajo. Todas las capturas usan datos inventados.
Hay más de 80 en <a href="MANUAL/FOTO%20CAPTURA"><code>MANUAL/FOTO CAPTURA</code></a>.</sub></p>

---

## ✨ Qué hace

| | Módulo | Detalle |
|:-:|---|---|
| 🔐 | **Auth** | Correo + contraseña o Google; JWT de acceso y de refresco. |
| ⬆️ | **Grabaciones** | Subida en 3 pasos con URL firmada (disco local o S3), deduplicación por SHA-256, papelera con restauración. |
| ⚙️ | **Pipeline** | Cola en proceso con reintentos: ffmpeg normaliza y trocea → transcripción → hablantes → resumen, título y tareas → embeddings. Se reanuda al reiniciar. |
| 📝 | **Transcripción** | Turnos por hablante con tiempos, renombrado de hablantes y edición del texto. |
| 📋 | **Resúmenes y plantillas** | Plantillas del sistema y propias del usuario; se puede regenerar con otra plantilla. |
| ✅ | **Tareas** | Extraídas con responsable, fecha y segundo del audio; CRUD manual. |
| 🧠 | **Mapas mentales** | Árbol de temas generado a demanda. |
| 💬 | **Chat** | Sesiones sobre una grabación o toda la biblioteca, búsqueda semántica y respuestas por **Server-Sent Events** con citas. |
| 🔗 | **Integraciones** | Exportación a **Notion**, **Google Drive** y **OneDrive** (manual o automática); tokens cifrados en reposo. |
| 🤖 | **Servidor MCP** | Claude, ChatGPT u otros clientes leen las grabaciones con OAuth 2.1 (registro dinámico, aprobación desde la app). Solo lectura. |
| 🔊 | **Voz** | `POST /speech` lee en voz alta la guía de la app con ElevenLabs (la clave queda en el servidor). |
| 🩺 | **Operación** | Health checks, rate limiting, bloqueo tras intentos fallidos de login, caché y Swagger. |

---

## 🚀 Puesta en marcha

### Requisitos

- **Node.js 22.19+** (recomendado 22.22.3+ o 24 LTS; `nest generate` lo exige) y npm 10+.
- **MongoDB** (Atlas o local; `docker compose` trae uno).
- Una **`OPENAI_API_KEY`** para todo lo que es IA. Sin ella la API arranca, pero el procesamiento
  falla con `ai_not_configured`.

### 1. Instalar y configurar

```bash
npm install
cp .env.example .env
```

<details open>
<summary><b>Variables imprescindibles</b></summary>

| Variable | Para qué sirve | Default |
|---|---|---|
| `PORT` | Puerto HTTP | `3000` |
| `DATABASE_URL` | URI de MongoDB | `mongodb://localhost:27017/useteam-pocket` |
| `JWT_SECRET` · `JWT_REFRESH_SECRET` | Firma de los tokens | |
| `JWT_EXPIRATION` · `JWT_REFRESH_EXPIRATION` | Vida de cada token | `15m` · `7d` |
| `GOOGLE_CLIENT_ID` | Client ID *Web* de Google (el mismo que usa la app). Sin él no funciona «Continuar con Google» | |
| `ENCRYPTION_KEY` | Cifrado; de ella se deriva la clave de los tokens de integraciones | |
| `OPENAI_API_KEY` | Transcribir, resumir, chat, mapas y embeddings | |

</details>

<details>
<summary><b>Almacenamiento y pipeline</b></summary>

| Variable | Para qué sirve | Default |
|---|---|---|
| `STORAGE_DRIVER` | `local` (disco, URLs firmadas por la API) o `s3` (URLs prefirmadas) | `local` |
| `STORAGE_LOCAL_DIR` · `STORAGE_SIGNING_SECRET` | Carpeta del audio y secreto de firma (aleatorio por arranque si está vacío) | `storage-data` |
| `AWS_ACCESS_KEY_ID` · `AWS_SECRET_ACCESS_KEY` · `AWS_REGION` · `S3_BUCKET_NAME` | S3 (solo con `STORAGE_DRIVER=s3`) | |
| `MAX_UPLOAD_MB` | Tamaño máximo del audio | `500` |
| `PIPELINE_CONCURRENCY` | Grabaciones procesadas en paralelo | `2` |
| `FFMPEG_PATH` | ffmpeg alternativo | `ffmpeg-static` incluido |
| `PUBLIC_API_URL` | Origen público si hay proxy | host de la petición |

</details>

<details>
<summary><b>Modelos de OpenAI</b></summary>

| Variable | Uso | Default |
|---|---|---|
| `OPENAI_MODEL` | Resúmenes, tareas y chat | `gpt-6.1-terra` |
| `OPENAI_LIGHT_MODEL` | Turnos de hablantes, notas de transcripciones largas, mapas mentales | `gpt-6-luna` |
| `OPENAI_STT_MODEL` | Voz a texto | `gpt-transcribe` |
| `OPENAI_EMBEDDING_MODEL` | Búsqueda semántica del chat | `text-embedding-3-small` |
| `OPENAI_BACKGROUND_SERVICE_TIER` | `flex` = ~50 % más barato y más lento, solo para el pipeline | vacío |

</details>

<details>
<summary><b>Integraciones, MCP y voz (opcionales: vacías, la función se oculta)</b></summary>

| Variable | Para qué sirve |
|---|---|
| `NOTION_CLIENT_ID` · `NOTION_CLIENT_SECRET` · `NOTION_REDIRECT_URI` | Exportar a Notion (integración pública OAuth) |
| `GOOGLE_CLIENT_SECRET` · `GOOGLE_DRIVE_REDIRECT_URI` | Exportar a Google Drive (scope `drive.file`) |
| `MICROSOFT_CLIENT_ID` · `MICROSOFT_CLIENT_SECRET` · `ONEDRIVE_REDIRECT_URI` | Exportar a OneDrive (app de Microsoft Entra) |
| `MCP_PUBLIC_URL` | URL pública del servidor MCP que muestra la app (p. ej. un túnel `https://…/mcp`) |
| `ELEVENLABS_API_KEY` · `ELEVENLABS_VOICE_ID_ES` · `ELEVENLABS_VOICE_ID_EN` · `ELEVENLABS_MODEL_ID` | Voz de la guía paso a paso |
| `CACHE_*` · `THROTTLE_*` | Caché y rate limiting |

Cada una está explicada en [`.env.example`](.env.example), con los pasos para registrar las apps de
OAuth. Google Sign-In tiene su propia guía: [docs/google-sign-in.md](docs/google-sign-in.md).

</details>

> [!WARNING]
> `.env` tiene secretos: nunca lo subas al repositorio.

### 2. Ejecutar

```bash
npm run start:dev     # desarrollo con recarga (o: bash run.sh)
```

| | URL |
|---|---|
| API | `http://localhost:3000/api/v1` |
| Swagger | `http://localhost:3000/api/docs` |
| Health | `GET /api/v1/health/liveness` · `/readiness` |
| Servidor MCP | `http://localhost:3000/mcp` |

> [!TIP]
> Para probar con la app en un **teléfono físico**, usa la IP de tu red local en
> `EXPO_PUBLIC_API_URL` (p. ej. `http://192.168.1.10:3000/api/v1`). Para conectar un asistente por
> MCP hace falta HTTPS público: un túnel (ngrok, cloudflared) y `MCP_PUBLIC_URL`.

### Con Docker

```bash
docker compose up --build
```

Levanta la API (lee `.env`) y un MongoDB 8 opcional. Para usar ese Mongo:
`DATABASE_URL=mongodb://mongodb:27017/<db>`.

### Comandos

| Comando | Qué hace |
|---|---|
| `npm run start:dev` | Desarrollo con recarga |
| `npm run start:debug` | Desarrollo + inspector de Node |
| `npm run build` · `npm run start:prod` | Compila a `dist/` y lo ejecuta |
| `npm test` · `npm run test:watch` · `npm run test:cov` | Tests (Vitest + SWC) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` · `npm run format` | ESLint + Prettier |

---

## 🔄 Vida de una grabación

```mermaid
sequenceDiagram
    autonumber
    participant App
    participant API
    participant Storage as Disco / S3
    participant Pipeline
    participant OpenAI

    App->>API: POST /recordings (sha256, tamaño, duración)
    API-->>App: recording + upload.url
    App->>Storage: PUT upload.url (audio)
    App->>API: POST /recordings/:id/upload-complete
    API-->>App: 202 Accepted
    API->>Pipeline: encola el trabajo
    Pipeline->>Pipeline: ffmpeg normaliza y trocea
    Pipeline->>OpenAI: voz a texto + turnos de hablantes
    Pipeline->>OpenAI: resumen, título y tareas
    Pipeline->>OpenAI: embeddings
    Pipeline-->>Pipeline: exportación automática (Notion / Drive / OneDrive)
    loop cada 4 s
        App->>API: GET /recordings/:id/status
    end
    API-->>App: completed
```

- El estado vive en MongoDB: si el proceso se cae, los trabajos interrumpidos se **reanudan al arrancar**.
- Cada capacidad de IA está detrás de una interfaz (`SttProvider`, `LlmProvider`,
  `EmbeddingProvider` en [`ai/ai.types.ts`](apps/main-service/src/ai/ai.types.ts)); hoy las implementa
  OpenAI, cambiar de proveedor no toca el resto.
- **Hablantes:** `gpt-transcribe` devuelve solo texto, así que los turnos se **infieren del texto**
  con el modelo ligero (aproximado). Con `OPENAI_STT_MODEL=gpt-4o-transcribe-diarize` hay
  diarización acústica real hasta su apagado (2027-02-26); el código soporta los dos caminos.

---

## 🧭 Mapa de la API

Todo cuelga de **`/api/v1`**, salvo OAuth y MCP, que los clientes esperan en rutas fijas de la raíz.
Las respuestas van envueltas en `{ data, statusCode, … }`. Contrato completo:
**[docs/api-contract.md](docs/api-contract.md)**.

<details>
<summary><b>Ver todas las rutas</b></summary>

| Área | Rutas |
|---|---|
| Auth | `POST /users` (registro) · `POST /auth/login` · `POST /auth/google` · `POST /auth/refresh` · `POST /auth/logout` |
| Grabaciones | `GET·POST /recordings` · `GET·PATCH·DELETE /recordings/:id` · `POST /recordings/:id/upload-complete` · `GET /recordings/:id/status` · `GET /recordings/:id/audio` |
| Papelera | `GET /recycle-bin` · `POST /recycle-bin/recordings/:id/restore` · `DELETE /recycle-bin/recordings/:id` |
| Transcripción | `POST /recordings/:id/transcribe` · `GET /recordings/:id/transcript` · `POST /recordings/:id/speakers/rename` · `POST /transcript-edit` |
| Resúmenes | `GET·POST /recordings/:id/summaries` |
| Plantillas | `GET /templates` · `POST /custom-templates` · `PATCH·DELETE /custom-templates/:id` |
| Tareas | `GET·POST /global-action-items` · `PATCH·DELETE /global-action-items/:id` |
| Mapa mental | `GET·POST /recordings/:id/mindmap` |
| Chat | `GET·POST /chat/sessions` · `DELETE /chat/sessions/:id` · `GET /chat/sessions/:id/messages` · `POST /chat/sessions/:id/messages/stream` (SSE) · `GET /chat/suggestions` |
| Dispositivos | `GET·POST /devices` · `PATCH·DELETE /devices/:id` · `GET /devices/:id/files` |
| Ajustes | `GET·PATCH /settings` · `PUT /settings/language` · `GET /app-defaults` |
| Integraciones | `GET /integrations` · `POST /integrations/{notion,google-drive,onedrive}/connect` · `…/callback` · `PATCH·DELETE …` · `POST …/export/:recordingId` · `GET /integrations/notion/pages` |
| Conexiones con IA | `GET /ai-connections` · `DELETE /ai-connections/:id` · `POST /ai-connections/requests/{lookup,approve,deny}` |
| Voz | `POST /speech` |
| Salud | `GET /health` · `/health/liveness` · `/health/readiness` |
| **Raíz** (sin prefijo) | `/mcp` · `/.well-known/oauth-authorization-server` · `/.well-known/oauth-protected-resource` · `/oauth/{register,authorize,token,revoke}` |

</details>

### 🤖 Servidor MCP

`/mcp` es un servidor [Model Context Protocol](https://modelcontextprotocol.io) de **solo lectura**,
protegido con OAuth 2.1 y registro dinámico de clientes. Cuando un asistente pide acceso, el
usuario lo aprueba con un código desde **Ajustes → Conexiones con IA** en la app, y puede
revocarlo cuando quiera.

| Herramienta | Qué devuelve |
|---|---|
| `search_recordings` | Búsqueda semántica en todas las transcripciones: fragmentos con grabación, fecha y segundo |
| `list_recordings` | Grabaciones de la más nueva a la más vieja, con filtro por texto y por fechas |
| `get_recording` | Fecha, duración, reunión del calendario, resumen, puntos clave y tareas de una grabación |
| `get_transcript` | Transcripción completa: `[mm:ss] Hablante: texto` |
| `list_tasks` | Tareas detectadas o creadas por el usuario |

---

## 🏗️ Arquitectura

Monorepo de NestJS con un servicio (`main-service`) y una capa de repositorios separada.

```
apps/
├── main-service/src/
│   ├── recordings/ transcription/ summaries/ templates/ action-items/
│   ├── chat/  mindmaps/  devices/  settings/  speech/
│   ├── pipeline/        orquestador asíncrono (cola en memoria, reintentos, reanudación)
│   ├── ai/              interfaces de proveedores + implementación OpenAI
│   ├── audio/           ffmpeg: normalizar, trocear, recortes
│   ├── storage/         StorageProvider: local (URLs firmadas) o S3
│   ├── integrations/    Notion, Google Drive, OneDrive + bóveda de tokens cifrados
│   ├── ai-connections/  servidor MCP + servidor de autorización OAuth
│   ├── auth/ users/ health/ common/
│   └── voice-notes.module.ts
└── repositories/
    ├── voice/           esquemas Mongoose del dominio (snake_case = contrato con la app)
    └── users/ access/      usuarios y sus tokens de sesión
libs/
├── database/            conexión a MongoDB
└── amazon/              servicio S3
```

<details>
<summary><b>Stack completo</b></summary>

| Tema | Elección |
|---|---|
| Framework | NestJS 12 (Express), TypeScript 6 |
| Base de datos | MongoDB con Mongoose 9 |
| Auth | Passport JWT, `google-auth-library` (verifica el ID token de Google), bcrypt |
| Validación | `class-validator` + `ValidationPipe` global (whitelist estricta), `zod` |
| IA | SDK oficial de `openai` (Responses API, transcripción, embeddings) |
| Audio | `ffmpeg-static` |
| Almacenamiento | Disco local con URLs firmadas o S3 (`@aws-sdk/client-s3` + presigner) |
| MCP | `@modelcontextprotocol/sdk` |
| Exportación | API de Notion, Google Drive, Microsoft Graph; `docx` para los documentos |
| Tiempo real | Server-Sent Events (chat) |
| Operación | `@nestjs/terminus`, `@nestjs/throttler`, `cache-manager`, Swagger |
| Tests | Vitest con SWC (decoradores y metadatos para la DI) |

</details>

---

## 📚 Documentación

| Documento | Para quién |
|---|---|
| [📖 Manual de usuario (PDF)](MANUAL/manual-de-usuario.pdf) | Usuarios finales: cada pantalla explicada con capturas en tema claro y oscuro |
| [Manual en Markdown](MANUAL/manual-de-usuario.md) | La fuente del PDF (se regenera con `MANUAL/generar-pdf.py`) |
| [docs/api-contract.md](docs/api-contract.md) | El contrato app ↔ backend: rutas, formas y códigos de error |
| [CREDENCIALES.md](CREDENCIALES.md) | Credenciales que usa el backend: cuáles pedir y cuáles se generan |
| [docs/google-sign-in.md](docs/google-sign-in.md) | Configurar el inicio de sesión con Google |
| [docs/migracion-nest-12.md](docs/migracion-nest-12.md) | Notas de la migración a NestJS 12 |
| [USETEAM-POKET-FRONT](../USETEAM-POKET-FRONT) | La app móvil (Expo / React Native) |

---

<div align="center">
<sub><b>useTeam Pocket</b> · Smart Solutions · Uso privado (UNLICENSED)</sub>
</div>
