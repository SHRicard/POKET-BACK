import { Body, Controller, Get, Patch, Put } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { GetUser } from '../auth/decorators/get-user.decorator';
import { ALLOWED_AUDIO_EXTENSIONS } from '../recordings/audio-formats';
import { DEFAULT_MAX_UPLOAD_MB, STORAGE_ENV } from '../storage/storage.types';
import { SetLanguageDto, UpdateSettingsDto } from './dto/settings.dto';
import { SettingsService } from './settings.service';

@ApiTags('settings')
@ApiBearerAuth('access-token')
@Controller()
export class SettingsController {
  constructor(
    private readonly settings: SettingsService,
    private readonly config: ConfigService,
  ) {}

  @Get('settings')
  get(@GetUser('id') userId: string) {
    return this.settings.getView(userId);
  }

  @Patch('settings')
  update(@GetUser('id') userId: string, @Body() dto: UpdateSettingsDto) {
    return this.settings.update(userId, dto);
  }

  /** The language picked by the user (first-run modal or settings): app UI and AI output. */
  @Put('settings/language')
  setLanguage(@GetUser('id') userId: string, @Body() dto: SetLanguageDto) {
    return this.settings.setLanguage(userId, dto.language);
  }

  /** Remote defaults the app needs before uploading anything. */
  @Get('app-defaults')
  appDefaults() {
    return {
      max_upload_file_size_mb: Number(
        this.config.get(STORAGE_ENV.MAX_UPLOAD_MB) ?? DEFAULT_MAX_UPLOAD_MB,
      ),
      allowed_audio_extensions: ALLOWED_AUDIO_EXTENSIONS,
    };
  }
}
