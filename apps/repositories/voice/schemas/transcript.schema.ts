import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { voiceSchemaOptions } from '../schema-utils';

export type TranscriptDocument = HydratedDocument<Transcript>;

export interface TranscriptSegment {
  id: string;
  /** Engine label, e.g. "SPEAKER_0". */
  speaker_label: string;
  /** Seconds from the start of the recording. */
  start_time: number;
  end_time: number;
  text: string;
}

@Schema(voiceSchemaOptions('transcripts'))
export class Transcript {
  @Prop({ required: true })
  user_id: string;

  @Prop({ required: true })
  recording_id: string;

  /** Incremented on every re-transcription or edit; old versions are kept. */
  @Prop({ required: true })
  version: number;

  @Prop({ required: true })
  language: string;

  @Prop({ required: true })
  provider: string;

  @Prop({ type: [Object], default: [] })
  segments: TranscriptSegment[];

  /** speaker_label -> display name chosen by the user. */
  @Prop({ type: Object, default: {} })
  speaker_names: Record<string, string>;

  created_at: Date;
  updated_at: Date;
}

export const TranscriptSchema = SchemaFactory.createForClass(Transcript);
TranscriptSchema.index({ recording_id: 1, version: -1 }, { unique: true });
