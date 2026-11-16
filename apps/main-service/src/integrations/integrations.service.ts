import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { randomBytes } from 'crypto';
import { Model } from 'mongoose';
import {
  IntegrationAuthState,
  IntegrationConnection,
  IntegrationConnectionDocument,
  RecordingExport,
} from '../../../repositories/voice/schemas/integration.schema';
import { Recording } from '../../../repositories/voice/schemas/recording.schema';
import { badRequest, conflict, notFound } from '../common/errors/api-errors';
import { RecordingAccessService } from '../recordings/recording-access.service';
import type { CallbackResult } from './callback-page';
import type { RecordingExportContent } from './export-content';
import { ExportContentService } from './export-content.service';
import {
  buildRecordingDocument,
  inBatches,
  type NotionBlock,
} from './notion-blocks';
import {
  buildAuthorizeUrl,
  exchangeCode,
  NotionApiError,
  notionRequest,
  pageIcon,
  pageTitle,
  refreshToken,
  revokeToken,
  type NotionCredentials,
  type NotionList,
  type NotionPage,
} from './notion-api';
import { TokenVault } from './token-vault.service';

const PROVIDER = 'notion' as const;
const AUTH_STATE_TTL_MS = 10 * 60 * 1000;
const STATE_BYTES = 24;
const PAGE_SEARCH_LIMIT = 50;
const ERROR_MESSAGE_MAX = 300;
const HTTP_UNAUTHORIZED = 401;
const HTTP_NOT_FOUND = 404;

const ENV = {
  clientId: 'NOTION_CLIENT_ID',
  clientSecret: 'NOTION_CLIENT_SECRET',
  redirectUri: 'NOTION_REDIRECT_URI',
} as const;

export interface NotionOverview {
  available: boolean;
  connection: {
    workspace_name: string | null;
    workspace_icon: string | null;
    target: { id: string; title: string } | null;
    auto_export: boolean;
    last_export_at: Date | null;
    last_error: string | null;
  } | null;
}

export interface NotionPageOption {
  id: string;
  title: string;
  icon: string | null;
}

/**
 * Notion export: OAuth connection per user, the page recordings go under, and
 * writing each processed recording as a Notion page (automatically after its
 * summary, or on demand).
 */
@Injectable()
export class IntegrationsService {
  private readonly logger = new Logger(IntegrationsService.name);
  constructor(
    @InjectModel(IntegrationConnection.name)
    private readonly connections: Model<IntegrationConnection>,
    @InjectModel(IntegrationAuthState.name)
    private readonly authStates: Model<IntegrationAuthState>,
    @InjectModel(RecordingExport.name)
    private readonly exports: Model<RecordingExport>,
    @InjectModel(Recording.name) private readonly recordings: Model<Recording>,
    private readonly access: RecordingAccessService,
    private readonly content: ExportContentService,
    private readonly vault: TokenVault,
    private readonly config: ConfigService,
  ) {}

  // ---------- connection ----------

  async overview(userId: string): Promise<NotionOverview> {
    const connection = await this.findConnection(userId);
    return {
      available: this.credentials() !== null,
      connection: connection
        ? {
            workspace_name: connection.workspace_name,
            workspace_icon: connection.workspace_icon,
            target: connection.target_id
              ? {
                  id: connection.target_id,
                  title: connection.target_title ?? '',
                }
              : null,
            auto_export: connection.auto_export,
            last_export_at: connection.last_export_at,
            last_error: connection.last_error,
          }
        : null,
    };
  }

  /** The Notion page to open in the browser; its `state` remembers the user. */
  async startConnection(userId: string): Promise<string> {
    const credentials = this.requireCredentials();
    const state = randomBytes(STATE_BYTES).toString('base64url');
    await this.authStates.create({
      state,
      user_id: userId,
      provider: PROVIDER,
      expires_at: new Date(Date.now() + AUTH_STATE_TTL_MS),
    });
    return buildAuthorizeUrl(credentials, state);
  }

  /** Notion's redirect back: exchanges the code and stores the connection. */
  async completeConnection(params: {
    state?: string;
    code?: string;
    error?: string;
  }): Promise<CallbackResult> {
    if (!params.state) return 'expired';
    const pending = await this.authStates
      .findOneAndDelete({ state: params.state, provider: PROVIDER })
      .exec();
    if (!pending || pending.expires_at.getTime() < Date.now()) return 'expired';
    if (params.error || !params.code) return 'denied';

    const credentials = this.credentials();
    if (!credentials) return 'failed';
    try {
      const token = await exchangeCode(credentials, params.code);
      await this.connections.updateOne(
        { user_id: pending.user_id, provider: PROVIDER },
        {
          $set: {
            access_token_enc: this.seal(token.access_token),
            refresh_token_enc: token.refresh_token
              ? this.seal(token.refresh_token)
              : null,
            workspace_id: token.workspace_id,
            workspace_name: token.workspace_name,
            workspace_icon: token.workspace_icon,
            last_error: null,
          },
          $setOnInsert: {
            target_id: null,
            target_title: null,
            auto_export: true,
            last_export_at: null,
          },
        },
        { upsert: true },
      );
      return 'connected';
    } catch (error) {
      this.logger.error(`Notion connection failed: ${describe(error)}`);
      return 'failed';
    }
  }

  async disconnect(userId: string): Promise<void> {
    const connection = await this.findConnection(userId, true);
    if (!connection) return;
    const credentials = this.credentials();
    if (credentials) {
      // Best effort: the connection is removed here even if Notion is unreachable.
      await revokeToken(
        credentials,
        this.open(connection.access_token_enc),
      ).catch((error: unknown) =>
        this.logger.warn(`Notion revoke failed: ${describe(error)}`),
      );
    }
    await this.connections.deleteOne({ _id: connection._id }).exec();
    await this.exports
      .deleteMany({ user_id: userId, provider: PROVIDER })
      .exec();
  }

  /** Pages the user shared with the connection, to pick where recordings go. */
  async searchPages(
    userId: string,
    query?: string,
  ): Promise<NotionPageOption[]> {
    const connection = await this.requireConnection(userId);
    const result = await this.call(connection, (token) =>
      notionRequest<NotionList<NotionPage>>(token, 'POST', '/search', {
        query: query?.trim() || undefined,
        filter: { property: 'object', value: 'page' },
        sort: { direction: 'descending', timestamp: 'last_edited_time' },
        page_size: PAGE_SEARCH_LIMIT,
      }),
    );
    return result.results
      .filter((page) => page.object === 'page' && !page.in_trash)
      .map((page) => ({
        id: page.id,
        title: pageTitle(page),
        icon: pageIcon(page),
      }));
  }

  async update(
    userId: string,
    changes: { target_id?: string; auto_export?: boolean },
  ): Promise<NotionOverview> {
    const connection = await this.requireConnection(userId);
    if (changes.target_id !== undefined) {
      const page = await this.call(connection, (token) =>
        notionRequest<NotionPage>(
          token,
          'GET',
          `/pages/${encodeURIComponent(changes.target_id!)}`,
        ),
      ).catch((error: unknown) => {
        if (
          error instanceof NotionApiError &&
          error.status === HTTP_NOT_FOUND
        ) {
          throw badRequest(
            'notion_page_not_shared',
            'The page is not shared with useTeam Pocket',
          );
        }
        throw error;
      });
      connection.target_id = page.id;
      connection.target_title = pageTitle(page);
    }
    if (changes.auto_export !== undefined)
      connection.auto_export = changes.auto_export;
    await connection.save();
    return this.overview(userId);
  }

  // ---------- export ----------

  /** Called by the pipeline once a summary is ready. Never throws. */
  async exportAfterSummary(recordingId: string): Promise<void> {
    try {
      const recording = await this.recordings
        .findById(recordingId)
        .select('user_id')
        .exec();
      if (!recording) return;
      const connection = await this.findConnection(recording.user_id, true);
      if (!connection?.auto_export || !connection.target_id) return;
      await this.write(connection, recordingId);
    } catch (error) {
      this.logger.warn(
        `Automatic Notion export of ${recordingId} failed: ${describe(error)}`,
      );
    }
  }

  /** "Enviar a Notion" from the recording screen. */
  async exportNow(
    userId: string,
    recordingId: string,
  ): Promise<{ url: string | null }> {
    await this.access.findOwned(userId, recordingId);
    const connection = await this.requireConnection(userId);
    if (!connection.target_id) {
      throw conflict(
        'notion_target_missing',
        'Choose the Notion page recordings go under first',
      );
    }
    return this.write(connection, recordingId);
  }

  private async write(
    connection: IntegrationConnectionDocument,
    recordingId: string,
  ): Promise<{ url: string | null }> {
    try {
      const content = await this.content.load(connection.user_id, recordingId);
      const url = await this.call(connection, (token) =>
        this.writePage(token, connection, recordingId, content),
      );
      await this.connections.updateOne(
        { _id: connection._id },
        { $set: { last_export_at: new Date(), last_error: null } },
      );
      return { url };
    } catch (error) {
      await this.connections.updateOne(
        { _id: connection._id },
        { $set: { last_error: describe(error).slice(0, ERROR_MESSAGE_MAX) } },
      );
      throw error instanceof NotionApiError
        ? badRequest('notion_export_failed', error.message)
        : error;
    }
  }

  /** Creates the page (replacing the previous export of the same recording). */
  private async writePage(
    token: string,
    connection: IntegrationConnectionDocument,
    recordingId: string,
    content: RecordingExportContent,
  ): Promise<string | null> {
    const document = buildRecordingDocument(content);
    const [firstBatch = [], ...otherBatches] = inBatches(document.body);
    const page = await notionRequest<NotionPage>(token, 'POST', '/pages', {
      parent: { page_id: connection.target_id },
      icon: { type: 'emoji', emoji: '🎙️' },
      properties: {
        title: { title: [{ type: 'text', text: { content: document.title } }] },
      },
      children: firstBatch,
    });
    for (const batch of otherBatches) await this.append(token, page.id, batch);
    if (document.transcriptHeading) {
      const created = await this.append(token, page.id, [
        document.transcriptHeading,
      ]);
      const headingId = created.results[0]?.id;
      if (headingId) {
        for (const batch of inBatches(document.transcript))
          await this.append(token, headingId, batch);
      }
    }

    const previous = await this.exports
      .findOne({ recording_id: recordingId, provider: PROVIDER })
      .exec();
    if (previous && previous.external_id !== page.id) {
      await notionRequest(token, 'PATCH', `/pages/${previous.external_id}`, {
        in_trash: true,
      }).catch((error: unknown) =>
        this.logger.warn(`Old Notion page not trashed: ${describe(error)}`),
      );
    }
    await this.exports.updateOne(
      { recording_id: recordingId, provider: PROVIDER },
      {
        $set: {
          user_id: connection.user_id,
          external_id: page.id,
          url: page.url ?? null,
        },
      },
      { upsert: true },
    );
    return page.url ?? null;
  }

  private append(token: string, blockId: string, children: NotionBlock[]) {
    return notionRequest<NotionList<{ id: string }>>(
      token,
      'PATCH',
      `/blocks/${blockId}/children`,
      {
        children,
      },
    );
  }

  // ---------- tokens ----------

  /** Runs a Notion call, refreshing the access token once when it expired. */
  private async call<T>(
    connection: IntegrationConnectionDocument,
    run: (token: string) => Promise<T>,
  ): Promise<T> {
    const withSecrets = await this.connections
      .findById(connection._id)
      .select('+access_token_enc +refresh_token_enc')
      .exec();
    if (!withSecrets)
      throw notFound('integration_not_connected', 'Notion is not connected');
    try {
      return await run(this.open(withSecrets.access_token_enc));
    } catch (error) {
      const expired =
        error instanceof NotionApiError && error.status === HTTP_UNAUTHORIZED;
      const credentials = this.credentials();
      if (!expired || !withSecrets.refresh_token_enc || !credentials)
        throw error;
      const token = await refreshToken(
        credentials,
        this.open(withSecrets.refresh_token_enc),
      );
      await this.connections.updateOne(
        { _id: connection._id },
        {
          $set: {
            access_token_enc: this.seal(token.access_token),
            refresh_token_enc: token.refresh_token
              ? this.seal(token.refresh_token)
              : withSecrets.refresh_token_enc,
          },
        },
      );
      return run(token.access_token);
    }
  }

  private findConnection(userId: string, withSecrets = false) {
    const query = this.connections.findOne({
      user_id: userId,
      provider: PROVIDER,
    });
    return (withSecrets ? query.select('+access_token_enc') : query).exec();
  }

  private async requireConnection(
    userId: string,
  ): Promise<IntegrationConnectionDocument> {
    const connection = await this.findConnection(userId);
    if (!connection)
      throw notFound('integration_not_connected', 'Notion is not connected');
    return connection;
  }

  private credentials(): NotionCredentials | null {
    const clientId = this.config.get<string>(ENV.clientId);
    const clientSecret = this.config.get<string>(ENV.clientSecret);
    const redirectUri = this.config.get<string>(ENV.redirectUri);
    if (!clientId || !clientSecret || !redirectUri) return null;
    return { clientId, clientSecret, redirectUri };
  }

  private requireCredentials(): NotionCredentials {
    const credentials = this.credentials();
    if (!credentials) {
      throw conflict(
        'integration_not_configured',
        'The Notion integration is not configured on the server',
      );
    }
    return credentials;
  }

  private seal(token: string): string {
    return this.vault.seal(token);
  }

  private open(sealed: string): string {
    return this.vault.open(sealed);
  }
}

function describe(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
