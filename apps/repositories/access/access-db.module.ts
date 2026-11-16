import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AccessEntity, AccessSchema } from './access.schema';
import { AccessGateway } from './access.gateway';

@Module({
  imports: [
    MongooseModule.forFeature([
      { name: AccessEntity.name, schema: AccessSchema },
    ]),
  ],
  providers: [AccessGateway],
  exports: [MongooseModule, AccessGateway],
})
export class AccessDbModule {}
