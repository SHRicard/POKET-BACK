import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { LocalStorageController } from './local-storage.controller';
import { LocalStorageProvider } from './local-storage.provider';
import { S3StorageProvider } from './s3-storage.provider';
import { StorageTokenService } from './storage-token.service';
import {
  STORAGE_DRIVERS,
  STORAGE_ENV,
  STORAGE_PROVIDER,
  StorageProvider,
} from './storage.types';

@Module({
  imports: [ConfigModule],
  controllers: [LocalStorageController],
  providers: [
    StorageTokenService,
    LocalStorageProvider,
    {
      provide: STORAGE_PROVIDER,
      inject: [ConfigService, LocalStorageProvider],
      useFactory: (
        config: ConfigService,
        local: LocalStorageProvider,
      ): StorageProvider => {
        const driver =
          config.get<string>(STORAGE_ENV.DRIVER) || STORAGE_DRIVERS.LOCAL;
        return driver === STORAGE_DRIVERS.S3
          ? new S3StorageProvider(config)
          : local;
      },
    },
  ],
  exports: [STORAGE_PROVIDER],
})
export class StorageModule {}
