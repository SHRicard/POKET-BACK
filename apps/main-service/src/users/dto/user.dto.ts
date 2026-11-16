import { ApiProperty } from '@nestjs/swagger';
import {
  IsEmail,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';

export class RegisterUserDto {
  @ApiProperty({ example: 'Juan Pérez', minLength: 2, maxLength: 100 })
  @IsString()
  @MinLength(2, {
    message: 'El nombre completo debe tener al menos 2 caracteres',
  })
  @MaxLength(100, {
    message: 'El nombre completo no puede tener más de 100 caracteres',
  })
  @Matches(/^[\p{L} ]+$/u, {
    message: 'El nombre completo solo puede contener letras y espacios',
  })
  fullName: string;

  @ApiProperty({ example: 'juan.perez@example.com' })
  @IsEmail({}, { message: 'El correo electrónico no es válido' })
  email: string;

  @ApiProperty({ example: '********', minLength: 8 })
  @IsString()
  @MinLength(8, { message: 'La contraseña debe tener al menos 8 caracteres' })
  password: string;
}

/** Public view of a user: never includes the password hash. */
export interface PublicUser {
  id: string;
  email: string;
  fullName: string;
  role: string;
  profileImage?: string;
  language: string;
}
