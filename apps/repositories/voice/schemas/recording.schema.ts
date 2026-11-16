import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { voiceSchemaOptions } from '../schema-utils';
import type { DeviceKind } from './device.schema';

export type RecordingDocument = HydratedDocument<Recording>;

export const UPLOAD_STATUSES = [
  'pending',
  'uploading',
  'uploaded',
  'failed',
] as const;
export type UploadStatus = (typeof UPLOAD_STATUSES)[number];

export const STEP_STATUSES = [
  'none',
  'queued',
  'processing',
  'completed',
  'failed',
] as const;
export type StepStatus = (typeof STEP_STATUSES)[number];

export type PipelineStep = 'upload' | 'transcription' | 'summarization';

export interface RecordingSource {
  device_id?: string;
  device_kind: DeviceKind;
  device_path?: string;
}

export interface RecordingAudio {
  storage_key?: string;
  mime?: string;
  size_bytes?: number;
  sha256?: string;
}

export interface RecordingError {
  step: PipelineStep;
  code: string;
  message: string;
}

/**
 * Calendar event the recording was made in, matched on the phone (the backend
 * never reads calendars). Gives the title, the attendees and the agenda to the
 * AI steps and to search.
 */
export interface RecordingCalendarEvent {
  title: string;
  starts_at: Date;
  ends_at: Date;
  location: string | null;
  attendees: string[];
  notes: string | null;
}

/** Options chosen by the user for the next pipeline run. */
export interface PipelineOptions {
  language?: string;
  template_id?: string;
  summary_language?: string;
}

@Schema(
  voiceSchemaOptions('recordings', [
    'audio.storage_key',
    'search_text',
    'pipeline_options',
  ]),
)
export class Recording {
  @Prop({ required: true, index: true })
  user_id: string;

  @Prop({ required: true })
  title: string;

  @Prop({ default: false })
  title_edited_by_user: boolean;

  @Prop({ required: true, type: Date })
  recorded_at: Date;

  /** `null` means unknown: the duration is never estimated. */
  @Prop({ type: Number, default: null })
  duration_sec: number | null;

  @Prop({ type: Object, required: true })
  source: RecordingSource;

  @Prop({ type: Object, default: {} })
  audio: RecordingAudio;

  @Prop({ type: String, enum: UPLOAD_STATUSES, default: 'pending' })
  upload_status: UploadStatus;

  @Prop({ type: String, enum: STEP_STATUSES, default: 'none' })
  transcription_status: StepStatus;

  @Prop({ type: String, enum: STEP_STATUSES, default: 'none' })
  summarization_status: StepStatus;

  @Prop({ type: Object })
  error?: RecordingError;

  @Prop({ type: Object, default: null })
  calendar_event: RecordingCalendarEvent | null;

  @Prop({ type: [String], default: [] })
  tags: string[];

  @Prop({ default: false })
  is_favorite: boolean;

  @Prop()
  language?: string;

  /** Soft delete marker (recycle bin). */
  @Prop({ type: Date })
  deleted_at?: Date;

  /** Denormalized transcript + summary text used by `?q=` search. */
  @Prop({ default: '', select: false })
  search_text: string;

  @Prop({ type: Object, select: false })
  pipeline_options?: PipelineOptions;

  created_at: Date;
  updated_at: Date;
}

export const RecordingSchema = SchemaFactory.createForClass(Recording);
RecordingSchema.index({ user_id: 1, recorded_at: -1, _id: -1 });
RecordingSchema.index({
  user_id: 1,
  'source.device_id': 1,
  'source.device_path': 1,
});
RecordingSchema.index({ user_id: 1, 'audio.sha256': 1 });
