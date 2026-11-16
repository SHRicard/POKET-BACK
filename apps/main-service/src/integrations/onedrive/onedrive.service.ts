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
import { copyFor, type RecordingExportContent } from '../export-content';
import { ExportContentService } from '../export-content.service';
import {
  describe,
  FolderExportService,
  type DriveItem,
  type ProviderTokens,
} from '../folder-export/folder-export.service';
import { TokenVault } from '../token-vault.service';
import {
  buildAuthorizeUrl,
  emailFromIdToken,
  exchangeCode,
  getItem,
  getOrCreateRootFolder,
  grantsFilesAccess,
  MicrosoftApiError,
  refreshAccessToken,
  renameItem,
  replaceDocumentContent,
  safeFileName,
  uploadNewDocument,
  type GraphItem,
  type MicrosoftCredentials,
} from './microsoft-api';
import { buildWordDocument } from './word-document';

const HTTP_UNAUTHORIZED = 401;
const HTTP_NOT_FOUND = 404;
const WORD_EXTENSION = '.docx';

const ENV = {
  clientId: 'MICROSOFT_CLIENT_ID',
  clientSecret: 'MICROSOFT_CLIENT_SECRET',
  redirectUri: 'ONEDRIVE_REDIRECT_URI',
} as const;

const toItem = (item: GraphItem): DriveItem => ({
  id: item.id,
  title: item.name,
  url: item.webUrl ?? null,
});

const fileNameFor = (content: RecordingExportContent) =>
  `${safeFileName(content.title, copyFor(content.language).recorded)}${WORD_EXTENSION}`;

/**
 * OneDrive export (personal Microsoft accounts and Microsoft 365 work / school
 * accounts): an app registration in Microsoft Entra, scope `Files.ReadWrite`;
 * each recording is a Word document in the "useTeam Pocket" folder.
 */
@Injectable()
export class OneDriveService extends FolderExportService {
  protected readonly provider = 'onedrive' as const;
  protected readonly displayName = 'OneDrive';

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
      OneDriveService.name,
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
    if (!grantsFilesAccess(token.scope)) return null;
    return {
      accessToken: token.access_token,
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

  /**
   * Microsoft has no endpoint to revoke one app's delegated token: removing
   * the stored tokens ends the access; the user can also remove the app at
   * account.microsoft.com / myapps.microsoft.com.
   */
  protected revoke(): Promise<void> {
    return Promise.resolve();
  }

  protected async findItem(
    accessToken: string,
    id: string,
  ): Promise<DriveItem | null> {
    try {
      const item = await getItem(accessToken, id);
      return item.deleted ? null : toItem(item);
    } catch (error) {
      if (error instanceof MicrosoftApiError && error.status === HTTP_NOT_FOUND)
        return null;
      throw error;
    }
  }

  protected async createFolder(
    accessToken: string,
    name: string,
  ): Promise<DriveItem> {
    return toItem(await getOrCreateRootFolder(accessToken, name));
  }

  protected async createDocument(
    accessToken: string,
    folderId: string,
    content: RecordingExportContent,
  ): Promise<DriveItem> {
    const data = await buildWordDocument(content);
    return toItem(
      await uploadNewDocument(accessToken, {
        folderId,
        fileName: fileNameFor(content),
        data,
      }),
    );
  }

  protected async replaceDocument(
    accessToken: string,
    id: string,
    content: RecordingExportContent,
  ): Promise<DriveItem> {
    const data = await buildWordDocument(content);
    const item = await replaceDocumentContent(accessToken, { id, data });
    const fileName = fileNameFor(content);
    if (item.name === fileName) return toItem(item);
    // The recording was renamed: follow it (keeps the old name if the new one is taken).
    const renamed = await renameItem(accessToken, id, fileName).catch(
      (error: unknown) => {
        this.logger.warn(`Document not renamed: ${describe(error)}`);
        return item;
      },
    );
    return toItem(renamed);
  }

  protected isUnauthorized(error: unknown): boolean {
    return (
      error instanceof MicrosoftApiError && error.status === HTTP_UNAUTHORIZED
    );
  }

  protected isProviderError(error: unknown): error is Error {
    return error instanceof MicrosoftApiError;
  }

  private credentials(): MicrosoftCredentials | null {
    const clientId = this.config.get<string>(ENV.clientId);
    const clientSecret = this.config.get<string>(ENV.clientSecret);
    const redirectUri = this.config.get<string>(ENV.redirectUri);
    if (!clientId || !clientSecret || !redirectUri) return null;
    return { clientId, clientSecret, redirectUri };
  }

  private requireCredentials(): MicrosoftCredentials {
    const credentials = this.credentials();
    if (!credentials) throw new Error('OneDrive is not configured');
    return credentials;
  }
}
