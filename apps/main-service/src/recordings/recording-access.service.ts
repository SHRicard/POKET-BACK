import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import {
  Recording,
  RecordingDocument,
} from '../../../repositories/voice/schemas/recording.schema';
import { notFound } from '../common/errors/api-errors';

export interface FindOwnedOptions {
  /** `true` looks only in the recycle bin, `false` (default) only outside it. */
  inTrash?: boolean;
}

/**
 * Single place that enforces "a user only reaches their own recordings".
 * Every feature working on a recording resolves it through here.
 */
@Injectable()
export class RecordingAccessService {
  constructor(
    @InjectModel(Recording.name)
    private readonly recordings: Model<Recording>,
  ) {}

  async findOwned(
    userId: string,
    recordingId: string,
    options: FindOwnedOptions = {},
  ): Promise<RecordingDocument> {
    const recording = Types.ObjectId.isValid(recordingId)
      ? await this.recordings
          .findOne({
            _id: recordingId,
            user_id: userId,
            deleted_at: options.inTrash ? { $ne: null } : null,
          })
          .exec()
      : null;

    if (!recording) {
      throw notFound('recording_not_found', 'Recording not found');
    }
    return recording;
  }
}
