import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createWriteStream } from 'fs';
import { copyFile, mkdir, rename, rm, stat } from 'fs/promises';
import { dirname, resolve, sep } from 'path';
import { Readable, Transform } from 'stream';
import { pipeline } from 'stream/promises';
import { StorageTokenService } from './storage-token.service';
import {
  STORAGE_ENV,
  StorageProvider,
  StoredObjectInfo,
  UploadTarget,
  UrlContext,
} from './storage.types';

const DEFAULT_LOCAL_DIR = 'storage-data';
const PARTIAL_SUFFIX = '.partial';
export const LOCAL_STORAGE_ROUTE = 'storage/local';

export class UploadTooLargeError extends Error {
  constructor(maxBytes: number) {
    super(`Upload exceeds the limit of ${maxBytes} bytes`);
    this.name = 'UploadTooLargeError';
  }
}

/** Filesystem-backed storage for development and single-node deployments. */
@Injectable()
export class LocalStorageProvider implements StorageProvider {
  private readonly rootDir: string;

  constructor(
    config: ConfigService,
    private readonly tokens: StorageTokenService,
  ) {
    this.rootDir = resolve(
      config.get<string>(STORAGE_ENV.LOCAL_DIR) || DEFAULT_LOCAL_DIR,
    );
  }

  createUploadTarget(
    key: string,
    mime: string,
    context: UrlContext,
  ): Promise<UploadTarget> {
    return Promise.resolve({
      url: this.signedUrl(key, 'put', context),
      method: 'PUT',
      headers: { 'Content-Type': mime },
    });
  }

  createDownloadUrl(key: string, context: UrlContext): Promise<string> {
    return Promise.resolve(this.signedUrl(key, 'get', context));
  }

  async stat(key: string): Promise<StoredObjectInfo | null> {
    try {
      const info = await stat(this.resolvePath(key));
      return { sizeBytes: info.size };
    } catch (error) {
      if (isNotFound(error)) return null;
      throw error;
    }
  }

  async downloadToFile(key: string, destinationPath: string): Promise<void> {
    await copyFile(this.resolvePath(key), destinationPath);
  }

  async delete(key: string): Promise<void> {
    await rm(this.resolvePath(key), { force: true });
  }

  /** Streams an upload to disk, rejecting bodies larger than `maxBytes`. */
  async writeFromStream(
    key: string,
    source: Readable,
    maxBytes: number,
  ): Promise<number> {
    const finalPath = this.resolvePath(key);
    const partialPath = `${finalPath}${PARTIAL_SUFFIX}`;
    await mkdir(dirname(finalPath), { recursive: true });

    let writtenBytes = 0;
    const sizeGuard = new Transform({
      transform(chunk: Buffer, _encoding, callback) {
        writtenBytes += chunk.length;
        callback(
          writtenBytes > maxBytes ? new UploadTooLargeError(maxBytes) : null,
          chunk,
        );
      },
    });

    try {
      await pipeline(source, sizeGuard, createWriteStream(partialPath));
      await rename(partialPath, finalPath);
    } catch (error) {
      await rm(partialPath, { force: true });
      throw error;
    }
    return writtenBytes;
  }

  /** Absolute path for a key, guarded against path traversal. */
  resolvePath(key: string): string {
    const absolute = resolve(this.rootDir, key);
    if (!absolute.startsWith(`${this.rootDir}${sep}`)) {
      throw new Error(`Storage key escapes the storage root: ${key}`);
    }
    return absolute;
  }

  private signedUrl(
    key: string,
    operation: 'put' | 'get',
    context: UrlContext,
  ): string {
    const token = this.tokens.sign(key, operation);
    return `${context.apiBaseUrl}/${LOCAL_STORAGE_ROUTE}/${token}`;
  }
}

function isNotFound(error: unknown): boolean {
  return (error as NodeJS.ErrnoException)?.code === 'ENOENT';
}
