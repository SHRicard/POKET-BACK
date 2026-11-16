import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { voiceSchemaOptions } from '../schema-utils';

export type UserSettingsDocument = HydratedDocument<UserSettings>;

export const AUTO_LANGUAGE = 'auto';
export const DEFAULT_TEMPLATE_ID = 'general_summary';

@Schema(voiceSchemaOptions('user_settings', ['id', 'created_at', 'updated_at']))
export class UserSettings {
  @Prop({ required: true, unique: true })
  user_id: string;

  @Prop({ default: AUTO_LANGUAGE })
  transcription_language: string;

  @Prop({ default: AUTO_LANGUAGE })
  summary_language: string;

  @Prop({ default: DEFAULT_TEMPLATE_ID })
  default_template_id: string;

  @Prop({ default: true })
  auto_upload: boolean;

  /** When enabled the app must not sync device files. */
  @Prop({ default: false })
  privacy_mode: boolean;

  /**
   * What happens to a device file once it is safely in the cloud: true deletes it from the
   * device, false keeps a copy there. Null until the user answers the one-time question.
   */
  @Prop({ type: Boolean, default: null })
  delete_after_sync: boolean | null;
}

export const UserSettingsSchema = SchemaFactory.createForClass(UserSettings);
