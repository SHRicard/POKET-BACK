import { PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateNested,
} from 'class-validator';

const NAME_MAX_LENGTH = 80;
const DESCRIPTION_MAX_LENGTH = 300;
const SECTION_TITLE_MAX_LENGTH = 80;
const SECTION_INSTRUCTIONS_MAX_LENGTH = 1000;
const MAX_SECTIONS = 12;

export class TemplateSectionDto {
  @IsString()
  @MinLength(1)
  @MaxLength(SECTION_TITLE_MAX_LENGTH)
  title: string;

  @IsString()
  @MinLength(1)
  @MaxLength(SECTION_INSTRUCTIONS_MAX_LENGTH)
  instructions: string;
}

export class CreateTemplateDto {
  @IsString()
  @MinLength(1)
  @MaxLength(NAME_MAX_LENGTH)
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(DESCRIPTION_MAX_LENGTH)
  description?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_SECTIONS)
  @ValidateNested({ each: true })
  @Type(() => TemplateSectionDto)
  sections: TemplateSectionDto[];
}

export class UpdateTemplateDto extends PartialType(CreateTemplateDto) {}
