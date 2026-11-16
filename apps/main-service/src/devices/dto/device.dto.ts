import {
  IsIn,
  IsObject,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import { DEVICE_KINDS } from '../../../../repositories/voice/schemas/device.schema';
import type { DeviceKind } from '../../../../repositories/voice/schemas/device.schema';

const NAME_MAX_LENGTH = 80;
const HARDWARE_ID_MAX_LENGTH = 120;
const VERSION_MAX_LENGTH = 40;

export class CreateDeviceDto {
  @IsIn(DEVICE_KINDS)
  kind: DeviceKind;

  @IsString()
  @MinLength(1)
  @MaxLength(NAME_MAX_LENGTH)
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(NAME_MAX_LENGTH)
  model?: string;

  @IsString()
  @MinLength(1)
  @MaxLength(HARDWARE_ID_MAX_LENGTH)
  hardware_id: string;

  @IsOptional()
  @IsString()
  @MaxLength(VERSION_MAX_LENGTH)
  firmware_version?: string;
}

export class UpdateDeviceDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(NAME_MAX_LENGTH)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(VERSION_MAX_LENGTH)
  firmware_version?: string;

  @IsOptional()
  @IsObject()
  settings?: Record<string, unknown>;
}

export class DeviceFilesQueryDto {
  /** Day folder on the device, e.g. "2026-11-14". */
  @IsOptional()
  @IsString()
  @MaxLength(HARDWARE_ID_MAX_LENGTH)
  folder?: string;
}
