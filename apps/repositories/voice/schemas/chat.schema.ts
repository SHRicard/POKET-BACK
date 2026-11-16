import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { voiceSchemaOptions } from '../schema-utils';

export type ChatSessionDocument = HydratedDocument<ChatSession>;
export type ChatMessageDocument = HydratedDocument<ChatMessage>;

export const CHAT_SCOPES = ['recording', 'global'] as const;
export type ChatScope = (typeof CHAT_SCOPES)[number];

export const CHAT_ROLES = ['user', 'assistant'] as const;
export type ChatRole = (typeof CHAT_ROLES)[number];

export interface Citation {
  recording_id: string;
  recording_title: string;
  start_time?: number;
  quote: string;
}

@Schema(voiceSchemaOptions('chat_sessions'))
export class ChatSession {
  @Prop({ required: true })
  user_id: string;

  @Prop({ type: String, enum: CHAT_SCOPES, required: true })
  scope: ChatScope;

  @Prop()
  recording_id?: string;

  @Prop()
  title?: string;

  created_at: Date;
  updated_at: Date;
}

@Schema(voiceSchemaOptions('chat_messages'))
export class ChatMessage {
  @Prop({ required: true })
  user_id: string;

  @Prop({ required: true, index: true })
  session_id: string;

  @Prop({ type: String, enum: CHAT_ROLES, required: true })
  role: ChatRole;

  /** Markdown. */
  @Prop({ required: true })
  content: string;

  @Prop({ type: [Object], default: [] })
  citations: Citation[];

  created_at: Date;
  updated_at: Date;
}

export const ChatSessionSchema = SchemaFactory.createForClass(ChatSession);
ChatSessionSchema.index({ user_id: 1, scope: 1, created_at: -1 });
export const ChatMessageSchema = SchemaFactory.createForClass(ChatMessage);
