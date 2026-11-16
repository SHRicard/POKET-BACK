import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';

export type UserDocument = HydratedDocument<User>;

export enum UserRole {
  USER = 'user',
}

export enum AuthProvider {
  LOCAL = 'local',
  GOOGLE = 'google',
}

@Schema({
  collection: 'users',
  timestamps: true,
  versionKey: false,
})
export class User {
  @Prop({ required: true, unique: true, lowercase: true })
  email: string;

  /** bcrypt hash. Google users get a random one they never use. */
  @Prop({ required: false })
  password?: string;

  @Prop({ required: true })
  fullName: string;

  @Prop({ required: false })
  profileImage?: string;

  @Prop({ enum: UserRole, default: UserRole.USER })
  role: UserRole;

  @Prop({ enum: AuthProvider, default: AuthProvider.LOCAL })
  authProvider: AuthProvider;

  /** Profile language: app UI and everything the AI generates. */
  @Prop({ default: 'en' })
  language: string;

  /**
   * True once the user picked a language in the app (first-run modal or settings). Until then the
   * app asks for it; summaries, transcripts and the app UI use `language`.
   */
  @Prop({ default: false })
  languageConfirmed: boolean;

  /**
   * True once the user finished or skipped the app tour; the app shows the tour while it is false
   * and the "show the tour again" setting sets it back to false.
   */
  @Prop({ default: false })
  tourCompleted: boolean;

  @Prop({ default: true })
  isActive: boolean;
}

export const UserSchema = SchemaFactory.createForClass(User);
