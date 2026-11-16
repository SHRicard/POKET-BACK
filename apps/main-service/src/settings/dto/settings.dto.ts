import {
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  Matches,
} from 'class-validator';
import { LANGUAGE_REGEX } from '../../recordings/dto/recording.dto';

export class UpdateSettingsDto {
  @IsOptional()
  @Matches(LANGUAGE_REGEX)
  transcription_language?: string;

  @IsOptional()
  @Matches(LANGUAGE_REGEX)
  summary_language?: string;

  @IsOptional()
  @IsString()
  default_template_id?: string;

  @IsOptional()
  @IsBoolean()
  auto_upload?: boolean;

  @IsOptional()
  @IsBoolean()
  privacy_mode?: boolean;

  /** True deletes device files after a confirmed upload, false keeps them on the device. */
  @IsOptional()
  @IsBoolean()
  delete_after_sync?: boolean;

  /** Stored on the user profile (`tourCompleted`), not in the voice settings. */
  @IsOptional()
  @IsBoolean()
  tour_completed?: boolean;
}

/** Languages the app and the AI output are offered in (ISO 639-1). */
export const USER_LANGUAGES = ['es', 'en'] as const;
export type UserLanguage = (typeof USER_LANGUAGES)[number];

export class SetLanguageDto {
  @IsIn(USER_LANGUAGES)
  language: UserLanguage;
}
