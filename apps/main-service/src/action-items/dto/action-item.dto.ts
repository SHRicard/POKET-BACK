import {
  IsBoolean,
  IsDateString,
  IsIn,
  IsMongoId,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { PageQueryDto } from '../../common/pagination/cursor-pagination';

const TEXT_MAX_LENGTH = 500;
const CLIENT_TEMP_ID_MAX_LENGTH = 80;
export const ACTION_ITEM_STATUS_FILTERS = ['open', 'done'] as const;
export type ActionItemStatusFilter =
  (typeof ACTION_ITEM_STATUS_FILTERS)[number];

export class CreateActionItemDto {
  @IsString()
  @MinLength(1)
  @MaxLength(TEXT_MAX_LENGTH)
  text: string;

  @IsOptional()
  @IsDateString()
  due_date_time?: string;

  @IsOptional()
  @IsMongoId()
  recording_id?: string;

  /** Offline-created id, echoed back so the client can swap it for the real one. */
  @IsOptional()
  @IsString()
  @MaxLength(CLIENT_TEMP_ID_MAX_LENGTH)
  client_temp_id?: string;
}

export class UpdateActionItemDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(TEXT_MAX_LENGTH)
  text?: string;

  @IsOptional()
  @IsBoolean()
  is_completed?: boolean;

  /** `null` clears the due date. */
  @IsOptional()
  @ValidateIf((_object, value) => value !== null)
  @IsDateString()
  due_date_time?: string | null;
}

export class ListActionItemsQueryDto extends PageQueryDto {
  @IsOptional()
  @IsIn(ACTION_ITEM_STATUS_FILTERS)
  status?: ActionItemStatusFilter;

  @IsOptional()
  @IsMongoId()
  recording_id?: string;
}
