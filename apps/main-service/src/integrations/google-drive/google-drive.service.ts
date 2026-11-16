import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  IntegrationAuthState,
  IntegrationConnection,
  RecordingExport,
} from '../../../../repositories/voice/schemas/integration.schema';
import { Recording } from '../../../../repositories/voice/schemas/recording.schema';
import { RecordingAccessService } from '../../recordings/recording-access.service';
import type { RecordingExportContent } from '../export-content';
import { ExportContentService } from '../export-content.service';
import {
  FolderExportService,
  type DriveItem,
  type ProviderTokens,
} from '../folder-export/folder-export.service';
import { TokenVault } from '../token-vault.service';
import { buildDriveDocument } from './drive-document';
import {
  buildAuthorizeUrl,
  createDocument,
  createFolder,
  emailFromIdToken,
  exchangeCode,
  getFile,
  GoogleApiError,
  grantsDriveAccess,
  refreshAccessToken,
  replaceDocument,
  revokeToken,
  type DriveFile,
  type GoogleCredentials,
} from './google-api';

const HTTP_UNAUTHORIZED = 401;
const HTTP_NOT_FOUND = 404;

/** The same Google Cloud web client as the login; only the redirect differs. */
const ENV = {
  clientId: 'GOOGLE_CLIENT_ID',
  clientSecret: 'GOOGLE_CLIENT_SECRET',
  redirectUri: 'GOOGLE_DRIVE_REDIRECT_URI',
} as const;

const toItem = (file: DriveFile): DriveItem => ({
  id: file.id,
  title: file.name,
  url: file.webViewLink ?? null,
});

/**
 * Google Drive export: scope `drive.file` (the app only sees the files it
 * creates); each recording is a Google Doc converted from HTML by Drive.
 */
@Injectable()
export class GoogleDriveService extends FolderExportService {
  protected readonly provider = 'google_drive' as const;
  protected readonly displayName = 'Google Drive';

  constructor(
    @InjectModel(IntegrationConnection.name)
    connections: Model<IntegrationConnection>,
    @InjectModel(IntegrationAuthState.name)
    authStates: Model<IntegrationAuthState>,
    @InjectModel(RecordingExport.name) exports: Model<RecordingExport>,
    @InjectModel(Recording.name) recordings: Model<Recording>,
    access: RecordingAccessService,
    content: ExportContentService,
    vault: TokenVault,
    private readonly config: ConfigService,
  ) {
    super(
      { connections, authStates, exports, recordings, access, content, vault },
      GoogleDriveService.name,
    );
  }

  protected isConfigured(): boolean {
    return this.credentials() !== null;
  }

  protected authorizeUrl(state: string): string {
    return buildAuthorizeUrl(this.requireCredentials(), state);
  }

  protected async exchangeCode(code: string): Promise<ProviderTokens | null> {
    const token = await exchangeCode(this.requireCredentials(), code);
    if (!grantsDriveAccess(token.scope)) {
      // The user unticked the Drive permission: nothing to export with.
      await revokeToken(token.access_token).catch(() => undefined);
      return null;
    }
    return {
      accessToken: token.access_token,
      // Google sends a refresh token only on the first consent.
      refreshToken: token.refresh_token ?? null,
      email: emailFromIdToken(token.id_token),
    };
  }

  protected async refreshTokens(refreshToken: string) {
    const token = await refreshAccessToken(
      this.requireCredentials(),
      refreshToken,
    );
    return {
      accessToken: token.access_token,
      refreshToken: token.refresh_token ?? null,
    };
  }

  /** Revoking the refresh token removes the whole grant. */
  protected revoke(token: string): Promise<void> {
    return revokeToken(token);
  }

  protected async findItem(
    accessToken: string,
    id: string,
  ): Promise<DriveItem | null> {
    try {
      const file = await getFile(accessToken, id);
      return file.trashed ? null : toItem(file);
    } catch (error) {
      if (error instanceof GoogleApiError && error.status === HTTP_NOT_FOUND)
        return null;
      throw error;
    }
  }

  protected async createFolder(
    accessToken: string,
    name: string,
  ): Promise<DriveItem> {
    return toItem(await createFolder(accessToken, name));
  }

  protected async createDocument(
    accessToken: string,
    folderId: string,
    content: RecordingExportContent,
  ): Promise<DriveItem> {
    const document = buildDriveDocument(content);
    return toItem(await createDocument(accessToken, { folderId, ...document }));
  }

  protected async replaceDocument(
    accessToken: string,
    id: string,
    content: RecordingExportContent,
  ): Promise<DriveItem> {
    const document = buildDriveDocument(content);
    return toItem(await replaceDocument(accessToken, { id, ...document }));
  }

  protected isUnauthorized(error: unknown): boolean {
    return (
      error instanceof GoogleApiError && error.status === HTTP_UNAUTHORIZED
    );
  }

  protected isProviderError(error: unknown): error is Error {
    return error instanceof GoogleApiError;
  }

  private credentials(): GoogleCredentials | null {
    const clientId = this.config.get<string>(ENV.clientId);
    const clientSecret = this.config.get<string>(ENV.clientSecret);
    const redirectUri = this.config.get<string>(ENV.redirectUri);
    if (!clientId || !clientSecret || !redirectUri) return null;
    return { clientId, clientSecret, redirectUri };
  }

  private requireCredentials(): GoogleCredentials {
    const credentials = this.credentials();
    if (!credentials) throw new Error('Google Drive is not configured');
    return credentials;
  }
}
