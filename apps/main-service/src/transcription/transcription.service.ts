import { Inject, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { mkdir, mkdtemp, rm, stat } from 'fs/promises';
import { Model } from 'mongoose';
import { tmpdir } from 'os';
import { extname, join } from 'path';
import {
  Recording,
  RecordingDocument,
} from '../../../repositories/voice/schemas/recording.schema';
import {
  Transcript,
  TranscriptDocument,
  TranscriptSegment,
} from '../../../repositories/voice/schemas/transcript.schema';
import { AUTO_LANGUAGE } from '../../../repositories/voice/schemas/user-settings.schema';
import { STT_PROVIDER } from '../ai/ai.types';
import type { SttProvider, SttSegment } from '../ai/ai.types';
import { AudioChunk, AudioToolsService } from '../audio/audio-tools.service';
import { conflict, notFound } from '../common/errors/api-errors';
import {
  PIPELINE_ERROR_CODES,
  PipelineError,
} from '../common/errors/pipeline-error';
import { RecordingAccessService } from '../recordings/recording-access.service';
import { STORAGE_PROVIDER } from '../storage/storage.types';
import type { StorageProvider } from '../storage/storage.types';
import { EditTranscriptDto, RenameSpeakerDto } from './dto/transcription.dto';
import { SpeakerTracker } from './speaker-tracker';
import { TurnSegmenterService } from './turn-segmenter.service';
import { plainText } from './transcript-format';

const WORK_DIR_PREFIX = 'voice-stt-';
const CHUNKS_DIR_NAME = 'chunks';
const UNKNOWN_LANGUAGE = 'und';
const SEGMENT_ID_PREFIX = 's';
const TIME_DECIMALS = 2;
/** Cap of the denormalized text stored for `?q=` search. */
export const SEARCH_TEXT_MAX_CHARS = 200_000;

interface ChunkedTranscription {
  language?: string;
  segments: TranscriptSegment[];
}

@Injectable()
export class TranscriptionService {
  constructor(
    @InjectModel(Recording.name) private readonly recordings: Model<Recording>,
    @InjectModel(Transcript.name)
    private readonly transcripts: Model<Transcript>,
    @Inject(STT_PROVIDER) private readonly stt: SttProvider,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
    private readonly audio: AudioToolsService,
    private readonly turnSegmenter: TurnSegmenterService,
    private readonly access: RecordingAccessService,
  ) {}

  /**
   * Runs speech-to-text for a recording and stores the result as a new
   * transcript version. Long audio is normalized and split first.
   */
  async transcribe(
    recording: RecordingDocument,
    requestedLanguage?: string,
  ): Promise<TranscriptDocument> {
    const storageKey = recording.audio?.storage_key;
    if (!storageKey || !(await this.storage.stat(storageKey))) {
      throw new PipelineError(
        PIPELINE_ERROR_CODES.AUDIO_MISSING,
        'The audio file is not in storage',
      );
    }
    const language =
      requestedLanguage && requestedLanguage !== AUTO_LANGUAGE
        ? requestedLanguage
        : undefined;

    const workDir = await mkdtemp(join(tmpdir(), WORK_DIR_PREFIX));
    try {
      const sourcePath = join(workDir, `source${extname(storageKey)}`);
      await this.storage.downloadToFile(storageKey, sourcePath);

      const chunksDir = join(workDir, CHUNKS_DIR_NAME);
      await mkdir(chunksDir);
      const audio = await this.audio.normalizeAndSplit(
        sourcePath,
        chunksDir,
        this.stt.chunkSeconds,
      );

      const result = await this.transcribeChunks(
        audio.chunks,
        workDir,
        language,
      );
      const transcript = await this.saveNewVersion(recording, {
        language: result.language ?? language ?? UNKNOWN_LANGUAGE,
        segments: result.segments,
      });

      await this.recordings.updateOne(
        { _id: recording._id },
        {
          $set: {
            duration_sec: audio.durationSec,
            language: transcript.language,
            search_text: toSearchText(result.segments),
          },
        },
      );
      return transcript;
    } finally {
      await rm(workDir, { recursive: true, force: true });
    }
  }

  async getLatest(recordingId: string): Promise<TranscriptDocument | null> {
    return this.transcripts
      .findOne({ recording_id: recordingId })
      .sort({ version: -1 })
      .exec();
  }

  async getForUser(
    userId: string,
    recordingId: string,
    version?: number,
  ): Promise<TranscriptDocument> {
    await this.access.findOwned(userId, recordingId);
    const transcript =
      version === undefined
        ? await this.getLatest(recordingId)
        : await this.transcripts
            .findOne({ recording_id: recordingId, version })
            .exec();
    if (!transcript) {
      throw notFound('transcript_not_found', 'Transcript not found');
    }
    return transcript;
  }

  /** Renames a speaker in every segment carrying that label. */
  async renameSpeaker(
    userId: string,
    recordingId: string,
    dto: RenameSpeakerDto,
  ): Promise<TranscriptDocument> {
    const transcript = await this.getForUser(userId, recordingId);
    transcript.speaker_names = {
      ...transcript.speaker_names,
      [dto.speaker_label]: dto.name.trim(),
    };
    transcript.markModified('speaker_names');
    return transcript.save();
  }

  /** Applies text edits as a new transcript version (optimistic locking). */
  async edit(
    userId: string,
    dto: EditTranscriptDto,
  ): Promise<TranscriptDocument> {
    const latest = await this.getForUser(userId, dto.recording_id);
    if (latest.version !== dto.base_version) {
      throw conflict(
        'version_conflict',
        `The transcript is at version ${latest.version}; reload before editing`,
      );
    }
    const textBySegment = new Map(dto.edits.map((e) => [e.segment_id, e.text]));
    const segments = latest.segments.map((segment) => ({
      ...segment,
      text: textBySegment.get(segment.id)?.trim() ?? segment.text,
    }));

    const edited = await this.transcripts.create({
      user_id: userId,
      recording_id: latest.recording_id,
      version: latest.version + 1,
      language: latest.language,
      provider: latest.provider,
      segments,
      speaker_names: latest.speaker_names,
    });
    await this.recordings.updateOne(
      { _id: dto.recording_id },
      { $set: { search_text: toSearchText(segments) } },
    );
    return edited;
  }

  // ---------- helpers ----------

  private async transcribeChunks(
    chunks: AudioChunk[],
    workDir: string,
    language?: string,
  ): Promise<ChunkedTranscription> {
    const speakers = new SpeakerTracker(this.stt.maxKnownSpeakers);
    const segments: TranscriptSegment[] = [];
    let detectedLanguage: string | undefined;

    for (const chunk of chunks) {
      await this.assertChunkFits(chunk);
      const result = await this.stt.transcribe({
        filePath: chunk.path,
        language,
        durationSec: chunk.durationSec,
        knownSpeakers: speakers.references(),
      });
      detectedLanguage ??= result.language;

      const sttSegments = await this.withSpeakerTurns(
        result.segments,
        chunk,
        segments,
      );
      const toGlobalLabel = speakers.labelResolverForChunk();
      const chunkSegments = sttSegments.map((segment) => ({
        ...segment,
        speaker: toGlobalLabel(segment.speaker),
      }));
      await this.captureReferenceClips(speakers, chunk, chunkSegments, workDir);

      for (const segment of chunkSegments) {
        segments.push({
          id: `${SEGMENT_ID_PREFIX}${segments.length + 1}`,
          speaker_label: segment.speaker,
          start_time: roundTime(segment.start + chunk.offsetSec),
          end_time: roundTime(segment.end + chunk.offsetSec),
          text: segment.text,
        });
      }
    }
    return { language: detectedLanguage, segments };
  }

  /**
   * Providers without diarization return the chunk as one block of text;
   * a text model then splits it into (approximate) speaker turns.
   */
  private async withSpeakerTurns(
    sttSegments: SttSegment[],
    chunk: AudioChunk,
    previousSegments: TranscriptSegment[],
  ): Promise<SttSegment[]> {
    if (this.stt.separatesSpeakers || sttSegments.length === 0) {
      return sttSegments;
    }
    const text = sttSegments.map((segment) => segment.text).join(' ');
    const previousTurns = previousSegments.map((segment) => ({
      speaker: segment.speaker_label,
      text: segment.text,
    }));
    return this.turnSegmenter.toSegments(
      text,
      chunk.durationSec,
      previousTurns,
    );
  }

  private async assertChunkFits(chunk: AudioChunk): Promise<void> {
    const { size } = await stat(chunk.path);
    if (size > this.stt.maxFileBytes) {
      throw new PipelineError(
        PIPELINE_ERROR_CODES.FILE_TOO_LARGE,
        'An audio chunk exceeds the transcription provider limit',
      );
    }
  }

  private async captureReferenceClips(
    speakers: SpeakerTracker,
    chunk: AudioChunk,
    chunkSegments: SttSegment[],
    workDir: string,
  ): Promise<void> {
    for (const plan of speakers.planReferenceClips(chunkSegments)) {
      const clipPath = join(workDir, `reference_${plan.label}.mp3`);
      await this.audio.extractClip(
        chunk.path,
        plan.startSec,
        plan.durationSec,
        clipPath,
      );
      speakers.registerReferenceClip(plan.label, clipPath);
    }
  }

  private async saveNewVersion(
    recording: RecordingDocument,
    data: { language: string; segments: TranscriptSegment[] },
  ): Promise<TranscriptDocument> {
    const previous = await this.getLatest(recording.id);
    return this.transcripts.create({
      user_id: recording.user_id,
      recording_id: recording.id,
      version: (previous?.version ?? 0) + 1,
      language: data.language,
      provider: this.stt.name,
      segments: data.segments,
      speaker_names: {},
    });
  }
}

function roundTime(seconds: number): number {
  return Number(seconds.toFixed(TIME_DECIMALS));
}

function toSearchText(segments: TranscriptSegment[]): string {
  return plainText(segments).slice(0, SEARCH_TEXT_MAX_CHARS);
}
