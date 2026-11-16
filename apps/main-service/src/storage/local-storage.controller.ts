import {
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  PayloadTooLargeException,
  Put,
  Req,
  Res,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiExcludeController } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { Public } from '../auth/decorators/public.decorator';
import {
  LOCAL_STORAGE_ROUTE,
  LocalStorageProvider,
  UploadTooLargeError,
} from './local-storage.provider';
import { StorageOperation, StorageTokenService } from './storage-token.service';
import {
  BYTES_PER_MB,
  DEFAULT_MAX_UPLOAD_MB,
  STORAGE_ENV,
} from './storage.types';

/**
 * Upload/download endpoints of the local storage driver. They are public
 * because access is granted by the signed, expiring token in the URL — the
 * same model as S3 pre-signed URLs.
 */
@ApiExcludeController()
@SkipThrottle()
@Public()
@Controller(LOCAL_STORAGE_ROUTE)
export class LocalStorageController {
  private readonly maxUploadBytes: number;

  constructor(
    private readonly storage: LocalStorageProvider,
    private readonly tokens: StorageTokenService,
    config: ConfigService,
  ) {
    const maxUploadMb = Number(
      config.get(STORAGE_ENV.MAX_UPLOAD_MB) ?? DEFAULT_MAX_UPLOAD_MB,
    );
    this.maxUploadBytes = maxUploadMb * BYTES_PER_MB;
  }

  @Put(':token')
  async upload(@Param('token') token: string, @Req() req: Request) {
    const key = this.authorize(token, 'put');
    try {
      const size_bytes = await this.storage.writeFromStream(
        key,
        req,
        this.maxUploadBytes,
      );
      return { size_bytes };
    } catch (error) {
      if (error instanceof UploadTooLargeError) {
        throw new PayloadTooLargeException({
          code: 'file_too_large',
          message: error.message,
        });
      }
      throw error;
    }
  }

  @Get(':token')
  async download(@Param('token') token: string, @Res() res: Response) {
    const key = this.authorize(token, 'get');
    if (!(await this.storage.stat(key))) {
      throw new NotFoundException({
        code: 'audio_not_found',
        message: 'Audio file not found',
      });
    }
    // `sendFile` handles Range requests, which audio players rely on to seek.
    res.sendFile(this.storage.resolvePath(key));
  }

  private authorize(token: string, operation: StorageOperation): string {
    const key = this.tokens.verify(token, operation);
    if (!key) {
      throw new ForbiddenException({
        code: 'invalid_storage_token',
        message: 'The storage URL is invalid or has expired',
      });
    }
    return key;
  }
}
