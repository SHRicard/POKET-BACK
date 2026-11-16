import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { UserModule } from '../users/user.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtExpiresIn } from './types/auth.types';
import { SecurityService } from './services/security.service';
import { JwtStrategy } from './strategies/jwt.strategy';
import { JwtAuthGuard } from './guards/jwt-auth.guard';

@Module({
  imports: [
    ConfigModule,
    PassportModule.register({ defaultStrategy: 'jwt' }),
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        secret:
          configService.get<string>('JWT_SECRET') || 'hard-to-guess-secret',
        signOptions: {
          expiresIn: configService.get<JwtExpiresIn>('JWT_EXPIRATION') || '15m',
          issuer:
            configService.get<string>('JWT_ISSUER') || 'useteam-pocket-api',
          audience:
            configService.get<string>('JWT_AUDIENCE') ||
            'useteam-pocket-client',
        },
      }),
    }),
    UserModule,
  ],
  controllers: [AuthController],
  providers: [AuthService, SecurityService, JwtStrategy, JwtAuthGuard],
  exports: [AuthService, JwtStrategy, PassportModule],
})
export class AuthModule {}
