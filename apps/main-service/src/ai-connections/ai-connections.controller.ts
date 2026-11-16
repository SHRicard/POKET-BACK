import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsString, MaxLength } from 'class-validator';
import type { Request } from 'express';
import { GetUser } from '../auth/decorators/get-user.decorator';
import { AiConnectionsService } from './ai-connections.service';
import { MCP_PATH, publicOrigin } from './oauth-helpers';

const MAX_USER_CODE_INPUT = 20;
/**
 * Optional public MCP URL shown in the app (e.g. a tunnel or the production
 * domain); by default it is built from the host the app reached the API on.
 */
const MCP_PUBLIC_URL_ENV = 'MCP_PUBLIC_URL';

export class ConnectionRequestCodeDto {
  /** The code shown in the browser, e.g. `KQ7M-2XPD` (case and separators are ignored). */
  @IsString()
  @MaxLength(MAX_USER_CODE_INPUT)
  code: string;
}

/**
 * The mobile app side of the AI connections: see and revoke connected
 * assistants, and approve or deny a pending request with its code.
 */
@ApiTags('ai-connections')
@ApiBearerAuth('access-token')
@Controller('ai-connections')
export class AiConnectionsController {
  constructor(
    private readonly service: AiConnectionsService,
    private readonly config: ConfigService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Connected assistants and the MCP server URL' })
  async list(@GetUser('id') userId: string, @Req() req: Request) {
    return {
      mcp_url:
        this.config.get<string>(MCP_PUBLIC_URL_ENV) ||
        `${publicOrigin(req, this.config)}/${MCP_PATH}`,
      items: await this.service.listConnections(userId),
    };
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Revoke a connected assistant' })
  async revoke(@GetUser('id') userId: string, @Param('id') id: string) {
    await this.service.revokeConnection(userId, id);
  }

  @Post('requests/lookup')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Which assistant is asking for access with this code',
  })
  lookup(@Body() { code }: ConnectionRequestCodeDto) {
    return this.service.findPendingRequest(code);
  }

  @Post('requests/approve')
  @HttpCode(HttpStatus.NO_CONTENT)
  async approve(
    @GetUser('id') userId: string,
    @Body() { code }: ConnectionRequestCodeDto,
  ) {
    await this.service.decideRequest(userId, code, true);
  }

  @Post('requests/deny')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deny(
    @GetUser('id') userId: string,
    @Body() { code }: ConnectionRequestCodeDto,
  ) {
    await this.service.decideRequest(userId, code, false);
  }
}
