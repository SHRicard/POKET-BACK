import {
  HttpException,
  Injectable,
  InternalServerErrorException,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import {
  OAuth2Client,
  TokenPayload as TokenPayloadGoogle,
} from 'google-auth-library';
import * as crypto from 'crypto';
import * as bcrypt from 'bcrypt';
import { UserService } from '../users/user.service';
import { SecurityService } from './services/security.service';
import {
  AuthProvider,
  UserDocument,
} from '../../../repositories/users/user.schema';
import {
  AuthResponse,
  GooglePayload,
  JwtExpiresIn,
  TokenPayload,
  TokenResponse,
} from './types/auth.types';

@Injectable()
export class AuthService {
  private readonly googleClient = new OAuth2Client(
    process.env.GOOGLE_CLIENT_ID,
  );
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private jwtService: JwtService,
    private configService: ConfigService,
    private userService: UserService,
    private securityService: SecurityService,
  ) {}

  private get refreshSecret(): string {
    return (
      this.configService.get<string>('JWT_REFRESH_SECRET') ||
      this.configService.get<string>('JWT_SECRET') ||
      'hard-to-guess-secret'
    );
  }

  /**
   * Verifica un Google ID token emitido para GOOGLE_CLIENT_ID.
   * Solo se aceptan ID tokens: un access token no indica para qué app se emitió.
   */
  async validateGoogleToken(idToken: string): Promise<GooglePayload> {
    const clientId = process.env.GOOGLE_CLIENT_ID;
    if (!clientId) {
      throw new InternalServerErrorException(
        'GOOGLE_CLIENT_ID is not configured',
      );
    }

    let payload: TokenPayloadGoogle | undefined;
    try {
      const ticket = await this.googleClient.verifyIdToken({
        idToken,
        audience: [clientId],
      });
      payload = ticket.getPayload();
    } catch (error) {
      this.logger.warn(`Invalid Google ID token: ${(error as Error).message}`);
      throw new UnauthorizedException('Invalid Google token');
    }

    if (!payload?.email) {
      throw new UnauthorizedException('Invalid Google token');
    }
    // Solo correos verificados por Google: el login se enlaza a la cuenta con ese correo.
    if (!payload.email_verified) {
      throw new UnauthorizedException('Google account email is not verified');
    }

    return {
      sub: payload.sub,
      email: payload.email.toLowerCase(),
      name: payload.name ?? '',
      picture: payload.picture ?? '',
    };
  }

  /** Limpia el nombre de Google para que cumpla la regla de fullName (solo letras y espacios, 2–100). */
  private buildFullNameFromGoogle(payload: GooglePayload): string {
    const clean = (value: string) =>
      value
        .replace(/[^\p{L} ]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim();

    let name = clean(payload.name);
    if (name.length < 2) name = clean(payload.email.split('@')[0]);
    if (name.length < 2) name = 'Usuario';
    return name.slice(0, 100).trim();
  }

  async googleLogin(idToken: string): Promise<AuthResponse> {
    try {
      const google = await this.validateGoogleToken(idToken);

      if (await this.securityService.isUserLockedOut(google.email)) {
        throw new UnauthorizedException(
          'Account temporarily locked due to multiple failed login attempts',
        );
      }

      let user = await this.userService.findByEmail(google.email);
      if (!user) {
        user = await this.userService.create({
          email: google.email,
          fullName: this.buildFullNameFromGoogle(google),
          password: crypto.randomBytes(32).toString('hex'),
          authProvider: AuthProvider.GOOGLE,
          language: 'es',
          profileImage: google.picture,
        });
        this.logger.log(`Usuario creado con Google: ${user.id}`);
      }

      await this.securityService.clearFailedAttempts(google.email);
      return this.startSession(user);
    } catch (error) {
      if (error instanceof HttpException) throw error;
      this.logger.error(`Google login error: ${(error as Error).message}`);
      throw new UnauthorizedException('Google authentication failed');
    }
  }

  async login(email: string, password: string): Promise<AuthResponse> {
    if (await this.securityService.isUserLockedOut(email)) {
      throw new UnauthorizedException(
        'Cuenta temporalmente bloqueada debido a múltiples intentos fallidos',
      );
    }

    const user = await this.userService.findByEmail(email);
    const isPasswordValid =
      !!user && (await bcrypt.compare(password, user.password || ''));
    if (!user || !isPasswordValid) {
      await this.securityService.recordFailedAttempt(email);
      throw new UnauthorizedException('Credenciales inválidas');
    }

    await this.securityService.clearFailedAttempts(email);
    return this.startSession(user);
  }

  /** Emits a token pair, stores it as the user's current one and returns it with the user. */
  private async startSession(user: UserDocument): Promise<AuthResponse> {
    const tokens = this.generateTokens(user);
    await this.userService.saveTokens(user.id, tokens);
    return { user: this.userService.toPublic(user), ...tokens };
  }

  generateTokens(user: UserDocument): TokenResponse {
    const basePayload = {
      sub: user.id,
      email: user.email,
      role: user.role,
      iat: Math.floor(Date.now() / 1000),
      jti: crypto.randomUUID(),
    };

    const accessToken = this.jwtService.sign(
      { ...basePayload, type: 'access' },
      {
        expiresIn:
          this.configService.get<JwtExpiresIn>('JWT_EXPIRATION') || '15m',
      },
    );
    const refreshToken = this.jwtService.sign(
      { ...basePayload, type: 'refresh' },
      {
        secret: this.refreshSecret,
        expiresIn:
          this.configService.get<JwtExpiresIn>('JWT_REFRESH_EXPIRATION') ||
          '7d',
      },
    );

    return { accessToken, refreshToken };
  }

  async validateJwtUser(payload: TokenPayload): Promise<UserDocument> {
    try {
      return await this.userService.findOne(payload.sub);
    } catch {
      throw new UnauthorizedException('Invalid token');
    }
  }

  async refreshToken(refreshToken: string): Promise<TokenResponse> {
    try {
      const payload = this.jwtService.verify<TokenPayload & { exp: number }>(
        refreshToken,
        {
          secret: this.refreshSecret,
        },
      );

      if (
        payload.jti &&
        (await this.securityService.isTokenBlacklisted(payload.jti))
      ) {
        throw new UnauthorizedException('Token has been revoked');
      }
      if (payload.type !== 'refresh') {
        throw new UnauthorizedException('Invalid token type');
      }

      const user = await this.userService.findOne(payload.sub);

      // Solo vale el último refresh token emitido para el usuario.
      const storedAccess = await this.userService.findAccessByUserId(user.id);
      if (!storedAccess || storedAccess.refreshToken !== refreshToken) {
        throw new UnauthorizedException('Refresh token inválido');
      }

      if (payload.jti) {
        await this.securityService.blacklistToken(
          payload.jti,
          payload.exp * 1000,
        );
      }

      const tokens = this.generateTokens(user);
      await this.userService.saveTokens(user.id, tokens);
      return tokens;
    } catch (error) {
      const name = (error as Error).name;
      if (name === 'TokenExpiredError') {
        throw new UnauthorizedException('Refresh token expirado');
      }
      if (name === 'JsonWebTokenError') {
        throw new UnauthorizedException('Refresh token inválido');
      }
      this.logger.error(`Token refresh error: ${(error as Error).message}`);
      throw new UnauthorizedException('Refresh token inválido o expirado');
    }
  }

  async logout(userId: string): Promise<{ message: string }> {
    await this.userService.saveTokens(userId, {
      accessToken: '',
      refreshToken: '',
    });
    return { message: 'Sesión cerrada exitosamente' };
  }
}
