import {
  Controller,
  Get,
  HttpStatus,
  Logger,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiExcludeController } from '@nestjs/swagger';
import type { Request, Response } from 'express';
import { Public } from '../auth/decorators/public.decorator';
import {
  AiConnectionsService,
  OAuthError,
  type AuthorizationParams,
} from './ai-connections.service';
import {
  pickLanguage,
  renderAuthorizationPage,
  renderErrorPage,
} from './authorization-page';
import {
  AUTHORIZATION_REQUEST_TTL_SEC,
  MCP_PATH,
  MCP_SCOPE,
  publicOrigin,
} from './oauth-helpers';

const SECONDS_PER_MINUTE = 60;
const PRODUCT_NAME = 'useTeam Pocket';

/**
 * Routes served outside the `/api/v1` prefix: OAuth clients expect them at
 * fixed, well-known paths. Their bodies follow the OAuth RFCs, not the API
 * envelope, so every handler writes the response itself.
 */
export const OAUTH_ROOT_ROUTES = [
  '.well-known/oauth-protected-resource',
  `.well-known/oauth-protected-resource/${MCP_PATH}`,
  '.well-known/oauth-authorization-server',
  'oauth/register',
  'oauth/authorize',
  'oauth/authorize/status',
  'oauth/token',
  'oauth/revoke',
  MCP_PATH,
];

const param = (value: unknown): string | undefined =>
  typeof value === 'string' && value.length > 0 ? value : undefined;

@ApiExcludeController()
@Public()
@Controller()
export class OAuthController {
  private readonly logger = new Logger(OAuthController.name);

  constructor(
    private readonly service: AiConnectionsService,
    private readonly config: ConfigService,
  ) {}

  /** RFC 9728: where the MCP resource gets its tokens. */
  @Get([
    '.well-known/oauth-protected-resource',
    `.well-known/oauth-protected-resource/${MCP_PATH}`,
  ])
  protectedResource(@Req() req: Request, @Res() res: Response): void {
    const origin = publicOrigin(req, this.config);
    res.json({
      resource: `${origin}/${MCP_PATH}`,
      authorization_servers: [origin],
      scopes_supported: [MCP_SCOPE],
      bearer_methods_supported: ['header'],
      resource_name: PRODUCT_NAME,
    });
  }

  /** RFC 8414: the authorization server metadata. */
  @Get('.well-known/oauth-authorization-server')
  authorizationServer(@Req() req: Request, @Res() res: Response): void {
    const origin = publicOrigin(req, this.config);
    res.json({
      issuer: origin,
      authorization_endpoint: `${origin}/oauth/authorize`,
      token_endpoint: `${origin}/oauth/token`,
      registration_endpoint: `${origin}/oauth/register`,
      revocation_endpoint: `${origin}/oauth/revoke`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      revocation_endpoint_auth_methods_supported: ['none'],
      scopes_supported: [MCP_SCOPE],
      authorization_response_iss_parameter_supported: true,
    });
  }

  @Post('oauth/register')
  async register(@Req() req: Request, @Res() res: Response): Promise<void> {
    await this.respond(res, async () => {
      res
        .status(HttpStatus.CREATED)
        .json(await this.service.registerClient(this.body(req)));
    });
  }

  @Get('oauth/authorize')
  async authorize(@Req() req: Request, @Res() res: Response): Promise<void> {
    const language = pickLanguage(req.get('accept-language'));
    res.setHeader('Cache-Control', 'no-store');
    try {
      const query = req.query as Record<string, unknown>;
      const params: AuthorizationParams = {
        response_type: param(query.response_type),
        client_id: param(query.client_id),
        redirect_uri: param(query.redirect_uri),
        code_challenge: param(query.code_challenge),
        code_challenge_method: param(query.code_challenge_method),
        state: param(query.state),
        scope: param(query.scope),
        resource: param(query.resource),
      };
      const started = await this.service.startAuthorization(params);
      if (started.kind === 'rejected') {
        res.redirect(started.redirect);
        return;
      }
      const origin = publicOrigin(req, this.config);
      const statusUrl = `${origin}/oauth/authorize/status?request=${encodeURIComponent(started.request.request_id)}`;
      res.type('html').send(
        renderAuthorizationPage({
          language,
          clientName: started.clientName,
          userCode: started.request.user_code,
          statusUrl,
          expiresInMinutes: AUTHORIZATION_REQUEST_TTL_SEC / SECONDS_PER_MINUTE,
        }),
      );
    } catch (error) {
      const message =
        error instanceof OAuthError ? error.description : 'Unexpected error';
      if (!(error instanceof OAuthError))
        this.logger.error('authorize failed', error as Error);
      res
        .status(HttpStatus.BAD_REQUEST)
        .type('html')
        .send(renderErrorPage(language, message));
    }
  }

  /** Polled by the authorization page. */
  @Get('oauth/authorize/status')
  async authorizeStatus(
    @Req() req: Request,
    @Res() res: Response,
  ): Promise<void> {
    res.setHeader('Cache-Control', 'no-store');
    const requestId = param((req.query as Record<string, unknown>).request);
    if (!requestId) {
      res.json({ status: 'expired' });
      return;
    }
    await this.respond(res, async () => {
      res.json(
        await this.service.progress(requestId, publicOrigin(req, this.config)),
      );
    });
  }

  @Post('oauth/token')
  async token(@Req() req: Request, @Res() res: Response): Promise<void> {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    await this.respond(res, async () => {
      const body = this.body(req);
      switch (body.grant_type) {
        case 'authorization_code':
          res.json(await this.service.exchangeCode(body));
          return;
        case 'refresh_token':
          res.json(await this.service.refresh(body));
          return;
        default:
          throw new OAuthError(
            'unsupported_grant_type',
            'Use authorization_code or refresh_token',
          );
      }
    });
  }

  @Post('oauth/revoke')
  async revoke(@Req() req: Request, @Res() res: Response): Promise<void> {
    await this.respond(res, async () => {
      await this.service.revokeToken(param(this.body(req).token));
      res.status(HttpStatus.OK).end();
    });
  }

  private body(req: Request): Record<string, unknown> {
    return req.body && typeof req.body === 'object'
      ? (req.body as Record<string, unknown>)
      : {};
  }

  /** Writes OAuth errors as `{ error, error_description }` (RFC 6749 §5.2). */
  private async respond(
    res: Response,
    handler: () => Promise<void>,
  ): Promise<void> {
    try {
      await handler();
    } catch (error) {
      if (error instanceof OAuthError) {
        res
          .status(error.status)
          .json({ error: error.error, error_description: error.description });
        return;
      }
      this.logger.error('OAuth request failed', error as Error);
      res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
        error: 'server_error',
        error_description: 'Unexpected error',
      });
    }
  }
}
