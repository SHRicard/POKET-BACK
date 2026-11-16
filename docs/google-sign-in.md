# Login con Google — guía para el backend

La app móvil (useTeam Pocket) inicia sesión con Google de forma **nativa**: el celular muestra el
selector de cuentas de Google, obtiene un **ID token** y lo envía al backend. El backend verifica
ese token con Google y devuelve **sus propios** tokens JWT, igual que `POST /auth/login`.

```
App ──(selector de cuentas)──► Google ──► idToken
App ──POST /auth/google { idToken }──► Backend ──verifyIdToken (audience = GOOGLE_CLIENT_ID)──► Google
App ◄── { user, accessToken, refreshToken } ── Backend
```

El endpoint `POST /auth/google` ya existe y funciona con este flujo. Esta guía cubre la
configuración en Google Cloud y los ajustes de seguridad y limpieza que hay que hacer antes de
usarlo en producción.

---

## 1. Google Cloud Console

Proyecto: **`651275238622`** (demo). Menú: **APIs y servicios → Credenciales**.

> ⚠️ El client ID **Web** y el **Android** tienen que estar en el **mismo proyecto**. Si no, el
> celular falla con `DEVELOPER_ERROR`. El número antes del guion en cada client ID es el número
> del proyecto.

### 1.1 Client ID **Web** (creado)

`651275238622-pthr7rmijgojns402j8vr4tn9gvhqt67.apps.googleusercontent.com`

- Es el valor de `GOOGLE_CLIENT_ID` en el `.env` del backend.
- La app lo usa como `webClientId` (`EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` en el front). Por eso el
  `idToken` que llega al backend tiene `aud = GOOGLE_CLIENT_ID` y `verifyIdToken` lo acepta.
- Front y back deben tener **exactamente el mismo valor**.

### 1.2 Client ID **Android** (creado)

`651275238622-p703mageq33qu44n5lc0h3vo7d9vvoff.apps.googleusercontent.com`

**Crear credenciales → ID de cliente de OAuth → Tipo: Android**

| Campo | Valor |
|---|---|
| Nombre del paquete | `com.useteam.pocket` |
| Huella SHA-1 (desarrollo) | `5E:8F:16:06:2E:A3:CD:2C:4A:0D:54:78:76:BA:A6:F3:8C:AB:F6:25` |

- Este client ID **no se configura en ningún código**. Google lo usa solo para autorizar a la app
  (paquete + firma) a pedir tokens.
- La SHA-1 de arriba es la de la clave de **desarrollo** (`android/app/debug.keystore`). Para
  obtenerla de nuevo:
  ```bash
  keytool -list -v -keystore android/app/debug.keystore -storepass android | grep SHA1
  ```
- **Producción:** cuando la app se publique en Play Store, crea **otro** client ID Android con la
  SHA-1 de *App signing key certificate* (Play Console → Configuración → Integridad de la app). Si
  usas EAS Build, también la del keystore de EAS (`npx eas-cli credentials`).

### 1.3 Pantalla de consentimiento OAuth

- **APIs y servicios → Pantalla de consentimiento de OAuth**: nombre "useTeam Pocket", logo,
  correo de soporte.
- Alcances: `email`, `profile`, `openid` (no sensibles, no requieren verificación de Google).
- Mientras esté en modo **Prueba**, solo pueden entrar los correos agregados como *usuarios de
  prueba*. Para abrirlo a todos: **Publicar app**.

### 1.4 iOS (más adelante)

Crear un client ID **iOS** con bundle ID `com.useteam.pocket`. El front necesitará su
`iosUrlScheme` en `app.json`. El backend no cambia (el `idToken` sigue teniendo como audiencia
el client ID web).

---

## 2. Variables de entorno del backend

```env
GOOGLE_CLIENT_ID=651275238622-pthr7rmijgojns402j8vr4tn9gvhqt67.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=<secreto del client web>   # no lo usa este flujo, ver abajo
```

Ya aplicado en `.env`. **Reiniciar el backend** después de cambiarlo: solo se lee al arrancar.

- `GOOGLE_CLIENT_SECRET` **no se usa** en este flujo (verificar un ID token no necesita secreto).
  Solo lo usa la estrategia de Passport para el login web por redirección.
- ⚠️ Las credenciales actuales son de **demo** y el secreto se compartió en un chat. Antes de
  producción: crear credenciales nuevas (o *Restablecer secreto* en el client web) y rotar las
  demás claves del `.env` que se compartieron.
- Si otra app (por ejemplo un front web) ya usaba el client ID anterior (`703146407117-…`) para
  iniciar sesión con Google, dejará de funcionar con este backend: tiene que pasar a usar el nuevo
  client ID web.

---

## 3. Cambios en el código (en orden de prioridad)

Archivos: `apps/main-service/src/auth/auth.controller.ts` y `auth.service.ts`.

### 3.1 🔴 Seguridad: quitar la validación por *access token*

Hoy, si el token no es un ID token válido, `validateGoogleToken` lo prueba como **access token**
contra `https://www.googleapis.com/oauth2/v3/userinfo`. Ese camino **no comprueba para qué app se
emitió el token**: cualquier app de terceros que obtenga un access token de un usuario (con
alcance `email`) puede enviarlo a `/auth/google` e **iniciar sesión como ese usuario**.

La app móvil solo envía ID tokens, así que ese camino no hace falta. Eliminarlo:

```ts
async validateGoogleToken(idToken: string): Promise<GooglePayload> {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) throw new InternalServerErrorException('GOOGLE_CLIENT_ID is not configured');

  try {
    const ticket = await this.googleClient.verifyIdToken({ idToken, audience: [clientId] });
    const payload = ticket.getPayload();

    // 3.2: solo correos verificados por Google
    if (!payload?.email || !payload.email_verified) {
      throw new UnauthorizedException('Google account email is not verified');
    }

    return {
      sub: payload.sub,
      email: payload.email.toLowerCase(),
      name: payload.name ?? '',
      given_name: payload.given_name ?? '',
      family_name: payload.family_name ?? '',
      picture: payload.picture ?? '',
      email_verified: true,
    };
  } catch (error) {
    this.logger.warn(`Invalid Google ID token: ${(error as Error).message}`);
    throw new UnauthorizedException('Invalid Google token');
  }
}
```

> Si el front web necesita el flujo con access token en el futuro, la forma segura es validar
> el token en `https://oauth2.googleapis.com/tokeninfo?access_token=…` y comprobar que `aud` /
> `azp` sea uno de tus client IDs antes de confiar en el correo.

### 3.2 🔴 Seguridad: exigir `email_verified`

El usuario se busca por correo y, si existe, se inicia sesión **en esa cuenta**. Sin comprobar
`email_verified`, un correo no verificado podría dar acceso a una cuenta creada con contraseña
por otra persona. Incluido en el código de 3.1.

### 3.3 🟠 No registrar tokens en los logs

Borrar estas líneas (el ID token es una credencial):

- `auth.controller.ts`: `console.log('Datos recibidos para login con Google:', googleData);`
- `auth.controller.ts`: `console.log('Token recibido:', token);`
- `auth.service.ts`: `console.log('Procesando login con Google:', data);`

### 3.4 🟠 DTO validado en lugar de `@Body() googleData: any`

Crear `apps/main-service/src/auth/dto/google-login.dto.ts`:

```ts
import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';

export class GoogleLoginDto {
  @ApiProperty({ description: 'Google ID token obtained on the client' })
  @IsString()
  @IsNotEmpty()
  idToken: string;
}
```

Y simplificar el controller (el `ValidationPipe` global con `forbidNonWhitelisted` rechaza
cualquier otro campo con 400):

```ts
@Post('google')
@Public()
@HttpCode(HttpStatus.OK)
@Throttle({ default: { limit: 5, ttl: 60000 } })
@ApiOperation({ summary: 'Iniciar sesión con Google (ID token)' })
async googleLogin(
  @Body() { idToken }: GoogleLoginDto,
  @Ip() ipAddress: string,
  @Headers('user-agent') userAgent: string,
) {
  return this.authService.googleLogin(idToken, ipAddress, userAgent || 'Unknown');
}
```

`authService.googleLogin` pasa a recibir `idToken: string` y se elimina toda la lógica de
`credential` / `token` / `accessToken`. Ventaja extra: hoy, sin token, el controller hace
`throw new Error(...)` → **500**; con el DTO responde **400** con un mensaje claro.

> ⚠️ Si el **front web** actual envía `{ credential }` (Google Identity Services), hay que
> cambiarlo para que envíe `{ idToken: credential }` al mismo tiempo que se despliega esto.

### 3.5 🟡 Nombre del usuario nuevo

Al crear el usuario se usa `fullName: googlePayload.name`. La regla de `fullName` (solo letras y
espacios, 2–100) no se aplica aquí, así que un nombre de Google con números o símbolos se guarda
igual, y luego el usuario no podría editarlo sin corregirlo. Opcional: limpiarlo
(`name.replace(/[^\p{L} ]/gu, '').trim()`) y usar la parte local del correo si queda vacío.

### 3.6 🟡 Documentar en el contrato

Agregar a `docs/api-contract.md`, sección **Auth**:

```md
| POST | `/auth/google` **public** | `{ idToken }` (Google ID token, audience = GOOGLE_CLIENT_ID) | `{ user: { id, email, fullName, ... }, accessToken, refreshToken }` |
```

---

## 4. Probar

1. Backend corriendo y la app compilada con el paquete nuevo:
   ```bash
   npx expo prebuild --clean
   echo "sdk.dir=$HOME/Android/Sdk" > android/local.properties   # si no hay ANDROID_HOME
   npx expo run:android
   ```
2. En el login: **Continuar con Google** → elegir cuenta → debe entrar a la app.
3. Casos a comprobar:

| Caso | Resultado esperado |
|---|---|
| Correo nuevo | Se crea el usuario y entra |
| Correo que ya existe (registrado con contraseña) | Entra en esa misma cuenta |
| Cancelar el selector | Vuelve al login sin error |
| `curl -X POST …/auth/google -d '{"idToken":"basura"}'` | **401** |
| `curl -X POST …/auth/google -d '{}'` | **400** (con el DTO) |
| Un *access token* de Google en `idToken` | **401** (tras 3.1) |

### Errores frecuentes

| Síntoma | Causa |
|---|---|
| `DEVELOPER_ERROR` (código 10) en el celular | El paquete o la SHA-1 no coinciden con el client ID Android, o falta crearlo. Los cambios en Google Cloud pueden tardar unos minutos. |
| 401 "Invalid Google token" con un token real | `GOOGLE_CLIENT_ID` del backend ≠ `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` del front. |
| "Access blocked: app not verified" / solo algunos pueden entrar | La pantalla de consentimiento está en modo *Prueba*: agregar usuarios de prueba o publicarla. |
| 429 | Throttle de 5 intentos por minuto en `/auth/google`. |
