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
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { GetUser } from '../auth/decorators/get-user.decorator';
import { ActionItemsService } from './action-items.service';
import {
  CreateActionItemDto,
  ListActionItemsQueryDto,
  UpdateActionItemDto,
} from './dto/action-item.dto';

@ApiTags('action-items')
@ApiBearerAuth('access-token')
@Controller('global-action-items')
export class ActionItemsController {
  constructor(private readonly actionItems: ActionItemsService) {}

  @Get()
  list(@GetUser('id') userId: string, @Query() query: ListActionItemsQueryDto) {
    return this.actionItems.list(userId, query);
  }

  @Post()
  create(@GetUser('id') userId: string, @Body() dto: CreateActionItemDto) {
    return this.actionItems.create(userId, dto);
  }

  @Patch(':id')
  update(
    @GetUser('id') userId: string,
    @Param('id') id: string,
    @Body() dto: UpdateActionItemDto,
  ) {
    return this.actionItems.update(userId, id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@GetUser('id') userId: string, @Param('id') id: string) {
    await this.actionItems.remove(userId, id);
  }
}
