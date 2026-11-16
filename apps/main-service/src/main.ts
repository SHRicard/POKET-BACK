import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { RequestMethod, ValidationPipe } from '@nestjs/common';
import { API_GLOBAL_PREFIX } from './common/constants/api.constants';
import { OAUTH_ROOT_ROUTES } from './ai-connections/oauth.controller';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // Real client protocol / IP behind a local proxy or tunnel (X-Forwarded-*):
  // OAuth and MCP URLs must use the public https origin.
  app.set('trust proxy', 'loopback');

  // Every route is served under /api/v1 (see docs/api-contract.md), except the
  // OAuth / MCP routes, which clients expect at fixed root paths.
  app.setGlobalPrefix(API_GLOBAL_PREFIX, {
    exclude: OAUTH_ROOT_ROUTES.map((path) => ({
      path,
      method: RequestMethod.ALL,
    })),
  });

  // Configurar ValidationPipe global para validación de DTOs
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      forbidNonWhitelisted: true,
    }),
  );

  // Configurar CORS para permitir peticiones desde el frontend
  app.enableCors({
    // origin: ['http://localhost:3001'], // Ajusta esto según donde esté tu frontend
    origin: '*', // Ajusta esto según donde esté tu frontend
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
    credentials: true,
  });

  // Configurar Swagger
  const config = new DocumentBuilder()
    .setTitle('Voice Notes API')
    .setDescription(
      'Voice recordings, transcription, summaries, tasks and chat',
    )
    .setVersion('1.0')
    .addTag('users', 'Operaciones relacionadas con usuarios')
    .addTag('auth', 'Autenticación y autorización')
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        name: 'JWT',
        description: 'Ingrese el token JWT',
        in: 'header',
      },
      'access-token',
    )
    .build();

  const document = SwaggerModule.createDocument(app, config);
  SwaggerModule.setup('api/docs', app, document, {
    swaggerOptions: {
      persistAuthorization: true,
    },
  });

  await app.listen(process.env.PORT ?? 3000);
  console.log(`La aplicación está ejecutándose en: ${await app.getUrl()}`);
  console.log(
    `La documentación Swagger está disponible en: ${await app.getUrl()}/api/docs`,
  );
}
bootstrap();
