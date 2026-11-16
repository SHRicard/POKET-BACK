import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { GetUser } from '../auth/decorators/get-user.decorator';
import { PipelineService } from '../pipeline/pipeline.service';
import { RecordingAccessService } from '../recordings/recording-access.service';
import {
  EditTranscriptDto,
  RenameSpeakerDto,
  TranscribeDto,
  TranscriptVersionQueryDto,
} from './dto/transcription.dto';
import { toApiTranscript } from './transcript-format';
import { TranscriptionService } from './transcription.service';

@ApiTags('transcription')
@ApiBearerAuth('access-token')
@Controller()
export class TranscriptionController {
  constructor(
    private readonly transcription: TranscriptionService,
    private readonly pipeline: PipelineService,
    private readonly access: RecordingAccessService,
  ) {}

  @Post('recordings/:id/transcribe')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: 'Re-transcribe a recording (then re-summarize)' })
  async transcribe(
    @GetUser('id') userId: string,
    @Param('id') id: string,
    @Body() dto: TranscribeDto,
  ) {
    await this.access.findOwned(userId, id);
    const recording = await this.pipeline.requestTranscription(id, {
      language: dto.language,
    });
    return { recording };
  }

  @Get('recordings/:id/transcript')
  async getTranscript(
    @GetUser('id') userId: string,
    @Param('id') id: string,
    @Query() query: TranscriptVersionQueryDto,
  ) {
    return toApiTranscript(
      await this.transcription.getForUser(userId, id, query.version),
    );
  }

  @Post('recordings/:id/speakers/rename')
  @HttpCode(HttpStatus.OK)
  async renameSpeaker(
    @GetUser('id') userId: string,
    @Param('id') id: string,
    @Body() dto: RenameSpeakerDto,
  ) {
    return toApiTranscript(
      await this.transcription.renameSpeaker(userId, id, dto),
    );
  }

  @Post('transcript-edit')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Edit segment texts; creates a new version' })
  async edit(@GetUser('id') userId: string, @Body() dto: EditTranscriptDto) {
    return toApiTranscript(await this.transcription.edit(userId, dto));
  }
}
