import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { voiceSchemaOptions } from '../schema-utils';

export type MindMapDocument = HydratedDocument<MindMap>;

export const MIND_MAP_TYPES = ['tree', 'radial', 'cluster'] as const;
export type MindMapType = (typeof MIND_MAP_TYPES)[number];

export interface MindNode {
  label: string;
  children: MindNode[];
}

@Schema(voiceSchemaOptions('mind_maps'))
export class MindMap {
  @Prop({ required: true })
  user_id: string;

  @Prop({ required: true, unique: true })
  recording_id: string;

  @Prop({ type: String, enum: MIND_MAP_TYPES, default: 'tree' })
  type: MindMapType;

  @Prop({ type: Object, required: true })
  root: MindNode;

  created_at: Date;
  updated_at: Date;
}

export const MindMapSchema = SchemaFactory.createForClass(MindMap);
