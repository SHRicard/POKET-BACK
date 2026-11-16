import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { EncryptionService } from './services/encryption.service';

@Module({
  imports: [ConfigModule],
  controllers: [],
  providers: [EncryptionService],
  exports: [EncryptionService],
})
export class CommonModule {}
