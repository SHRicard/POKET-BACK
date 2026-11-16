import { Module } from '@nestjs/common';
import { AccessDbModule, UserDbModule } from '../../../repositories';
import { UserController } from './user.controller';
import { UserService } from './user.service';

@Module({
  imports: [UserDbModule, AccessDbModule],
  controllers: [UserController],
  providers: [UserService],
  exports: [UserService],
})
export class UserModule {}
