import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { Request } from 'express';
import { GetUser } from '../auth/decorators/get-user.decorator';
import { resolveApiBaseUrl } from '../common/constants/api.constants';
import { PageQueryDto } from '../common/pagination/cursor-pagination';
import { DEFAULT_MAX_UPLOAD_MB, STORAGE_ENV } from '../storage/storage.types';
import {
  CreateRecordingDto,
  ListRecordingsQueryDto,
  UpdateRecordingDto,
} from './dto/recording.dto';
import { RecordingsService } from './recordings.service';

@ApiTags('recordings')
@ApiBearerAuth('access-token')
@Controller()
export class RecordingsController {
  constructor(
    private readonly recordings: RecordingsService,
    private readonly config: ConfigService,
  ) {}

  @Get('recordings')
  @ApiOperation({ summary: 'List recordings (newest first, cursor paginated)' })
  list(@GetUser('id') userId: string, @Query() query: ListRecordingsQueryDto) {
    return this.recordings.list(userId, query);
  }

  @Post('recordings')
  @ApiOperation({ summary: 'Create a recording and get its upload URL' })
  create(
    @GetUser('id') userId: string,
    @Body() dto: CreateRecordingDto,
    @Req() req: Request,
  ) {
    const maxUploadMb = Number(
      this.config.get(STORAGE_ENV.MAX_UPLOAD_MB) ?? DEFAULT_MAX_UPLOAD_MB,
    );
    return this.recordings.create(
      userId,
      dto,
      this.urlContext(req),
      maxUploadMb,
    );
  }

  @Post('recordings/:id/upload-complete')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: 'Confirm the upload and start processing' })
  async completeUpload(@GetUser('id') userId: string, @Param('id') id: string) {
    return { recording: await this.recordings.completeUpload(userId, id) };
  }

  @Get('recordings/:id')
  getDetail(@GetUser('id') userId: string, @Param('id') id: string) {
    return this.recordings.getDetail(userId, id);
  }

  @Get('recordings/:id/status')
  getStatus(@GetUser('id') userId: string, @Param('id') id: string) {
    return this.recordings.getStatus(userId, id);
  }

  @Patch('recordings/:id')
  update(
    @GetUser('id') userId: string,
    @Param('id') id: string,
    @Body() dto: UpdateRecordingDto,
  ) {
    return this.recordings.update(userId, id, dto);
  }

  @Delete('recordings/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Move a recording to the recycle bin' })
  async remove(@GetUser('id') userId: string, @Param('id') id: string) {
    await this.recordings.moveToTrash(userId, id);
  }

  @Get('recordings/:id/audio')
  @ApiOperation({ summary: 'Get a time-limited URL to play the audio' })
  getAudioUrl(
    @GetUser('id') userId: string,
    @Param('id') id: string,
    @Req() req: Request,
  ) {
    return this.recordings.getAudioUrl(userId, id, this.urlContext(req));
  }

  @Get('recycle-bin')
  listTrash(@GetUser('id') userId: string, @Query() query: PageQueryDto) {
    return this.recordings.listTrash(userId, query);
  }

  @Post('recycle-bin/recordings/:id/restore')
  @HttpCode(HttpStatus.OK)
  restore(@GetUser('id') userId: string, @Param('id') id: string) {
    return this.recordings.restore(userId, id);
  }

  @Delete('recycle-bin/recordings/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Permanently delete a recording and its data' })
  async purge(@GetUser('id') userId: string, @Param('id') id: string) {
    await this.recordings.purge(userId, id);
  }

  private urlContext(req: Request) {
    return { apiBaseUrl: resolveApiBaseUrl(req, this.config) };
  }
}
