import { All, Controller, HttpStatus, Logger, Req, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiExcludeController } from '@nestjs/swagger';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import type { Request, Response } from 'express';
import { Public } from '../auth/decorators/public.decorator';
import { AiConnectionsService } from './ai-connections.service';
import { McpToolsService } from './mcp-tools.service';
import { MCP_PATH, MCP_SCOPE, publicOrigin } from './oauth-helpers';

const BEARER_PREFIX = 'Bearer ';
const JSON_RPC_INVALID_REQUEST = -32000;

/**
 * Streamable HTTP MCP endpoint, stateless: each POST carries its own bearer
 * token and gets a fresh server bound to that user. GET (server-initiated
 * streams) and DELETE (sessions) are not used in stateless mode.
 */
@ApiExcludeController()
@Public()
@Controller(MCP_PATH)
export class McpController {
  private readonly logger = new Logger(McpController.name);

  constructor(
    private readonly connections: AiConnectionsService,
    private readonly tools: McpToolsService,
    private readonly config: ConfigService,
  ) {}

  @All()
  async handle(@Req() req: Request, @Res() res: Response): Promise<void> {
    const header = req.get('authorization');
    const token = header?.startsWith(BEARER_PREFIX)
      ? header.slice(BEARER_PREFIX.length).trim()
      : '';
    const connection = token
      ? await this.connections.authenticate(token)
      : null;
    if (!connection) {
      // Tells the client where to start the OAuth flow (RFC 9728 §5.1).
      const origin = publicOrigin(req, this.config);
      res
        .status(HttpStatus.UNAUTHORIZED)
        .setHeader(
          'WWW-Authenticate',
          `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/${MCP_PATH}", scope="${MCP_SCOPE}"` +
            (token ? ', error="invalid_token"' : ''),
        )
        .json({ error: token ? 'invalid_token' : 'unauthorized' });
      return;
    }

    if (req.method !== 'POST') {
      res
        .status(HttpStatus.METHOD_NOT_ALLOWED)
        .setHeader('Allow', 'POST')
        .json({
          jsonrpc: '2.0',
          error: {
            code: JSON_RPC_INVALID_REQUEST,
            message: 'Method not allowed',
          },
          id: null,
        });
      return;
    }

    const server = this.tools.createServer(connection.user_id);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
    });
    res.on('close', () => {
      void transport.close();
      void server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (error) {
      this.logger.error('MCP request failed', error as Error);
      if (!res.headersSent) {
        res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
          jsonrpc: '2.0',
          error: {
            code: JSON_RPC_INVALID_REQUEST,
            message: 'Internal server error',
          },
          id: null,
        });
      }
    }
  }
}
