import { Inject, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, QueryFilter, Types } from 'mongoose';
import { ActionItem } from '../../../repositories/voice/schemas/action-item.schema';
import {
  ChatMessage,
  ChatSession,
} from '../../../repositories/voice/schemas/chat.schema';
import { Chunk } from '../../../repositories/voice/schemas/chunk.schema';
import { MindMap } from '../../../repositories/voice/schemas/mind-map.schema';
import {
  Recording,
  RecordingDocument,
} from '../../../repositories/voice/schemas/recording.schema';
import {
  Summary,
  SummaryDocument,
} from '../../../repositories/voice/schemas/summary.schema';
import { Transcript } from '../../../repositories/voice/schemas/transcript.schema';
import { badRequest, conflict } from '../common/errors/api-errors';
import { Page, paginateByDate } from '../common/pagination/cursor-pagination';
import { PipelineService } from '../pipeline/pipeline.service';
import {
  BYTES_PER_MB,
  STORAGE_PROVIDER,
  UploadTarget,
  UrlContext,
} from '../storage/storage.types';
import type { StorageProvider } from '../storage/storage.types';
import { isSupportedAudioMime, resolveAudioExtension } from './audio-formats';
import {
  CreateRecordingDto,
  ListRecordingsQueryDto,
  UpdateRecordingDto,
} from './dto/recording.dto';
import { RecordingAccessService } from './recording-access.service';
import { toCalendarEvent } from './calendar-event';

const DEFAULT_TITLE = 'New recording';
const STORAGE_KEY_PREFIX = 'recordings';

export interface CreateRecordingResult {
  recording: RecordingDocument;
  upload: UploadTarget | null;
  already_exists: boolean;
}

export interface RecordingDetail {
  recording: RecordingDocument;
  summary: SummaryDocument | null;
  action_items_count: number;
}

@Injectable()
export class RecordingsService {
  constructor(
    @InjectModel(Recording.name) private readonly recordings: Model<Recording>,
    @InjectModel(Summary.name) private readonly summaries: Model<Summary>,
    @InjectModel(Transcript.name)
    private readonly transcripts: Model<Transcript>,
    @InjectModel(ActionItem.name)
    private readonly actionItems: Model<ActionItem>,
    @InjectModel(Chunk.name) private readonly chunks: Model<Chunk>,
    @InjectModel(MindMap.name) private readonly mindMaps: Model<MindMap>,
    @InjectModel(ChatSession.name)
    private readonly chatSessions: Model<ChatSession>,
    @InjectModel(ChatMessage.name)
    private readonly chatMessages: Model<ChatMessage>,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
    private readonly access: RecordingAccessService,
    private readonly pipeline: PipelineService,
  ) {}

  async create(
    userId: string,
    dto: CreateRecordingDto,
    context: UrlContext,
    maxUploadMb: number,
  ): Promise<CreateRecordingResult> {
    this.assertUploadable(dto, maxUploadMb);

    const existing = await this.findDuplicate(userId, dto);
    if (existing) {
      const needsUpload = existing.upload_status !== 'uploaded';
      return {
        recording: existing,
        upload: needsUpload
          ? await this.uploadTargetFor(existing, context)
          : null,
        already_exists: true,
      };
    }

    const id = new Types.ObjectId();
    const extension = resolveAudioExtension(
      dto.mime,
      dto.device_path ?? dto.title,
    );
    const calendarEvent = dto.calendar_event
      ? toCalendarEvent(dto.calendar_event)
      : null;
    const recording = await this.recordings.create({
      _id: id,
      user_id: userId,
      title: dto.title?.trim() || calendarEvent?.title || DEFAULT_TITLE,
      calendar_event: calendarEvent,
      recorded_at: new Date(dto.recorded_at),
      source: {
        device_id: dto.device_id,
        device_kind: dto.device_kind,
        device_path: dto.device_path,
      },
      audio: {
        storage_key: `${STORAGE_KEY_PREFIX}/${userId}/${id.toHexString()}.${extension}`,
        mime: dto.mime,
        size_bytes: dto.size_bytes,
        sha256: dto.sha256?.toLowerCase(),
      },
    });

    return {
      recording,
      upload: await this.uploadTargetFor(recording, context),
      already_exists: false,
    };
  }

  /** Confirms the audio reached storage and starts the processing pipeline. */
  async completeUpload(userId: string, id: string): Promise<RecordingDocument> {
    const recording = await this.access.findOwned(userId, id);
    if (recording.upload_status === 'uploaded') return recording;

    const stored = await this.storage.stat(this.storageKeyOf(recording));
    if (!stored || stored.sizeBytes === 0) {
      throw conflict(
        'upload_missing',
        'The audio file has not been uploaded yet',
      );
    }

    await this.recordings.updateOne(
      { _id: recording._id },
      {
        $set: {
          upload_status: 'uploaded',
          'audio.size_bytes': stored.sizeBytes,
        },
      },
    );
    return this.pipeline.requestTranscription(recording.id);
  }

  list(
    userId: string,
    query: ListRecordingsQueryDto,
  ): Promise<Page<RecordingDocument>> {
    return paginateByDate(
      this.recordings,
      this.buildListFilter(userId, query),
      'recorded_at',
      query,
    );
  }

  listTrash(
    userId: string,
    query: ListRecordingsQueryDto,
  ): Promise<Page<RecordingDocument>> {
    return paginateByDate(
      this.recordings,
      { user_id: userId, deleted_at: { $ne: null } },
      'recorded_at',
      query,
    );
  }

  async getDetail(userId: string, id: string): Promise<RecordingDetail> {
    const recording = await this.access.findOwned(userId, id);
    const [summary, action_items_count] = await Promise.all([
      this.summaries.findOne({ recording_id: id }).sort({ version: -1 }).exec(),
      this.actionItems
        .countDocuments({ user_id: userId, recording_id: id })
        .exec(),
    ]);
    return { recording, summary, action_items_count };
  }

  async getStatus(userId: string, id: string) {
    const recording = await this.access.findOwned(userId, id);
    return {
      upload_status: recording.upload_status,
      transcription_status: recording.transcription_status,
      summarization_status: recording.summarization_status,
      error: recording.error,
    };
  }

  async update(
    userId: string,
    id: string,
    dto: UpdateRecordingDto,
  ): Promise<RecordingDocument> {
    const recording = await this.access.findOwned(userId, id);
    if (dto.title !== undefined) {
      recording.title = dto.title.trim();
      recording.title_edited_by_user = true;
    }
    if (dto.is_favorite !== undefined) recording.is_favorite = dto.is_favorite;
    if (dto.tags !== undefined) recording.tags = normalizeTags(dto.tags);
    if (dto.language !== undefined) recording.language = dto.language;
    if (dto.calendar_event !== undefined)
      this.applyCalendarEvent(recording, dto);
    return recording.save();
  }

  /**
   * Links or unlinks the meeting. Linking also names the recording after it,
   * unless the user already chose a title.
   */
  private applyCalendarEvent(
    recording: RecordingDocument,
    dto: UpdateRecordingDto,
  ): void {
    const event = dto.calendar_event
      ? toCalendarEvent(dto.calendar_event)
      : null;
    recording.calendar_event = event;
    recording.markModified('calendar_event');
    if (event && !recording.title_edited_by_user && dto.title === undefined) {
      recording.title = event.title;
    }
  }

  async moveToTrash(userId: string, id: string): Promise<void> {
    const recording = await this.access.findOwned(userId, id);
    recording.deleted_at = new Date();
    await recording.save();
  }

  async restore(userId: string, id: string): Promise<RecordingDocument> {
    const recording = await this.access.findOwned(userId, id, {
      inTrash: true,
    });
    recording.deleted_at = undefined;
    return recording.save();
  }

  /** Permanent deletion: audio file and every piece of derived data. */
  async purge(userId: string, id: string): Promise<void> {
    const recording = await this.access.findOwned(userId, id, {
      inTrash: true,
    });
    const storageKey = recording.audio?.storage_key;
    if (storageKey) await this.storage.delete(storageKey);

    const byRecording = { recording_id: id };
    const sessions = await this.chatSessions
      .find(byRecording)
      .select('_id')
      .exec();
    await Promise.all([
      this.transcripts.deleteMany(byRecording).exec(),
      this.summaries.deleteMany(byRecording).exec(),
      this.chunks.deleteMany(byRecording).exec(),
      this.mindMaps.deleteMany(byRecording).exec(),
      this.actionItems.deleteMany(byRecording).exec(),
      this.chatSessions.deleteMany(byRecording).exec(),
      this.chatMessages
        .deleteMany({ session_id: { $in: sessions.map((s) => String(s._id)) } })
        .exec(),
    ]);
    await recording.deleteOne();
  }

  async getAudioUrl(
    userId: string,
    id: string,
    context: UrlContext,
  ): Promise<{ url: string }> {
    const recording = await this.access.findOwned(userId, id);
    if (recording.upload_status !== 'uploaded') {
      throw conflict(
        'upload_missing',
        'The audio file has not been uploaded yet',
      );
    }
    const url = await this.storage.createDownloadUrl(
      this.storageKeyOf(recording),
      context,
    );
    return { url };
  }

  // ---------- helpers ----------

  private assertUploadable(dto: CreateRecordingDto, maxUploadMb: number): void {
    if (!isSupportedAudioMime(dto.mime)) {
      throw badRequest(
        'unsupported_audio_format',
        `Unsupported audio type: ${dto.mime}`,
      );
    }
    if (dto.size_bytes > maxUploadMb * BYTES_PER_MB) {
      throw badRequest(
        'file_too_large',
        `Files larger than ${maxUploadMb} MB are not accepted`,
      );
    }
  }

  /** Same device file or same content hash means the same recording. */
  private findDuplicate(
    userId: string,
    dto: CreateRecordingDto,
  ): Promise<RecordingDocument | null> {
    const matchers: QueryFilter<Recording>[] = [];
    if (dto.device_id && dto.device_path) {
      matchers.push({
        'source.device_id': dto.device_id,
        'source.device_path': dto.device_path,
      });
    }
    if (dto.sha256) matchers.push({ 'audio.sha256': dto.sha256.toLowerCase() });
    if (matchers.length === 0) return Promise.resolve(null);

    return this.recordings.findOne({ user_id: userId, $or: matchers }).exec();
  }

  private uploadTargetFor(
    recording: RecordingDocument,
    context: UrlContext,
  ): Promise<UploadTarget> {
    return this.storage.createUploadTarget(
      this.storageKeyOf(recording),
      recording.audio.mime ?? 'application/octet-stream',
      context,
    );
  }

  private storageKeyOf(recording: RecordingDocument): string {
    const key = recording.audio?.storage_key;
    if (!key)
      throw conflict('upload_missing', 'The recording has no audio file');
    return key;
  }

  private buildListFilter(
    userId: string,
    query: ListRecordingsQueryDto,
  ): QueryFilter<Recording> {
    const filter: Record<string, unknown> = {
      user_id: userId,
      deleted_at: null,
    };
    if (query.favorite === 'true') filter.is_favorite = true;
    if (query.tag) filter.tags = query.tag;
    if (query.device_id) filter['source.device_id'] = query.device_id;
    if (query.device_path) filter['source.device_path'] = query.device_path;
    if (query.from || query.to) {
      filter.recorded_at = {
        ...(query.from ? { $gte: new Date(query.from) } : {}),
        ...(query.to ? { $lte: new Date(query.to) } : {}),
      };
    }
    if (query.q?.trim()) {
      const pattern = new RegExp(escapeRegExp(query.q.trim()), 'i');
      filter.$or = [
        { title: pattern },
        { search_text: pattern },
        { tags: pattern },
        { 'calendar_event.attendees': pattern },
      ];
    }
    return filter;
  }
}

function normalizeTags(tags: string[]): string[] {
  const cleaned = tags.map((tag) => tag.trim()).filter((tag) => tag.length > 0);
  return [...new Set(cleaned)];
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
