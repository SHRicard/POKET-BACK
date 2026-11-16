import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { randomUUID } from 'crypto';
import { Model } from 'mongoose';
import {
  OAuthClient,
  OAuthConnection,
  OAuthConnectionDocument,
  OAuthRequest,
  OAuthRequestDocument,
} from '../../../repositories/voice/schemas/oauth.schema';
import { notFound } from '../common/errors/api-errors';
import {
  ACCESS_TOKEN_TTL_SEC,
  AUTHORIZATION_CODE_TTL_SEC,
  AUTHORIZATION_REQUEST_TTL_SEC,
  MCP_SCOPE,
  REFRESH_TOKEN_TTL_SEC,
  buildRedirect,
  generateUserCode,
  isAllowedRedirectUri,
  normalizeUserCode,
  randomToken,
  secondsFromNow,
  sha256Hex,
  verifyPkce,
} from './oauth-helpers';

const MAX_CLIENT_NAME_LENGTH = 100;
const MAX_REDIRECT_URIS = 10;
const DEFAULT_CLIENT_NAME = 'AI assistant';
/** `last_used_at` is refreshed at most this often, not on every MCP call. */
const LAST_USED_RESOLUTION_MS = 60_000;

/** OAuth error as defined by RFC 6749 §5.2 (`{ error, error_description }`). */
export class OAuthError extends Error {
  constructor(
    readonly error: string,
    readonly description: string,
    readonly status = 400,
  ) {
    super(description);
  }
}

export interface AuthorizationParams {
  response_type?: string;
  client_id?: string;
  redirect_uri?: string;
  code_challenge?: string;
  code_challenge_method?: string;
  state?: string;
  scope?: string;
  resource?: string;
}

export interface TokenResponse {
  access_token: string;
  token_type: 'Bearer';
  expires_in: number;
  refresh_token: string;
  scope: string;
}

/** What the authorization page needs to know after each poll. */
export type AuthorizationProgress =
  | { status: 'pending' }
  | { status: 'expired' }
  | { status: 'done'; redirect: string };

/** Either the parked request, or a redirect that reports the error to the client. */
export type AuthorizationStart =
  | { kind: 'started'; request: OAuthRequestDocument; clientName: string }
  | { kind: 'rejected'; redirect: string };

export interface PendingRequestView {
  user_code: string;
  client_name: string;
  scope: string;
  expires_at: Date;
}

export interface ConnectionView {
  id: string;
  client_name: string;
  scope: string;
  created_at: Date;
  last_used_at: Date | null;
}

const asString = (value: unknown): string | undefined =>
  typeof value === 'string' && value.length > 0 ? value : undefined;

/**
 * OAuth 2.1 authorization server for the MCP endpoint. Clients are public
 * (PKCE, no secret). The user authenticates by approving the request from
 * the mobile app with the code shown in the browser, so it works the same for
 * password and Google accounts.
 */
@Injectable()
export class AiConnectionsService {
  constructor(
    @InjectModel(OAuthClient.name) private readonly clients: Model<OAuthClient>,
    @InjectModel(OAuthRequest.name)
    private readonly requests: Model<OAuthRequest>,
    @InjectModel(OAuthConnection.name)
    private readonly connections: Model<OAuthConnection>,
  ) {}

  // ---------- dynamic client registration (RFC 7591) ----------

  async registerClient(body: Record<string, unknown>) {
    const redirectUris = Array.isArray(body.redirect_uris)
      ? body.redirect_uris.filter(
          (uri): uri is string => typeof uri === 'string',
        )
      : [];
    if (
      redirectUris.length === 0 ||
      redirectUris.length > MAX_REDIRECT_URIS ||
      !redirectUris.every(isAllowedRedirectUri)
    ) {
      throw new OAuthError(
        'invalid_redirect_uri',
        'redirect_uris must be HTTPS, loopback HTTP or an app scheme',
      );
    }
    const clientName = (asString(body.client_name) ?? DEFAULT_CLIENT_NAME)
      .trim()
      .slice(0, MAX_CLIENT_NAME_LENGTH);
    const client = await this.clients.create({
      client_id: randomUUID(),
      client_name: clientName || DEFAULT_CLIENT_NAME,
      redirect_uris: redirectUris,
    });
    return {
      client_id: client.client_id,
      client_name: client.client_name,
      redirect_uris: client.redirect_uris,
      client_id_issued_at: Math.floor(client.created_at.getTime() / 1000),
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
      scope: MCP_SCOPE,
    };
  }

  // ---------- authorization request (browser) ----------

  /**
   * Validates the request and parks it until the user approves it in the app.
   * Errors that cannot be sent back to the client (unknown client or redirect
   * URI) are thrown as `OAuthError` and shown in the page instead.
   */
  async startAuthorization(
    params: AuthorizationParams,
  ): Promise<AuthorizationStart> {
    const client = params.client_id
      ? await this.clients.findOne({ client_id: params.client_id }).exec()
      : null;
    if (!client) throw new OAuthError('invalid_client', 'Unknown client');
    const redirectUri = params.redirect_uri ?? client.redirect_uris[0];
    if (!redirectUri || !client.redirect_uris.includes(redirectUri)) {
      throw new OAuthError('invalid_request', 'redirect_uri is not registered');
    }

    const reject = (error: string, description: string) =>
      buildRedirect(redirectUri, {
        error,
        error_description: description,
        state: params.state,
      });
    if (params.response_type !== 'code') {
      return {
        kind: 'rejected',
        redirect: reject(
          'unsupported_response_type',
          'Only "code" is supported',
        ),
      };
    }
    if (!params.code_challenge || params.code_challenge_method !== 'S256') {
      return {
        kind: 'rejected',
        redirect: reject('invalid_request', 'PKCE with S256 is required'),
      };
    }

    const request = await this.requests.create({
      request_id: randomToken(),
      user_code: await this.uniqueUserCode(),
      client_id: client.client_id,
      redirect_uri: redirectUri,
      code_challenge: params.code_challenge,
      state: params.state,
      scope: MCP_SCOPE,
      resource: params.resource,
      expires_at: secondsFromNow(AUTHORIZATION_REQUEST_TTL_SEC),
    });
    return { kind: 'started', request, clientName: client.client_name };
  }

  /** Polled by the authorization page; issues the code once the user approved. */
  async progress(
    requestId: string,
    issuer: string,
  ): Promise<AuthorizationProgress> {
    const request = await this.findLiveRequest({ request_id: requestId });
    if (!request) return { status: 'expired' };

    switch (request.status) {
      case 'pending':
        return { status: 'pending' };
      case 'denied':
        await request.deleteOne();
        return {
          status: 'done',
          redirect: buildRedirect(request.redirect_uri, {
            error: 'access_denied',
            error_description: 'The user denied the request',
            state: request.state,
            iss: issuer,
          }),
        };
      case 'code_issued':
        // The code was already handed over (e.g. page reloaded): never issue two.
        return { status: 'expired' };
      case 'approved': {
        const code = randomToken();
        request.status = 'code_issued';
        request.code_hash = sha256Hex(code);
        request.code_expires_at = secondsFromNow(AUTHORIZATION_CODE_TTL_SEC);
        await request.save();
        return {
          status: 'done',
          redirect: buildRedirect(request.redirect_uri, {
            code,
            state: request.state,
            iss: issuer,
          }),
        };
      }
    }
  }

  // ---------- token endpoint ----------

  async exchangeCode(body: Record<string, unknown>): Promise<TokenResponse> {
    const code = asString(body.code);
    const verifier = asString(body.code_verifier);
    if (!code || !verifier) {
      throw new OAuthError(
        'invalid_request',
        'code and code_verifier are required',
      );
    }
    // Single use: the request is removed whatever the outcome.
    const request = await this.requests
      .findOneAndDelete({ code_hash: sha256Hex(code), status: 'code_issued' })
      .exec();
    const now = new Date();
    if (
      !request ||
      !request.user_id ||
      !request.code_expires_at ||
      request.code_expires_at <= now
    ) {
      throw new OAuthError(
        'invalid_grant',
        'The authorization code is invalid or expired',
      );
    }
    const clientId = asString(body.client_id);
    if (clientId && clientId !== request.client_id) {
      throw new OAuthError(
        'invalid_grant',
        'The code was issued to another client',
      );
    }
    const redirectUri = asString(body.redirect_uri);
    if (redirectUri && redirectUri !== request.redirect_uri) {
      throw new OAuthError('invalid_grant', 'redirect_uri does not match');
    }
    if (!verifyPkce(verifier, request.code_challenge)) {
      throw new OAuthError('invalid_grant', 'PKCE verification failed');
    }

    const client = await this.clients
      .findOne({ client_id: request.client_id })
      .exec();
    const tokens = this.newTokens(now);
    await this.connections.create({
      user_id: request.user_id,
      client_id: request.client_id,
      client_name: client?.client_name ?? DEFAULT_CLIENT_NAME,
      scope: request.scope,
      ...tokens.stored,
      last_used_at: now,
    });
    return tokens.response;
  }

  /** Refresh token rotation: the old refresh token stops working. */
  async refresh(body: Record<string, unknown>): Promise<TokenResponse> {
    const refreshToken = asString(body.refresh_token);
    if (!refreshToken)
      throw new OAuthError('invalid_request', 'refresh_token is required');
    const now = new Date();
    const connection = await this.connections
      .findOne({
        refresh_token_hash: sha256Hex(refreshToken),
        revoked_at: null,
        refresh_expires_at: { $gt: now },
      })
      .exec();
    const clientId = asString(body.client_id);
    if (!connection || (clientId && clientId !== connection.client_id)) {
      throw new OAuthError(
        'invalid_grant',
        'The refresh token is invalid or expired',
      );
    }
    const tokens = this.newTokens(now);
    connection.set(tokens.stored);
    await connection.save();
    return tokens.response;
  }

  /** RFC 7009: always succeeds, whether or not the token existed. */
  async revokeToken(token: string | undefined): Promise<void> {
    if (!token) return;
    const hash = sha256Hex(token);
    await this.connections
      .updateOne(
        {
          $or: [{ access_token_hash: hash }, { refresh_token_hash: hash }],
          revoked_at: null,
        },
        { $set: { revoked_at: new Date() } },
      )
      .exec();
  }

  /** Resolves a bearer token sent to the MCP endpoint, or null. */
  async authenticate(
    accessToken: string,
  ): Promise<OAuthConnectionDocument | null> {
    const now = new Date();
    const connection = await this.connections
      .findOne({
        access_token_hash: sha256Hex(accessToken),
        revoked_at: null,
        access_expires_at: { $gt: now },
      })
      .exec();
    if (!connection) return null;
    const lastUsed = connection.last_used_at?.getTime() ?? 0;
    if (now.getTime() - lastUsed > LAST_USED_RESOLUTION_MS) {
      await this.connections
        .updateOne({ _id: connection._id }, { $set: { last_used_at: now } })
        .exec();
    }
    return connection;
  }

  // ---------- app API (the signed-in user) ----------

  async findPendingRequest(userCode: string): Promise<PendingRequestView> {
    const request = await this.pendingByUserCode(userCode);
    const client = await this.clients
      .findOne({ client_id: request.client_id })
      .exec();
    return {
      user_code: request.user_code,
      client_name: client?.client_name ?? DEFAULT_CLIENT_NAME,
      scope: request.scope,
      expires_at: request.expires_at,
    };
  }

  async decideRequest(
    userId: string,
    userCode: string,
    approve: boolean,
  ): Promise<void> {
    const request = await this.pendingByUserCode(userCode);
    request.status = approve ? 'approved' : 'denied';
    if (approve) request.user_id = userId;
    await request.save();
  }

  async listConnections(userId: string): Promise<ConnectionView[]> {
    const connections = await this.connections
      .find({
        user_id: userId,
        revoked_at: null,
        refresh_expires_at: { $gt: new Date() },
      })
      .sort({ created_at: -1 })
      .exec();
    return connections.map((connection) => ({
      id: connection.id,
      client_name: connection.client_name,
      scope: connection.scope,
      created_at: connection.created_at,
      last_used_at: connection.last_used_at ?? null,
    }));
  }

  async revokeConnection(userId: string, id: string): Promise<void> {
    const result = await this.connections
      .updateOne(
        { _id: id, user_id: userId, revoked_at: null },
        { $set: { revoked_at: new Date() } },
      )
      .exec()
      .catch(() => null);
    if (!result || result.matchedCount === 0) {
      throw notFound('connection_not_found', 'Connection not found');
    }
  }

  // ---------- helpers ----------

  private newTokens(now: Date) {
    const accessToken = randomToken();
    const refreshToken = randomToken();
    return {
      response: {
        access_token: accessToken,
        token_type: 'Bearer' as const,
        expires_in: ACCESS_TOKEN_TTL_SEC,
        refresh_token: refreshToken,
        scope: MCP_SCOPE,
      },
      stored: {
        access_token_hash: sha256Hex(accessToken),
        access_expires_at: secondsFromNow(ACCESS_TOKEN_TTL_SEC, now),
        refresh_token_hash: sha256Hex(refreshToken),
        refresh_expires_at: secondsFromNow(REFRESH_TOKEN_TTL_SEC, now),
      },
    };
  }

  private findLiveRequest(
    filter: Record<string, unknown>,
  ): Promise<OAuthRequestDocument | null> {
    // The TTL index removes expired requests only periodically: check the date too.
    return this.requests
      .findOne({ ...filter, expires_at: { $gt: new Date() } })
      .exec();
  }

  private async pendingByUserCode(
    input: string,
  ): Promise<OAuthRequestDocument> {
    const userCode = normalizeUserCode(input);
    const request = userCode
      ? await this.findLiveRequest({ user_code: userCode, status: 'pending' })
      : null;
    if (!request) {
      throw notFound(
        'connection_request_not_found',
        'The code is invalid or expired',
      );
    }
    return request;
  }

  private async uniqueUserCode(): Promise<string> {
    for (;;) {
      const code = generateUserCode();
      if (!(await this.requests.exists({ user_code: code }).exec()))
        return code;
    }
  }
}
