import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { AccessDocument, AccessEntity } from './access.schema';

@Injectable()
export class AccessGateway {
  constructor(
    @InjectModel(AccessEntity.name)
    private accessModel: Model<AccessDocument>,
  ) {}

  async findByUserId(userId: string): Promise<AccessDocument | null> {
    if (!Types.ObjectId.isValid(userId)) return null;
    return this.accessModel
      .findOne({ userId: new Types.ObjectId(userId) })
      .exec();
  }

  /** Stores the user's token pair, creating the record on first login. */
  async upsertTokens(
    userId: string,
    tokens: { accessToken: string; refreshToken: string },
  ): Promise<void> {
    if (!Types.ObjectId.isValid(userId)) return;
    await this.accessModel
      .updateOne({ userId: new Types.ObjectId(userId) }, tokens, {
        upsert: true,
      })
      .exec();
  }
}
