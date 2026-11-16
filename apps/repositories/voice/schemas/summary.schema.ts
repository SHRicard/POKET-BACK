import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { voiceSchemaOptions } from '../schema-utils';

export type SummaryDocument = HydratedDocument<Summary>;

@Schema(voiceSchemaOptions('summaries'))
export class Summary {
  @Prop({ required: true })
  user_id: string;

  @Prop({ required: true })
  recording_id: string;

  @Prop({ required: true })
  template_id: string;

  /** Regenerating creates a new version; previous ones are kept. */
  @Prop({ required: true })
  version: number;

  @Prop({ required: true })
  title: string;

  @Prop({ required: true })
  markdown: string;

  @Prop({ type: [String], default: [] })
  key_points: string[];

  @Prop({ required: true })
  model: string;

  @Prop({ required: true })
  language: string;

  created_at: Date;
  updated_at: Date;
}

export const SummarySchema = SchemaFactory.createForClass(Summary);
SummarySchema.index({ recording_id: 1, version: -1 }, { unique: true });
