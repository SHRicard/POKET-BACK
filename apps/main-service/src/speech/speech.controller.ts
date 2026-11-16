import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Res,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { IsIn, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import type { Response } from 'express';
import {
  SPEECH_LANGUAGES,
  SpeechService,
  type SpeechLanguage,
} from './speech.service';

/** The guide's bubbles are short; this also caps the credits one request can spend. */
const TEXT_MAX_LENGTH = 600;
const REQUESTS_PER_MINUTE = 40;
const ONE_MINUTE_MS = 60_000;
/** The same text always gives the same audio. */
const CACHE_SECONDS = 7 * 24 * 60 * 60;
/** `true` when the text was read by the premade fallback voice. */
const SPEECH_FALLBACK_HEADER = 'X-Speech-Fallback';

export class SpeakDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(TEXT_MAX_LENGTH)
  text!: string;

  /** App language: picks the voice that reads the text. */
  @IsIn(SPEECH_LANGUAGES)
  language!: SpeechLanguage;
}

@ApiTags('Speech')
@ApiBearerAuth()
@Controller('speech')
export class SpeechController {
  constructor(private readonly speech: SpeechService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  @Throttle({ long: { limit: REQUESTS_PER_MINUTE, ttl: ONE_MINUTE_MS } })
  @ApiOperation({
    summary: 'Reads a short text aloud (MP3), for the app guide',
  })
  async speak(@Body() dto: SpeakDto, @Res() res: Response): Promise<void> {
    const { audio, isFallback } = await this.speech.synthesize(
      dto.text,
      dto.language,
    );
    res
      .status(HttpStatus.OK)
      .type('audio/mpeg')
      // A fallback voice must not be kept: the configured one is used once the plan allows it.
      .setHeader(
        'Cache-Control',
        isFallback ? 'no-store' : `private, max-age=${CACHE_SECONDS}`,
      )
      .setHeader(SPEECH_FALLBACK_HEADER, String(isFallback))
      .send(audio);
  }
}
