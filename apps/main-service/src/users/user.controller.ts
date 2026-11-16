import { Body, Controller, HttpStatus, Post } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { Public } from '../auth/decorators/public.decorator';
import { PublicUser, RegisterUserDto } from './dto/user.dto';
import { UserService } from './user.service';

@ApiTags('users')
@Controller('users')
export class UserController {
  constructor(private readonly userService: UserService) {}

  @Post()
  @Public()
  @ApiOperation({ summary: 'Registrar un usuario con correo y contraseña' })
  @ApiResponse({
    status: HttpStatus.CREATED,
    description: 'Usuario registrado',
  })
  @ApiResponse({
    status: HttpStatus.CONFLICT,
    description: 'El correo ya está registrado',
  })
  async create(@Body() dto: RegisterUserDto): Promise<PublicUser> {
    const user = await this.userService.create(dto);
    return this.userService.toPublic(user);
  }
}
