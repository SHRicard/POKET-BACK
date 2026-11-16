import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { voiceSchemaOptions } from '../schema-utils';

/**
 * Export integrations: the user connects an external workspace (Notion,
 * Google Drive, OneDrive) and every processed recording is written
 * there as a document.
 */

export const INTEGRATION_PROVIDERS = [
  'notion',
  'google_drive',
  'onedrive',
] as const;
export type IntegrationProvider = (typeof INTEGRATION_PROVIDERS)[number];

export type IntegrationConnectionDocument =
  HydratedDocument<IntegrationConnection>;

/** One connected workspace per user and provider. Tokens are stored encrypted. */
@Schema(
  voiceSchemaOptions('integration_connections', [
    'access_token_enc',
    'refresh_token_enc',
  ]),
)
export class IntegrationConnection {
  @Prop({ required: true, index: true })
  user_id: string;

  @Prop({ type: String, enum: INTEGRATION_PROVIDERS, required: true })
  provider: IntegrationProvider;

  @Prop({ required: true, select: false })
  access_token_enc: string;

  @Prop({ type: String, default: null, select: false })
  refresh_token_enc: string | null;

  @Prop({ type: String, default: null })
  workspace_id: string | null;

  /** Notion: workspace name. Google Drive / OneDrive: e-mail of the account. */
  @Prop({ type: String, default: null })
  workspace_name: string | null;

  /** Emoji or image URL of the workspace. */
  @Prop({ type: String, default: null })
  workspace_icon: string | null;

  /** Notion: page chosen by the user. Google Drive / OneDrive: the app's folder. */
  @Prop({ type: String, default: null })
  target_id: string | null;

  @Prop({ type: String, default: null })
  target_title: string | null;

  /** Link to open the destination (Google Drive / OneDrive folder). */
  @Prop({ type: String, default: null })
  target_url: string | null;

  /** Send every recording automatically once its summary is ready. */
  @Prop({ default: true })
  auto_export: boolean;

  @Prop({ type: Date, default: null })
  last_export_at: Date | null;

  /** Last export problem shown in the app (cleared by the next success). */
  @Prop({ type: String, default: null })
  last_error: string | null;

  created_at: Date;
  updated_at: Date;
}

export const IntegrationConnectionSchema = SchemaFactory.createForClass(
  IntegrationConnection,
);
IntegrationConnectionSchema.index(
  { user_id: 1, provider: 1 },
  { unique: true },
);

export type IntegrationAuthStateDocument =
  HydratedDocument<IntegrationAuthState>;

/** The `state` of an OAuth redirect: ties the provider's answer to the user who started it. */
@Schema(voiceSchemaOptions('integration_auth_states'))
export class IntegrationAuthState {
  @Prop({ required: true, unique: true })
  state: string;

  @Prop({ required: true })
  user_id: string;

  @Prop({ type: String, enum: INTEGRATION_PROVIDERS, required: true })
  provider: IntegrationProvider;

  /** MongoDB removes the state once it expires (TTL index). */
  @Prop({ type: Date, required: true, expires: 0 })
  expires_at: Date;
}

export const IntegrationAuthStateSchema =
  SchemaFactory.createForClass(IntegrationAuthState);

export type RecordingExportDocument = HydratedDocument<RecordingExport>;

/** Where a recording was written, so a new summary replaces the old document. */
@Schema(voiceSchemaOptions('recording_exports'))
export class RecordingExport {
  @Prop({ required: true, index: true })
  user_id: string;

  @Prop({ required: true })
  recording_id: string;

  @Prop({ type: String, enum: INTEGRATION_PROVIDERS, required: true })
  provider: IntegrationProvider;

  @Prop({ required: true })
  external_id: string;

  @Prop({ type: String, default: null })
  url: string | null;

  created_at: Date;
  updated_at: Date;
}

export const RecordingExportSchema =
  SchemaFactory.createForClass(RecordingExport);
RecordingExportSchema.index({ recording_id: 1, provider: 1 }, { unique: true });
