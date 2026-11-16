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
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { GetUser } from '../auth/decorators/get-user.decorator';
import { CreateTemplateDto, UpdateTemplateDto } from './dto/template.dto';
import { TemplatesService } from './templates.service';

@ApiTags('templates')
@ApiBearerAuth('access-token')
@Controller()
export class TemplatesController {
  constructor(private readonly templates: TemplatesService) {}

  @Get('templates')
  list(@GetUser('id') userId: string) {
    return this.templates.list(userId);
  }

  @Post('custom-templates')
  create(@GetUser('id') userId: string, @Body() dto: CreateTemplateDto) {
    return this.templates.create(userId, dto);
  }

  @Patch('custom-templates/:id')
  update(
    @GetUser('id') userId: string,
    @Param('id') id: string,
    @Body() dto: UpdateTemplateDto,
  ) {
    return this.templates.update(userId, id, dto);
  }

  @Delete('custom-templates/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@GetUser('id') userId: string, @Param('id') id: string) {
    await this.templates.remove(userId, id);
  }
}
