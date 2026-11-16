import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { PageQueryDto } from '../../common/pagination/cursor-pagination';
import { DEVICE_KINDS } from '../../../../repositories/voice/schemas/device.schema';
import type { DeviceKind } from '../../../../repositories/voice/schemas/device.schema';
import {
  CALENDAR_ATTENDEE_MAX_LENGTH,
  CALENDAR_LOCATION_MAX_LENGTH,
  CALENDAR_MAX_ATTENDEES,
  CALENDAR_NOTES_MAX_LENGTH,
  CALENDAR_TITLE_MAX_LENGTH,
  type CalendarEventInput,
} from '../calendar-event';

export const TITLE_MAX_LENGTH = 200;
const TAG_MAX_LENGTH = 40;
const MAX_TAGS = 20;
const DEVICE_PATH_MAX_LENGTH = 300;
const SEARCH_MAX_LENGTH = 100;
const SHA256_HEX_REGEX = /^[a-f0-9]{64}$/i;
/** "auto" or an ISO 639-1 code, optionally with region ("es", "pt-BR"). */
export const LANGUAGE_REGEX = /^(auto|[a-z]{2}(-[A-Za-z]{2})?)$/;

/** Calendar event matched on the phone for the time of the recording. */
export class CalendarEventDto implements CalendarEventInput {
  @IsString()
  @MinLength(1)
  @MaxLength(CALENDAR_TITLE_MAX_LENGTH)
  title: string;

  @IsDateString()
  starts_at: string;

  @IsDateString()
  ends_at: string;

  @IsOptional()
  @IsString()
  @MaxLength(CALENDAR_LOCATION_MAX_LENGTH)
  location?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(CALENDAR_MAX_ATTENDEES)
  @IsString({ each: true })
  @MaxLength(CALENDAR_ATTENDEE_MAX_LENGTH, { each: true })
  attendees?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(CALENDAR_NOTES_MAX_LENGTH)
  notes?: string | null;
}

export class CreateRecordingDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(TITLE_MAX_LENGTH)
  title?: string;

  @IsDateString()
  recorded_at: string;

  @IsOptional()
  @IsString()
  device_id?: string;

  @IsIn(DEVICE_KINDS)
  device_kind: DeviceKind;

  @IsOptional()
  @IsString()
  @MaxLength(DEVICE_PATH_MAX_LENGTH)
  device_path?: string;

  @IsString()
  mime: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  size_bytes: number;

  @IsOptional()
  @Matches(SHA256_HEX_REGEX, { message: 'sha256 must be a 64-char hex string' })
  sha256?: string;

  @IsOptional()
  @ValidateNested()
  @Type(() => CalendarEventDto)
  calendar_event?: CalendarEventDto;
}

export class UpdateRecordingDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(TITLE_MAX_LENGTH)
  title?: string;

  @IsOptional()
  @IsBoolean()
  is_favorite?: boolean;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_TAGS)
  @IsString({ each: true })
  @MaxLength(TAG_MAX_LENGTH, { each: true })
  tags?: string[];

  @IsOptional()
  @Matches(LANGUAGE_REGEX)
  language?: string;

  /** Links a calendar event; `null` unlinks it. */
  @IsOptional()
  @ValidateNested()
  @Type(() => CalendarEventDto)
  calendar_event?: CalendarEventDto | null;
}

export class ListRecordingsQueryDto extends PageQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(SEARCH_MAX_LENGTH)
  q?: string;

  @IsOptional()
  @IsIn(['true', 'false'])
  favorite?: string;

  @IsOptional()
  @IsString()
  tag?: string;

  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;

  @IsOptional()
  @IsString()
  device_id?: string;

  @IsOptional()
  @IsString()
  device_path?: string;
}
