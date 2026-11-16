import type { JwtSignOptions } from '@nestjs/jwt';
import type { PublicUser } from '../../users/dto/user.dto';

/** Duración aceptada por jsonwebtoken (segundos o string tipo '15m', '7d'). */
export type JwtExpiresIn = NonNullable<JwtSignOptions['expiresIn']>;

export interface GooglePayload {
  sub: string;
  email: string;
  name: string;
  picture: string;
}

export interface TokenPayload {
  sub: string;
  email: string;
  role: string;
  iat: number;
  jti?: string;
  type?: 'access' | 'refresh';
  exp?: number;
}

export interface TokenResponse {
  accessToken: string;
  refreshToken: string;
}

export interface AuthResponse extends TokenResponse {
  user: PublicUser;
}
