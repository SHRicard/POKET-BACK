import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { voiceSchemaOptions } from '../schema-utils';

export type ActionItemDocument = HydratedDocument<ActionItem>;

export const ACTION_ITEM_ORIGINS = ['summary', 'manual'] as const;
export type ActionItemOrigin = (typeof ACTION_ITEM_ORIGINS)[number];

@Schema(voiceSchemaOptions('action_items'))
export class ActionItem {
  @Prop({ required: true })
  user_id: string;

  @Prop()
  recording_id?: string;

  @Prop({ required: true })
  text: string;

  @Prop({ default: false })
  is_completed: boolean;

  @Prop({ type: Date })
  due_date_time?: Date;

  @Prop()
  assignee?: string;

  /** Who mentioned the task in the recording (speaker name or label as in the transcript). */
  @Prop()
  mentioned_by?: string;

  /** Second of the recording where the task is mentioned. */
  @Prop()
  source_start_sec?: number;

  /** Short verbatim excerpt of the transcript where the task comes from. */
  @Prop()
  source_quote?: string;

  @Prop({ type: String, enum: ACTION_ITEM_ORIGINS, default: 'manual' })
  origin: ActionItemOrigin;

  created_at: Date;
  updated_at: Date;
}

export const ActionItemSchema = SchemaFactory.createForClass(ActionItem);
ActionItemSchema.index({ user_id: 1, is_completed: 1, created_at: -1 });
ActionItemSchema.index({ recording_id: 1 });
