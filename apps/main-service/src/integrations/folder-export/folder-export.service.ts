import { Logger } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { Model } from 'mongoose';
import {
  IntegrationAuthState,
  IntegrationConnection,
  IntegrationConnectionDocument,
  RecordingExport,
} from '../../../../repositories/voice/schemas/integration.schema';
import { Recording } from '../../../../repositories/voice/schemas/recording.schema';
import { badRequest, conflict, notFound } from '../../common/errors/api-errors';
import { RecordingAccessService } from '../../recordings/recording-access.service';
import type { CallbackProvider, CallbackResult } from '../callback-page';
import type { RecordingExportContent } from '../export-content';
import { ExportContentService } from '../export-content.service';
import { TokenVault } from '../token-vault.service';

/** Folder the app creates in the user's cloud drive (it can be renamed or moved there). */
export const EXPORT_FOLDER_NAME = 'useTeam Pocket';

const AUTH_STATE_TTL_MS = 10 * 60 * 1000;
const STATE_BYTES = 24;
const ERROR_MESSAGE_MAX = 300;

export type FolderProvider = Extract<
  CallbackProvider,
  'google_drive' | 'onedrive'
>;

export interface ProviderTokens {
  accessToken: string;
  /** Some providers only send it on the first consent (the old one is kept). */
  refreshToken: string | null;
  email: string | null;
}

export interface DriveItem {
  id: string;
  title: string;
  url: string | null;
}

export interface FolderExportOverview {
  /** `false` when the server has no credentials for the provider. */
  available: boolean;
  connection: {
    account_email: string | null;
    folder: DriveItem | null;
    auto_export: boolean;
    last_export_at: Date | null;
    last_error: string | null;
  } | null;
}

export interface FolderExportDeps {
  connections: Model<IntegrationConnection>;
  authStates: Model<IntegrationAuthState>;
  exports: Model<RecordingExport>;
  recordings: Model<Recording>;
  access: RecordingAccessService;
  content: ExportContentService;
  vault: TokenVault;
}

/**
 * Export to a cloud drive (Google Drive, OneDrive): OAuth connection per user,
 * a "useTeam Pocket" folder created by the app, and one document per processed
 * recording (automatically after its summary, or on demand). A new summary
 * rewrites the same document, so shared links keep working; a deleted folder
 * or document is created again.
 *
 * Each provider implements the OAuth and file calls; this class owns the
 * connection, the tokens (encrypted, refreshed when they expire) and the flow.
 */
export abstract class FolderExportService {
  protected abstract readonly provider: FolderProvider;
  protected abstract readonly displayName: string;
  protected readonly logger: Logger;

  protected constructor(
    private readonly deps: FolderExportDeps,
    loggerName: string,
  ) {
    this.logger = new Logger(loggerName);
  }

  // ---------- provider ----------

  /** Whether the server has the provider's credentials. */
  protected abstract isConfigured(): boolean;
  protected abstract authorizeUrl(state: string): string;
  /** `null` when the user did not grant the permission the export needs. */
  protected abstract exchangeCode(code: string): Promise<ProviderTokens | null>;
  protected abstract refreshTokens(
    refreshToken: string,
  ): Promise<{ accessToken: string; refreshToken: string | null }>;
  /** Best effort; providers without a revoke endpoint do nothing. */
  protected abstract revoke(token: string): Promise<void>;
  /** The item, or null when it was deleted or is in the trash. */
  protected abstract findItem(
    accessToken: string,
    id: string,
  ): Promise<DriveItem | null>;
  protected abstract createFolder(
    accessToken: string,
    name: string,
  ): Promise<DriveItem>;
  protected abstract createDocument(
    accessToken: string,
    folderId: string,
    content: RecordingExportContent,
  ): Promise<DriveItem>;
  protected abstract replaceDocument(
    accessToken: string,
    id: string,
    content: RecordingExportContent,
  ): Promise<DriveItem>;
  protected abstract isUnauthorized(error: unknown): boolean;
  /** Errors of the provider's API, shown to the user as a 400. */
  protected abstract isProviderError(error: unknown): error is Error;

  // ---------- connection ----------

  async overview(userId: string): Promise<FolderExportOverview> {
    const connection = await this.findConnection(userId);
    return {
      available: this.isConfigured(),
      connection: connection
        ? {
            account_email: connection.workspace_name,
            folder: connection.target_id
              ? {
                  id: connection.target_id,
                  title: connection.target_title ?? EXPORT_FOLDER_NAME,
                  url: connection.target_url,
                }
              : null,
            auto_export: connection.auto_export,
            last_export_at: connection.last_export_at,
            last_error: connection.last_error,
          }
        : null,
    };
  }

  /** The consent page to open in the browser; its `state` remembers the user. */
  async startConnection(userId: string): Promise<string> {
    if (!this.isConfigured()) {
      throw conflict(
        'integration_not_configured',
        `The ${this.displayName} integration is not configured on the server`,
      );
    }
    const state = randomBytes(STATE_BYTES).toString('base64url');
    await this.deps.authStates.create({
      state,
      user_id: userId,
      provider: this.provider,
      expires_at: new Date(Date.now() + AUTH_STATE_TTL_MS),
    });
    return this.authorizeUrl(state);
  }

  /** The provider's redirect back: exchanges the code, stores the connection, creates the folder. */
  async completeConnection(params: {
    state?: string;
    code?: string;
    error?: string;
  }): Promise<CallbackResult> {
    if (!params.state) return 'expired';
    const pending = await this.deps.authStates
      .findOneAndDelete({ state: params.state, provider: this.provider })
      .exec();
    if (!pending || pending.expires_at.getTime() < Date.now()) return 'expired';
    if (params.error || !params.code) return 'denied';
    if (!this.isConfigured()) return 'failed';

    try {
      const tokens = await this.exchangeCode(params.code);
      if (!tokens) return 'denied';
      const previous = await this.findConnection(pending.user_id, true);
      const refreshSealed = tokens.refreshToken
        ? this.deps.vault.seal(tokens.refreshToken)
        : (previous?.refresh_token_enc ?? null);
      await this.deps.connections.updateOne(
        { user_id: pending.user_id, provider: this.provider },
        {
          $set: {
            access_token_enc: this.deps.vault.seal(tokens.accessToken),
            refresh_token_enc: refreshSealed,
            workspace_name: tokens.email,
            last_error: null,
          },
          $setOnInsert: {
            workspace_id: null,
            workspace_icon: null,
            target_id: null,
            target_title: null,
            target_url: null,
            auto_export: true,
            last_export_at: null,
          },
        },
        { upsert: true },
      );
      const connection = await this.findConnection(pending.user_id);
      if (connection) {
        // Best effort: the folder is created again on the first export if this fails.
        await this.call(connection, (accessToken) =>
          this.ensureFolder(accessToken, connection),
        ).catch((error: unknown) =>
          this.logger.warn(`Folder not created: ${describe(error)}`),
        );
      }
      return 'connected';
    } catch (error) {
      this.logger.error(
        `${this.displayName} connection failed: ${describe(error)}`,
      );
      return 'failed';
    }
  }

  async disconnect(userId: string): Promise<void> {
    const connection = await this.deps.connections
      .findOne({ user_id: userId, provider: this.provider })
      .select('+access_token_enc +refresh_token_enc')
      .exec();
    if (!connection) return;
    // Best effort: the connection is removed here even if the provider is unreachable.
    const token = connection.refresh_token_enc ?? connection.access_token_enc;
    await this.revoke(this.deps.vault.open(token)).catch((error: unknown) =>
      this.logger.warn(`Revoke failed: ${describe(error)}`),
    );
    await this.deps.connections.deleteOne({ _id: connection._id }).exec();
    await this.deps.exports
      .deleteMany({ user_id: userId, provider: this.provider })
      .exec();
  }

  async update(
    userId: string,
    changes: { auto_export?: boolean },
  ): Promise<FolderExportOverview> {
    const connection = await this.requireConnection(userId);
    if (changes.auto_export !== undefined)
      connection.auto_export = changes.auto_export;
    await connection.save();
    return this.overview(userId);
  }

  // ---------- export ----------

  /** Called by the pipeline once a summary is ready. Never throws. */
  async exportAfterSummary(recordingId: string): Promise<void> {
    try {
      const recording = await this.deps.recordings
        .findById(recordingId)
        .select('user_id')
        .exec();
      if (!recording) return;
      const connection = await this.findConnection(recording.user_id);
      if (!connection?.auto_export) return;
      await this.write(connection, recordingId);
    } catch (error) {
      this.logger.warn(
        `Automatic export of ${recordingId} failed: ${describe(error)}`,
      );
    }
  }

  /** "Enviar a …" from the recording screen. */
  async exportNow(
    userId: string,
    recordingId: string,
  ): Promise<{ url: string | null }> {
    await this.deps.access.findOwned(userId, recordingId);
    const connection = await this.requireConnection(userId);
    return this.write(connection, recordingId);
  }

  private async write(
    connection: IntegrationConnectionDocument,
    recordingId: string,
  ): Promise<{ url: string | null }> {
    try {
      const content = await this.deps.content.load(
        connection.user_id,
        recordingId,
      );
      const document = await this.call(connection, async (accessToken) => {
        const folderId = await this.ensureFolder(accessToken, connection);
        return this.writeDocument(accessToken, {
          recordingId,
          userId: connection.user_id,
          folderId,
          content,
        });
      });
      await this.deps.connections.updateOne(
        { _id: connection._id },
        { $set: { last_export_at: new Date(), last_error: null } },
      );
      return { url: document.url };
    } catch (error) {
      await this.deps.connections.updateOne(
        { _id: connection._id },
        { $set: { last_error: describe(error).slice(0, ERROR_MESSAGE_MAX) } },
      );
      throw this.isProviderError(error)
        ? badRequest(`${this.provider}_export_failed`, error.message)
        : error;
    }
  }

  /** Rewrites the recording's document when it still exists, otherwise creates a new one. */
  private async writeDocument(
    accessToken: string,
    input: {
      recordingId: string;
      userId: string;
      folderId: string;
      content: RecordingExportContent;
    },
  ): Promise<DriveItem> {
    const previous = await this.deps.exports
      .findOne({ recording_id: input.recordingId, provider: this.provider })
      .exec();
    const existing = previous
      ? await this.findItem(accessToken, previous.external_id)
      : null;
    const document = existing
      ? await this.replaceDocument(accessToken, existing.id, input.content)
      : await this.createDocument(accessToken, input.folderId, input.content);
    await this.deps.exports.updateOne(
      { recording_id: input.recordingId, provider: this.provider },
      {
        $set: {
          user_id: input.userId,
          external_id: document.id,
          url: document.url,
        },
      },
      { upsert: true },
    );
    return document;
  }

  /** The app's folder, created again when the user deleted it. */
  private async ensureFolder(
    accessToken: string,
    connection: IntegrationConnectionDocument,
  ): Promise<string> {
    if (connection.target_id) {
      const folder = await this.findItem(accessToken, connection.target_id);
      if (folder) {
        if (folder.title !== connection.target_title) {
          await this.deps.connections.updateOne(
            { _id: connection._id },
            { $set: { target_title: folder.title, target_url: folder.url } },
          );
        }
        return folder.id;
      }
    }
    const folder = await this.createFolder(accessToken, EXPORT_FOLDER_NAME);
    await this.deps.connections.updateOne(
      { _id: connection._id },
      {
        $set: {
          target_id: folder.id,
          target_title: folder.title,
          target_url: folder.url,
        },
      },
    );
    connection.target_id = folder.id;
    return folder.id;
  }

  // ---------- tokens ----------

  /** Runs a provider call, refreshing the access token (short-lived) when it expired. */
  private async call<T>(
    connection: IntegrationConnectionDocument,
    run: (accessToken: string) => Promise<T>,
  ): Promise<T> {
    const withSecrets = await this.deps.connections
      .findById(connection._id)
      .select('+access_token_enc +refresh_token_enc')
      .exec();
    if (!withSecrets) throw this.notConnected();
    try {
      return await run(this.deps.vault.open(withSecrets.access_token_enc));
    } catch (error) {
      if (!this.isUnauthorized(error) || !withSecrets.refresh_token_enc)
        throw error;
      const tokens = await this.refreshTokens(
        this.deps.vault.open(withSecrets.refresh_token_enc),
      );
      await this.deps.connections.updateOne(
        { _id: connection._id },
        {
          $set: {
            access_token_enc: this.deps.vault.seal(tokens.accessToken),
            // Providers that rotate the refresh token send a new one each time.
            refresh_token_enc: tokens.refreshToken
              ? this.deps.vault.seal(tokens.refreshToken)
              : withSecrets.refresh_token_enc,
          },
        },
      );
      return run(tokens.accessToken);
    }
  }

  private findConnection(userId: string, withSecrets = false) {
    const query = this.deps.connections.findOne({
      user_id: userId,
      provider: this.provider,
    });
    return (withSecrets ? query.select('+refresh_token_enc') : query).exec();
  }

  private async requireConnection(
    userId: string,
  ): Promise<IntegrationConnectionDocument> {
    const connection = await this.findConnection(userId);
    if (!connection) throw this.notConnected();
    return connection;
  }

  private notConnected() {
    return notFound(
      'integration_not_connected',
      `${this.displayName} is not connected`,
    );
  }
}

export function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
