import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsInt,
  IsMongoId,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { LANGUAGE_REGEX } from '../../recordings/dto/recording.dto';

const SPEAKER_NAME_MAX_LENGTH = 60;
const SEGMENT_TEXT_MAX_LENGTH = 5000;
const MAX_EDITS_PER_REQUEST = 500;

export class TranscribeDto {
  @IsOptional()
  @Matches(LANGUAGE_REGEX)
  language?: string;
}

export class TranscriptVersionQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  version?: number;
}

export class RenameSpeakerDto {
  @IsString()
  @MinLength(1)
  speaker_label: string;

  @IsString()
  @MinLength(1)
  @MaxLength(SPEAKER_NAME_MAX_LENGTH)
  name: string;
}

export class SegmentEditDto {
  @IsString()
  segment_id: string;

  @IsString()
  @MinLength(1)
  @MaxLength(SEGMENT_TEXT_MAX_LENGTH)
  text: string;
}

export class EditTranscriptDto {
  @IsMongoId()
  recording_id: string;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  base_version: number;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_EDITS_PER_REQUEST)
  @ValidateNested({ each: true })
  @Type(() => SegmentEditDto)
  edits: SegmentEditDto[];
}
