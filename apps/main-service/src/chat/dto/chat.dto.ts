import {
  IsIn,
  IsMongoId,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';
import { CHAT_SCOPES } from '../../../../repositories/voice/schemas/chat.schema';
import type { ChatScope } from '../../../../repositories/voice/schemas/chat.schema';

const MESSAGE_MAX_LENGTH = 4000;
export const SUGGESTION_LOCALES = ['es', 'en'] as const;
export type SuggestionLocale = (typeof SUGGESTION_LOCALES)[number];

export class CreateChatSessionDto {
  @IsIn(CHAT_SCOPES)
  scope: ChatScope;

  /** Required when `scope` is "recording". */
  @ValidateIf((dto: CreateChatSessionDto) => dto.scope === 'recording')
  @IsMongoId()
  recording_id?: string;
}

export class ListChatSessionsQueryDto {
  @IsOptional()
  @IsIn(CHAT_SCOPES)
  scope?: ChatScope;

  @IsOptional()
  @IsMongoId()
  recording_id?: string;
}

export class SendChatMessageDto {
  @IsString()
  @MinLength(1)
  @MaxLength(MESSAGE_MAX_LENGTH)
  content: string;
}

export class ChatSuggestionsQueryDto {
  @IsOptional()
  @IsMongoId()
  recording_id?: string;

  @IsOptional()
  @IsIn(SUGGESTION_LOCALES)
  locale?: SuggestionLocale;
}
