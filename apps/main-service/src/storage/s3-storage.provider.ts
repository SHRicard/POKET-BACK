import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { ConfigService } from '@nestjs/config';
import { createWriteStream } from 'fs';
import { Readable } from 'stream';
import { pipeline } from 'stream/promises';
import {
  SIGNED_URL_TTL_SECONDS,
  StorageProvider,
  StoredObjectInfo,
  UploadTarget,
} from './storage.types';

const S3_NOT_FOUND_ERROR = 'NotFound';

/** S3 (or S3-compatible) storage using pre-signed URLs; the bucket stays private. */
export class S3StorageProvider implements StorageProvider {
  private readonly client: S3Client;
  private readonly bucket: string;

  constructor(config: ConfigService) {
    this.bucket = config.getOrThrow<string>('S3_BUCKET_NAME');
    this.client = new S3Client({
      region: config.getOrThrow<string>('AWS_REGION'),
      credentials: {
        accessKeyId: config.getOrThrow<string>('AWS_ACCESS_KEY_ID'),
        secretAccessKey: config.getOrThrow<string>('AWS_SECRET_ACCESS_KEY'),
      },
    });
  }

  async createUploadTarget(key: string, mime: string): Promise<UploadTarget> {
    const command = new PutObjectCommand({
      Bucket: this.bucket,
      Key: key,
      ContentType: mime,
    });
    const url = await getSignedUrl(this.client, command, {
      expiresIn: SIGNED_URL_TTL_SECONDS,
    });
    return { url, method: 'PUT', headers: { 'Content-Type': mime } };
  }

  createDownloadUrl(key: string): Promise<string> {
    const command = new GetObjectCommand({ Bucket: this.bucket, Key: key });
    return getSignedUrl(this.client, command, {
      expiresIn: SIGNED_URL_TTL_SECONDS,
    });
  }

  async stat(key: string): Promise<StoredObjectInfo | null> {
    try {
      const head = await this.client.send(
        new HeadObjectCommand({ Bucket: this.bucket, Key: key }),
      );
      return { sizeBytes: head.ContentLength ?? 0 };
    } catch (error) {
      if ((error as Error)?.name === S3_NOT_FOUND_ERROR) return null;
      throw error;
    }
  }

  async downloadToFile(key: string, destinationPath: string): Promise<void> {
    const object = await this.client.send(
      new GetObjectCommand({ Bucket: this.bucket, Key: key }),
    );
    if (!(object.Body instanceof Readable)) {
      throw new Error(`S3 object ${key} has no readable body`);
    }
    await pipeline(object.Body, createWriteStream(destinationPath));
  }

  async delete(key: string): Promise<void> {
    await this.client.send(
      new DeleteObjectCommand({ Bucket: this.bucket, Key: key }),
    );
  }
}
