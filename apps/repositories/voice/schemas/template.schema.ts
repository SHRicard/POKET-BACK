import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { voiceSchemaOptions } from '../schema-utils';

export type CustomTemplateDocument = HydratedDocument<CustomTemplate>;

export interface TemplateSection {
  title: string;
  instructions: string;
}

/** User-owned summary template. System templates live in code. */
@Schema(voiceSchemaOptions('custom_templates'))
export class CustomTemplate {
  @Prop({ required: true, index: true })
  user_id: string;

  @Prop({ required: true })
  name: string;

  @Prop()
  description?: string;

  @Prop({ type: [Object], default: [] })
  sections: TemplateSection[];

  created_at: Date;
  updated_at: Date;
}

export const CustomTemplateSchema =
  SchemaFactory.createForClass(CustomTemplate);
