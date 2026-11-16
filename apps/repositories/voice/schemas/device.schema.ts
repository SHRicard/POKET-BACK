import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';
import { HydratedDocument } from 'mongoose';
import { API_TIMESTAMPS } from '../schema-utils';

export type DeviceDocument = HydratedDocument<Device>;

export const DEVICE_KINDS = [
  'pocket',
  'generic_ble',
  'usb',
  'phone_mic',
  'import',
] as const;
export type DeviceKind = (typeof DEVICE_KINDS)[number];

@Schema({
  collection: 'devices',
  timestamps: API_TIMESTAMPS,
  versionKey: false,
  minimize: false,
  toJSON: {
    versionKey: false,
    transform: (_doc, ret: Record<string, any>) => {
      ret.id = String(ret._id);
      ret.model = ret.device_model;
      delete ret._id;
      delete ret.user_id;
      delete ret.device_model;
      return ret;
    },
  },
})
export class Device {
  @Prop({ required: true, index: true })
  user_id: string;

  @Prop({ type: String, enum: DEVICE_KINDS, required: true })
  kind: DeviceKind;

  @Prop({ required: true })
  name: string;

  /** Exposed as `model` in the API (`model` clashes with Mongoose documents). */
  @Prop()
  device_model?: string;

  /** MAC address or adapter identifier; a device belongs to a single account. */
  @Prop({ required: true, unique: true })
  hardware_id: string;

  @Prop()
  firmware_version?: string;

  @Prop({ type: Date })
  last_seen_at?: Date;

  @Prop({ type: Object, default: {} })
  settings: Record<string, unknown>;

  created_at: Date;
  updated_at: Date;
}

export const DeviceSchema = SchemaFactory.createForClass(Device);
