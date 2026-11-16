# Migración a NestJS 12 y limpieza del template

## Qué se quitó

- **ai-service** (microservicio RabbitMQ): carpeta `apps/ai-service`, proyecto en `nest-cli.json`, scripts `start:ai*`, servicios `ai-service` y `rabbitmq` en `docker-compose.yml`.
- Dependencias sin uso: `@nestjs/microservices`, `amqplib`, `amqp-connection-manager`, `@nestjs/axios`, `lodash`, `uuid`, `winston`, `helmet`, `compression`, `jsonwebtoken`, `swagger-ui-express`, `multer` (la trae `@nestjs/platform-express`).
- Tooling sin uso: webpack/ts-loader (el build usa `tsc`), Jest/ts-jest/supertest (reemplazados por Vitest), ts-node, `@swc/cli`, `@eslint/eslintrc`.

## Versiones principales

| Paquete | Antes | Ahora |
|---|---|---|
| NestJS (core, common, etc.) | 10.4 | 12.5 |
| @nestjs/cli | 10.4 | 12.0 |
| TypeScript | 5.8 | 6.0 |
| Mongoose | 8.17 | 9.12 |
| cache-manager | 5 | 7 (+ keyv) |
| @nestjs/throttler | 5 | 6 |
| @nestjs-modules/mailer / nodemailer | 2 / 6 | 4 / 10 |
| ESLint | 9 | 10 |
| Test runner | Jest 29 | Vitest 5 |

## Cambios de configuración

- **Módulos**: Nest 12 publica sus paquetes solo como ESM. La app sigue en CommonJS y los carga con `require(esm)` de Node (>= 22.12). `tsconfig.json` usa `module`/`moduleResolution: nodenext`.
- **TypeScript 6** activa `strict` por defecto; se fija `strict: false` + `strictNullChecks: true` para mantener el comportamiento previo. `baseUrl` está deprecado, así que los imports `libs/...` pasaron a rutas relativas.
- **Build**: `nest-cli.json` deja de ser monorepo y usa el builder `tsc`. La salida queda en `dist/apps/main-service/src/main.js`.
- **Tests**: Jest no puede cargar Nest 12 en Node < 24.9, por eso se usa Vitest + `unplugin-swc` (`vitest.config.mts`).

## Cambios de código

- `@nestjs/config`: las opciones de validación van ahora en `validationOptions.libraryOptions`.
- `@nestjs/jwt`: `expiresIn` está tipado (`StringValue | number`). Se usa el tipo `JwtExpiresIn` (`auth/types/auth.types.ts`).
- Mongoose 9: los tipos `XDocument` pasan a `HydratedDocument<X>`; `UserResponse` es la forma plana del usuario sin `password`.
- `@nestjs/swagger` 12: `type: 'object'` sin `properties` ya no tipa; se usa `type: Object` (genera el mismo OpenAPI).
- `GoogleStrategy`: `getOrThrow('GOOGLE_CLIENT_ID')` (passport ya fallaba sin él) y validación de email ausente.

## Verificado

`npm run build`, `npm run start`, `npm run start:dev`, `npm test` y `npm run typecheck` pasan. El OpenAPI generado tiene las mismas 39 operaciones y 18 schemas que antes, y los endpoints responden los mismos códigos.
