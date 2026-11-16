import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { CacheModule } from '@nestjs/cache-manager';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';
import { TerminusModule } from '@nestjs/terminus';
import { APP_GUARD, APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';

// Application modules
import { DatabaseModule } from '../../../libs/database/src';
import { RepositoriesModule } from '../../repositories/repositories.module';
import { UserModule } from './users/user.module';
import { AuthModule } from './auth/auth.module';
import { CommonModule } from './common/common.module';
import { HealthModule } from './health/health.module';

// Guards
import { JwtAuthGuard } from './auth/guards/jwt-auth.guard';

// Filters and Interceptors (to be implemented in CommonModule)
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { TransformInterceptor } from './common/interceptors/transform.interceptor';
import { LoggingInterceptor } from './common/interceptors/logging.interceptor';
import { VoiceNotesModule } from './voice-notes.module';

@Module({
  imports: [
    // Configuration with validation
    ConfigModule.forRoot({
      isGlobal: true,
      cache: true,
      expandVariables: true,
      validationOptions: {
        libraryOptions: { allowUnknown: true, abortEarly: false },
      },
    }),

    // Cache configuration
    CacheModule.registerAsync({
      isGlobal: true,
      useFactory: (configService: ConfigService) => ({
        ttl: configService.get<number>('CACHE_TTL', 300000), // 5 minutes default
        max: configService.get<number>('CACHE_MAX_ITEMS', 1000),
      }),
      inject: [ConfigService],
    }),

    // Rate limiting configuration
    ThrottlerModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: (configService: ConfigService) => [
        {
          name: 'short',
          ttl: configService.get<number>('THROTTLE_SHORT_TTL', 1000),
          limit: configService.get<number>('THROTTLE_SHORT_LIMIT', 30),
        },
        {
          name: 'medium',
          ttl: configService.get<number>('THROTTLE_MEDIUM_TTL', 10000),
          limit: configService.get<number>('THROTTLE_MEDIUM_LIMIT', 150),
        },
        {
          name: 'long',
          ttl: configService.get<number>('THROTTLE_LONG_TTL', 60000),
          limit: configService.get<number>('THROTTLE_LONG_LIMIT', 600),
        },
      ],
      inject: [ConfigService],
    }),

    // Health check module
    TerminusModule,

    // Application modules
    DatabaseModule,
    RepositoriesModule, // Register all database schemas
    CommonModule, // Load first to provide utilities
    HealthModule,
    AuthModule,
    UserModule,
    VoiceNotesModule,
  ],
  providers: [
    // Global exception filter
    {
      provide: APP_FILTER,
      useClass: AllExceptionsFilter,
    },

    // Global interceptors
    {
      provide: APP_INTERCEPTOR,
      useClass: LoggingInterceptor,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: TransformInterceptor,
    },

    // Global guards
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
  ],
})
export class AppModule {}
