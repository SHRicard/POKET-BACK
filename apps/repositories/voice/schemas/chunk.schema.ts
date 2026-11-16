import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { voiceSchemaOptions } from '../schema-utils';

export type ChunkDocument = HydratedDocument<Chunk>;

/** Embedded slice of a transcript used for retrieval (RAG). */
@Schema(voiceSchemaOptions('transcript_chunks', ['embedding']))
export class Chunk {
  @Prop({ required: true, index: true })
  user_id: string;

  @Prop({ required: true, index: true })
  recording_id: string;

  @Prop({ required: true })
  text: string;

  @Prop({ required: true })
  start_time: number;

  @Prop({ required: true })
  end_time: number;

  @Prop({ type: [Number], required: true })
  embedding: number[];

  created_at: Date;
  updated_at: Date;
}

export const ChunkSchema = SchemaFactory.createForClass(Chunk);
