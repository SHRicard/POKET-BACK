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
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { GetUser } from '../auth/decorators/get-user.decorator';
import { DevicesService } from './devices.service';
import {
  CreateDeviceDto,
  DeviceFilesQueryDto,
  UpdateDeviceDto,
} from './dto/device.dto';

@ApiTags('devices')
@ApiBearerAuth('access-token')
@Controller('devices')
export class DevicesController {
  constructor(private readonly devices: DevicesService) {}

  @Get()
  list(@GetUser('id') userId: string) {
    return this.devices.list(userId);
  }

  @Post()
  @ApiOperation({ summary: 'Link a recorder to the account' })
  link(@GetUser('id') userId: string, @Body() dto: CreateDeviceDto) {
    return this.devices.link(userId, dto);
  }

  @Patch(':id')
  update(
    @GetUser('id') userId: string,
    @Param('id') id: string,
    @Body() dto: UpdateDeviceDto,
  ) {
    return this.devices.update(userId, id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  async unlink(@GetUser('id') userId: string, @Param('id') id: string) {
    await this.devices.unlink(userId, id);
  }

  @Get(':id/files')
  @ApiOperation({ summary: 'Device paths already uploaded to the cloud' })
  listUploadedPaths(
    @GetUser('id') userId: string,
    @Param('id') id: string,
    @Query() query: DeviceFilesQueryDto,
  ) {
    return this.devices.listUploadedPaths(userId, id, query.folder);
  }
}
