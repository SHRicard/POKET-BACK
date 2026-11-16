import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Res,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { GetUser } from '../auth/decorators/get-user.decorator';
import { ChatService } from './chat.service';
import {
  ChatSuggestionsQueryDto,
  CreateChatSessionDto,
  ListChatSessionsQueryDto,
  SendChatMessageDto,
} from './dto/chat.dto';

const SSE_HEADERS = {
  'Content-Type': 'text/event-stream',
  'Cache-Control': 'no-cache, no-transform',
  Connection: 'keep-alive',
  // Tells reverse proxies (nginx) not to buffer the stream.
  'X-Accel-Buffering': 'no',
} as const;
const CHAT_MESSAGES_PER_MINUTE = 20;
const ONE_MINUTE_MS = 60_000;

@ApiTags('chat')
@ApiBearerAuth('access-token')
@Controller('chat')
export class ChatController {
  constructor(private readonly chat: ChatService) {}

  @Post('sessions')
  createSession(
    @GetUser('id') userId: string,
    @Body() dto: CreateChatSessionDto,
  ) {
    return this.chat.createSession(userId, dto);
  }

  @Get('sessions')
  listSessions(
    @GetUser('id') userId: string,
    @Query() query: ListChatSessionsQueryDto,
  ) {
    return this.chat.listSessions(userId, query);
  }

  @Delete('sessions/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteSession(@GetUser('id') userId: string, @Param('id') id: string) {
    await this.chat.deleteSession(userId, id);
  }

  @Get('sessions/:id/messages')
  listMessages(@GetUser('id') userId: string, @Param('id') id: string) {
    return this.chat.listMessages(userId, id);
  }

  @Post('sessions/:id/messages/stream')
  @Throttle({
    long: { limit: CHAT_MESSAGES_PER_MINUTE, ttl: ONE_MINUTE_MS },
  })
  @ApiOperation({ summary: 'Ask a question; the answer is streamed as SSE' })
  async streamMessage(
    @GetUser('id') userId: string,
    @Param('id') id: string,
    @Body() dto: SendChatMessageDto,
    @Res() res: Response,
  ): Promise<void> {
    // Resolved before the stream starts so a 404 is still a regular response.
    const session = await this.chat.findSession(userId, id);

    const abort = new AbortController();
    res.on('close', () => abort.abort());
    res.status(HttpStatus.OK).set(SSE_HEADERS);
    res.flushHeaders();

    const events = this.chat.streamAnswer(session, dto.content, abort.signal);
    for await (const { event, data } of events) {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    }
    res.end();
  }

  @Get('suggestions')
  getSuggestions(@Query() query: ChatSuggestionsQueryDto) {
    return this.chat.getSuggestions(
      query.recording_id ? 'recording' : 'global',
      query.locale,
    );
  }
}
