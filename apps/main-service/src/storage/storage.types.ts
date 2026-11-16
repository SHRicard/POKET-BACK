export const STORAGE_PROVIDER = Symbol('STORAGE_PROVIDER');

export const STORAGE_ENV = {
  DRIVER: 'STORAGE_DRIVER',
  LOCAL_DIR: 'STORAGE_LOCAL_DIR',
  SIGNING_SECRET: 'STORAGE_SIGNING_SECRET',
  MAX_UPLOAD_MB: 'MAX_UPLOAD_MB',
} as const;

export const STORAGE_DRIVERS = { LOCAL: 'local', S3: 's3' } as const;

export const DEFAULT_MAX_UPLOAD_MB = 500;
export const BYTES_PER_MB = 1024 * 1024;
/** Validity of signed upload/download URLs. */
export const SIGNED_URL_TTL_SECONDS = 15 * 60;

export interface UploadTarget {
  url: string;
  method: 'PUT';
  headers: Record<string, string>;
}

export interface UrlContext {
  /** Absolute API base URL (with global prefix) reachable by the client. */
  apiBaseUrl: string;
}

export interface StoredObjectInfo {
  sizeBytes: number;
}

/** Private object storage for audio files; clients only get signed URLs. */
export interface StorageProvider {
  createUploadTarget(
    key: string,
    mime: string,
    context: UrlContext,
  ): Promise<UploadTarget>;
  createDownloadUrl(key: string, context: UrlContext): Promise<string>;
  /** `null` when the object does not exist. */
  stat(key: string): Promise<StoredObjectInfo | null>;
  downloadToFile(key: string, destinationPath: string): Promise<void>;
  delete(key: string): Promise<void>;
}
