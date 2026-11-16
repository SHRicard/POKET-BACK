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
import { IsIn, IsOptional } from 'class-validator';
import { MIND_MAP_TYPES } from '../../../repositories/voice/schemas/mind-map.schema';
import type { MindMapType } from '../../../repositories/voice/schemas/mind-map.schema';
import { GetUser } from '../auth/decorators/get-user.decorator';
import { MindMapsService } from './mindmaps.service';

export class GenerateMindMapDto {
  @IsOptional()
  @IsIn(MIND_MAP_TYPES)
  type?: MindMapType;
}

@ApiTags('mindmaps')
@ApiBearerAuth('access-token')
@Controller('recordings/:id/mindmap')
export class MindMapsController {
  constructor(private readonly mindMaps: MindMapsService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Generate the mind map (synchronous)' })
  generate(
    @GetUser('id') userId: string,
    @Param('id') id: string,
    @Body() dto: GenerateMindMapDto,
  ) {
    return this.mindMaps.generate(userId, id, dto.type);
  }

  @Get()
  get(@GetUser('id') userId: string, @Param('id') id: string) {
    return this.mindMaps.get(userId, id);
  }
}
