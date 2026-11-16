import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { voiceSchemaOptions } from '../schema-utils';

/**
 * OAuth 2.1 data behind the MCP server: external AI assistants (Claude,
 * ChatGPT...) register as clients, the user approves each connection from the
 * mobile app, and the assistant then reads the user's library with a token.
 */

export type OAuthClientDocument = HydratedDocument<OAuthClient>;

/** An assistant registered through dynamic client registration (RFC 7591). */
@Schema(voiceSchemaOptions('oauth_clients'))
export class OAuthClient {
  @Prop({ required: true, unique: true })
  client_id: string;

  @Prop({ required: true })
  client_name: string;

  @Prop({ type: [String], required: true })
  redirect_uris: string[];

  created_at: Date;
  updated_at: Date;
}

export const OAuthClientSchema = SchemaFactory.createForClass(OAuthClient);

export const OAUTH_REQUEST_STATUSES = [
  'pending',
  'approved',
  'denied',
  'code_issued',
] as const;
export type OAuthRequestStatus = (typeof OAUTH_REQUEST_STATUSES)[number];

export type OAuthRequestDocument = HydratedDocument<OAuthRequest>;

/**
 * An authorization request waiting for the user: the browser shows
 * `user_code`, the user types it in the app and approves or denies.
 */
@Schema(voiceSchemaOptions('oauth_requests'))
export class OAuthRequest {
  /** Secret id the authorization page polls with (never shown to the user). */
  @Prop({ required: true, unique: true })
  request_id: string;

  /** Short code the user types in the app (e.g. `KQ7M-2XPD`). */
  @Prop({ required: true, unique: true })
  user_code: string;

  @Prop({ required: true })
  client_id: string;

  @Prop({ required: true })
  redirect_uri: string;

  @Prop({ required: true })
  code_challenge: string;

  @Prop()
  state?: string;

  @Prop({ required: true })
  scope: string;

  @Prop()
  resource?: string;

  @Prop({ type: String, enum: OAUTH_REQUEST_STATUSES, default: 'pending' })
  status: OAuthRequestStatus;

  /** Set when the user approves it from the app. */
  @Prop()
  user_id?: string;

  /** SHA-256 of the authorization code, once issued. */
  @Prop({ index: true, sparse: true })
  code_hash?: string;

  @Prop({ type: Date })
  code_expires_at?: Date;

  /** MongoDB removes the request once it expires (TTL index). */
  @Prop({ type: Date, required: true, expires: 0 })
  expires_at: Date;

  created_at: Date;
  updated_at: Date;
}

export const OAuthRequestSchema = SchemaFactory.createForClass(OAuthRequest);

export type OAuthConnectionDocument = HydratedDocument<OAuthConnection>;

/** A granted, revocable connection between an assistant and a user. */
@Schema(
  voiceSchemaOptions('oauth_connections', [
    'access_token_hash',
    'refresh_token_hash',
  ]),
)
export class OAuthConnection {
  @Prop({ required: true, index: true })
  user_id: string;

  @Prop({ required: true })
  client_id: string;

  @Prop({ required: true })
  client_name: string;

  @Prop({ required: true })
  scope: string;

  @Prop({ required: true, unique: true })
  access_token_hash: string;

  @Prop({ type: Date, required: true })
  access_expires_at: Date;

  @Prop({ required: true, unique: true })
  refresh_token_hash: string;

  @Prop({ type: Date, required: true })
  refresh_expires_at: Date;

  @Prop({ type: Date })
  last_used_at?: Date;

  @Prop({ type: Date, default: null })
  revoked_at: Date | null;

  created_at: Date;
  updated_at: Date;
}

export const OAuthConnectionSchema =
  SchemaFactory.createForClass(OAuthConnection);
