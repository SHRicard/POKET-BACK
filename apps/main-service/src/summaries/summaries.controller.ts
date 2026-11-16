import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { IsOptional, IsString, Matches } from 'class-validator';
import { GetUser } from '../auth/decorators/get-user.decorator';
import { PipelineService } from '../pipeline/pipeline.service';
import { LANGUAGE_REGEX } from '../recordings/dto/recording.dto';
import { RecordingAccessService } from '../recordings/recording-access.service';
import { TemplatesService } from '../templates/templates.service';
import { SummariesService } from './summaries.service';

export class CreateSummaryDto {
  @IsOptional()
  @IsString()
  template_id?: string;

  @IsOptional()
  @Matches(LANGUAGE_REGEX)
  language?: string;
}

@ApiTags('summaries')
@ApiBearerAuth('access-token')
@Controller('recordings/:id/summaries')
export class SummariesController {
  constructor(
    private readonly summaries: SummariesService,
    private readonly pipeline: PipelineService,
    private readonly access: RecordingAccessService,
    private readonly templates: TemplatesService,
  ) {}

  @Post()
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiOperation({ summary: 'Generate a new summary version' })
  async create(
    @GetUser('id') userId: string,
    @Param('id') id: string,
    @Body() dto: CreateSummaryDto,
  ) {
    await this.access.findOwned(userId, id);
    if (dto.template_id) await this.templates.resolve(userId, dto.template_id);
    return { recording: await this.pipeline.requestSummary(id, dto) };
  }

  @Get()
  list(@GetUser('id') userId: string, @Param('id') id: string) {
    return this.summaries.list(userId, id);
  }
}
