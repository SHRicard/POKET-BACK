import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, QueryFilter, Types } from 'mongoose';
import {
  ActionItem,
  ActionItemDocument,
} from '../../../repositories/voice/schemas/action-item.schema';
import { notFound } from '../common/errors/api-errors';
import { Page, paginateByDate } from '../common/pagination/cursor-pagination';
import { RecordingAccessService } from '../recordings/recording-access.service';
import {
  CreateActionItemDto,
  ListActionItemsQueryDto,
  UpdateActionItemDto,
} from './dto/action-item.dto';
import { toActionItemContext } from './detected-context';

/** A task detected by the summarizer. */
export interface DetectedActionItem {
  text: string;
  due_date_time: string | null;
  assignee: string | null;
  /** Speaker who mentioned it, as written in the transcript. */
  mentioned_by: string | null;
  /** `[time]` mark of the transcript line ("03:21"). */
  source_time: string | null;
  /** Short verbatim excerpt of that line. */
  source_quote: string | null;
}

@Injectable()
export class ActionItemsService {
  constructor(
    @InjectModel(ActionItem.name)
    private readonly actionItems: Model<ActionItem>,
    private readonly access: RecordingAccessService,
  ) {}

  list(
    userId: string,
    query: ListActionItemsQueryDto,
  ): Promise<Page<ActionItemDocument>> {
    const filter: Record<string, unknown> = { user_id: userId };
    if (query.status) filter.is_completed = query.status === 'done';
    if (query.recording_id) filter.recording_id = query.recording_id;
    return paginateByDate(
      this.actionItems,
      filter as QueryFilter<ActionItem>,
      'created_at',
      query,
    );
  }

  listOpen(userId: string, limit: number): Promise<ActionItemDocument[]> {
    return this.actionItems
      .find({ user_id: userId, is_completed: false })
      .sort({ created_at: -1 })
      .limit(limit)
      .exec();
  }

  async create(userId: string, dto: CreateActionItemDto) {
    if (dto.recording_id) await this.access.findOwned(userId, dto.recording_id);
    const item = await this.actionItems.create({
      user_id: userId,
      recording_id: dto.recording_id,
      text: dto.text.trim(),
      due_date_time: dto.due_date_time
        ? new Date(dto.due_date_time)
        : undefined,
      origin: 'manual',
    });
    return { ...item.toJSON(), client_temp_id: dto.client_temp_id };
  }

  async update(
    userId: string,
    id: string,
    dto: UpdateActionItemDto,
  ): Promise<ActionItemDocument> {
    const item = await this.findOwned(userId, id);
    if (dto.text !== undefined) item.text = dto.text.trim();
    if (dto.is_completed !== undefined) item.is_completed = dto.is_completed;
    if (dto.due_date_time !== undefined) {
      item.due_date_time = dto.due_date_time
        ? new Date(dto.due_date_time)
        : undefined;
    }
    return item.save();
  }

  async remove(userId: string, id: string): Promise<void> {
    const item = await this.findOwned(userId, id);
    await item.deleteOne();
  }

  /**
   * Stores tasks detected in a summary, skipping the ones the recording
   * already has so regenerating a summary never duplicates tasks. Existing
   * detected tasks without context (older summaries) get it filled in.
   */
  async addDetected(
    userId: string,
    recordingId: string,
    detected: DetectedActionItem[],
  ): Promise<number> {
    const existing = await this.actionItems
      .find({ user_id: userId, recording_id: recordingId })
      .select('text origin mentioned_by source_start_sec source_quote')
      .exec();
    const existingByKey = new Map(
      existing.map((item) => [normalize(item.text), item]),
    );
    const seen = new Set(existingByKey.keys());

    const backfills = detected.flatMap((item) => {
      const match = existingByKey.get(normalize(item.text));
      const hasContext =
        match?.mentioned_by !== undefined ||
        match?.source_start_sec !== undefined ||
        match?.source_quote !== undefined;
      if (!match || match.origin !== 'summary' || hasContext) return [];
      const context = toActionItemContext(item);
      if (Object.keys(context).length === 0) return [];
      return [
        {
          updateOne: { filter: { _id: match._id }, update: { $set: context } },
        },
      ];
    });
    if (backfills.length > 0) await this.actionItems.bulkWrite(backfills);

    const fresh = detected.filter((item) => {
      const key = normalize(item.text);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    if (fresh.length === 0) return 0;

    await this.actionItems.insertMany(
      fresh.map((item) => ({
        user_id: userId,
        recording_id: recordingId,
        text: item.text.trim(),
        due_date_time: parseDate(item.due_date_time),
        assignee: item.assignee ?? undefined,
        ...toActionItemContext(item),
        origin: 'summary',
      })),
    );
    return fresh.length;
  }

  private async findOwned(
    userId: string,
    id: string,
  ): Promise<ActionItemDocument> {
    const item = Types.ObjectId.isValid(id)
      ? await this.actionItems.findOne({ _id: id, user_id: userId }).exec()
      : null;
    if (!item) throw notFound('action_item_not_found', 'Action item not found');
    return item;
  }
}

function normalize(text: string): string {
  return text.trim().toLowerCase().replace(/\s+/g, ' ');
}

/** The model may return free text; only keep values that are real dates. */
function parseDate(value: string | null): Date | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}
