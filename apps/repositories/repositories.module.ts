import { Module } from '@nestjs/common';
import { UserDbModule } from './users/user-db.module';
import { AccessDbModule } from './access/access-db.module';

@Module({
  imports: [UserDbModule, AccessDbModule],
  exports: [UserDbModule, AccessDbModule],
})
export class RepositoriesModule {}
