import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  Device,
  DeviceDocument,
} from '../../../repositories/voice/schemas/device.schema';
import { Recording } from '../../../repositories/voice/schemas/recording.schema';
import { conflict, notFound } from '../common/errors/api-errors';
import { CreateDeviceDto, UpdateDeviceDto } from './dto/device.dto';

const FOLDER_SEPARATOR = '/';

@Injectable()
export class DevicesService {
  constructor(
    @InjectModel(Device.name) private readonly devices: Model<Device>,
    @InjectModel(Recording.name) private readonly recordings: Model<Recording>,
  ) {}

  list(userId: string): Promise<DeviceDocument[]> {
    return this.devices
      .find({ user_id: userId })
      .sort({ created_at: 1 })
      .exec();
  }

  /**
   * Links a recorder to the account. A device can only belong to one account;
   * linking your own device again just refreshes it.
   */
  async link(userId: string, dto: CreateDeviceDto): Promise<DeviceDocument> {
    const existing = await this.devices
      .findOne({ hardware_id: dto.hardware_id })
      .exec();
    if (existing && existing.user_id !== userId) {
      throw conflict(
        'device_already_linked',
        'This device is linked to another account',
      );
    }
    if (existing) {
      existing.set({
        name: dto.name,
        device_model: dto.model ?? existing.device_model,
        firmware_version: dto.firmware_version ?? existing.firmware_version,
        last_seen_at: new Date(),
      });
      return existing.save();
    }
    return this.devices.create({
      user_id: userId,
      kind: dto.kind,
      name: dto.name,
      device_model: dto.model,
      hardware_id: dto.hardware_id,
      firmware_version: dto.firmware_version,
      last_seen_at: new Date(),
    });
  }

  async update(
    userId: string,
    id: string,
    dto: UpdateDeviceDto,
  ): Promise<DeviceDocument> {
    const device = await this.findOwned(userId, id);
    if (dto.name !== undefined) device.name = dto.name;
    if (dto.firmware_version !== undefined) {
      device.firmware_version = dto.firmware_version;
    }
    if (dto.settings !== undefined) {
      device.settings = { ...device.settings, ...dto.settings };
      device.markModified('settings');
    }
    device.last_seen_at = new Date();
    return device.save();
  }

  /** Unlinks the device; its recordings are kept. */
  async unlink(userId: string, id: string): Promise<void> {
    const device = await this.findOwned(userId, id);
    await device.deleteOne();
  }

  /**
   * Device paths whose audio is already safe in the cloud (trash included),
   * so the app neither re-imports them nor keeps them on the device.
   */
  async listUploadedPaths(
    userId: string,
    id: string,
    folder?: string,
  ): Promise<{ paths: string[] }> {
    const device = await this.findOwned(userId, id);
    const uploaded = await this.recordings
      .find({
        user_id: userId,
        'source.device_id': device.id,
        upload_status: 'uploaded',
      })
      .select('source')
      .exec();

    const paths = uploaded
      .map((recording) => recording.source.device_path)
      .filter((path): path is string => !!path)
      .filter(
        (path) => !folder || path.startsWith(`${folder}${FOLDER_SEPARATOR}`),
      );
    return { paths };
  }

  private async findOwned(userId: string, id: string): Promise<DeviceDocument> {
    const device = Types.ObjectId.isValid(id)
      ? await this.devices.findOne({ _id: id, user_id: userId }).exec()
      : null;
    if (!device) throw notFound('device_not_found', 'Device not found');
    return device;
  }
}
