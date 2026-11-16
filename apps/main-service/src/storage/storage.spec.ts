import { ConfigService } from '@nestjs/config';
import { mkdtemp, readFile, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { Readable } from 'stream';
import {
  LocalStorageProvider,
  UploadTooLargeError,
} from './local-storage.provider';
import { StorageTokenService } from './storage-token.service';
import { SIGNED_URL_TTL_SECONDS, STORAGE_ENV } from './storage.types';

const configWith = (values: Record<string, string>) =>
  ({ get: (key: string) => values[key] }) as unknown as ConfigService;

describe('StorageTokenService', () => {
  const tokens = new StorageTokenService(
    configWith({ [STORAGE_ENV.SIGNING_SECRET]: 'test-signing-secret' }),
  );

  it('round-trips the key for the signed operation', () => {
    const token = tokens.sign('recordings/u1/a.mp3', 'put');

    expect(tokens.verify(token, 'put')).toBe('recordings/u1/a.mp3');
  });

  it('rejects a token used for another operation', () => {
    expect(tokens.verify(tokens.sign('k', 'put'), 'get')).toBeNull();
  });

  it('rejects tampered or malformed tokens', () => {
    const [body, signature] = tokens.sign('k', 'get').split('.');
    const forgedBody = Buffer.from(
      JSON.stringify({ k: 'other', o: 'get', e: 9999999999 }),
    ).toString('base64url');

    expect(tokens.verify(`${forgedBody}.${signature}`, 'get')).toBeNull();
    expect(tokens.verify(`${body}.AAAA`, 'get')).toBeNull();
    expect(tokens.verify('garbage', 'get')).toBeNull();
  });

  it('rejects expired tokens', () => {
    vi.useFakeTimers();
    try {
      const token = tokens.sign('k', 'get');
      vi.advanceTimersByTime((SIGNED_URL_TTL_SECONDS + 5) * 1000);

      expect(tokens.verify(token, 'get')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('LocalStorageProvider', () => {
  let rootDir: string;
  let storage: LocalStorageProvider;

  beforeEach(async () => {
    rootDir = await mkdtemp(join(tmpdir(), 'voice-storage-test-'));
    const config = configWith({
      [STORAGE_ENV.LOCAL_DIR]: rootDir,
      [STORAGE_ENV.SIGNING_SECRET]: 'test-signing-secret',
    });
    storage = new LocalStorageProvider(config, new StorageTokenService(config));
  });

  afterEach(async () => {
    await rm(rootDir, { recursive: true, force: true });
  });

  it('stores, stats, copies and deletes an object', async () => {
    const key = 'recordings/u1/a.mp3';
    const written = await storage.writeFromStream(
      key,
      Readable.from([Buffer.from('audio-bytes')]),
      1024,
    );
    expect(written).toBe(11);
    expect(await storage.stat(key)).toEqual({ sizeBytes: 11 });

    const copyPath = join(rootDir, 'copy.mp3');
    await storage.downloadToFile(key, copyPath);
    expect(await readFile(copyPath, 'utf8')).toBe('audio-bytes');

    await storage.delete(key);
    expect(await storage.stat(key)).toBeNull();
  });

  it('rejects uploads over the size limit and leaves nothing behind', async () => {
    const key = 'recordings/u1/big.mp3';

    await expect(
      storage.writeFromStream(key, Readable.from([Buffer.alloc(64)]), 16),
    ).rejects.toBeInstanceOf(UploadTooLargeError);
    expect(await storage.stat(key)).toBeNull();
  });

  it('refuses keys that escape the storage root', () => {
    expect(() => storage.resolvePath('../outside.mp3')).toThrow();
  });

  it('builds signed URLs under the API base URL', async () => {
    const target = await storage.createUploadTarget('k.mp3', 'audio/mpeg', {
      apiBaseUrl: 'http://localhost:3000/api/v1',
    });

    expect(target.method).toBe('PUT');
    expect(target.headers).toEqual({ 'Content-Type': 'audio/mpeg' });
    expect(
      target.url.startsWith('http://localhost:3000/api/v1/storage/local/'),
    ).toBe(true);
  });
});
