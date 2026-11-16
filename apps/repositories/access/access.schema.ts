import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument, Types } from 'mongoose';

export type AccessDocument = HydratedDocument<AccessEntity>;

/** The current token pair of each user: a refresh token is only valid while it is the stored one. */
@Schema({
  collection: 'access',
  timestamps: true,
  versionKey: false,
})
export class AccessEntity {
  @Prop({ type: Types.ObjectId, ref: 'User', required: true, unique: true })
  userId: Types.ObjectId;

  @Prop()
  refreshToken?: string;

  @Prop()
  accessToken?: string;
}

export const AccessSchema = SchemaFactory.createForClass(AccessEntity);
