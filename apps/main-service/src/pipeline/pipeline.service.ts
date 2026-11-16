import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { Model, UpdateQuery } from 'mongoose';
import {
  PipelineOptions,
  PipelineStep,
  Recording,
  RecordingDocument,
  StepStatus,
} from '../../../repositories/voice/schemas/recording.schema';
import { RetrievalService } from '../chat/retrieval.service';
import { conflict, notFound } from '../common/errors/api-errors';
import {
  PIPELINE_ERROR_CODES,
  PipelineError,
  errorMessage,
} from '../common/errors/pipeline-error';
import { SettingsService } from '../settings/settings.service';
import { GoogleDriveService } from '../integrations/google-drive/google-drive.service';
import { IntegrationsService } from '../integrations/integrations.service';
import { OneDriveService } from '../integrations/onedrive/onedrive.service';
import { SummariesService } from '../summaries/summaries.service';
import { TranscriptionService } from '../transcription/transcription.service';
import { JobQueue } from './job-queue';
import { withRetries } from './retry';

const CONCURRENCY_ENV = 'PIPELINE_CONCURRENCY';
const DEFAULT_CONCURRENCY = 2;
const MAX_ATTEMPTS = 3;
const RETRY_BASE_DELAY_MS = 2000;
const ACTIVE_STATUSES: StepStatus[] = ['queued', 'processing'];

const STATUS_FIELD: Record<
  Exclude<PipelineStep, 'upload'>,
  'transcription_status' | 'summarization_status'
> = {
  transcription: 'transcription_status',
  summarization: 'summarization_status',
};

export interface SummaryRequestOptions {
  template_id?: string;
  language?: string;
}

/**
 * Orchestrates the asynchronous processing of a recording:
 * transcribe -> summarize (+ tasks, title) -> index for search/chat.
 * Endpoints answer 202 immediately; clients poll the recording status.
 */
@Injectable()
export class PipelineService implements OnApplicationBootstrap {
  private readonly logger = new Logger(PipelineService.name);
  private readonly queue: JobQueue;

  constructor(
    @InjectModel(Recording.name) private readonly recordings: Model<Recording>,
    private readonly transcription: TranscriptionService,
    private readonly summaries: SummariesService,
    private readonly retrieval: RetrievalService,
    private readonly settings: SettingsService,
    private readonly integrations: IntegrationsService,
    private readonly googleDrive: GoogleDriveService,
    private readonly oneDrive: OneDriveService,
    config: ConfigService,
  ) {
    const concurrency = Number(
      config.get(CONCURRENCY_ENV) ?? DEFAULT_CONCURRENCY,
    );
    this.queue = new JobQueue(concurrency, (key, error) =>
      this.logger.error(`Job ${key} crashed: ${errorMessage(error)}`),
    );
  }

  /** Re-enqueues work interrupted by a restart. */
  async onApplicationBootstrap(): Promise<void> {
    const interrupted = await this.recordings
      .find({
        upload_status: 'uploaded',
        $or: [
          { transcription_status: { $in: ACTIVE_STATUSES } },
          { summarization_status: { $in: ACTIVE_STATUSES } },
        ],
      })
      .select('_id transcription_status')
      .exec();

    for (const recording of interrupted) {
      if (recording.transcription_status === 'completed') {
        this.enqueueSummary(recording.id);
      } else {
        this.enqueueTranscription(recording.id);
      }
    }
    if (interrupted.length > 0) {
      this.logger.log(`Resumed ${interrupted.length} interrupted job(s)`);
    }
  }

  /** Queues transcription; the summary is regenerated right after it. */
  async requestTranscription(
    recordingId: string,
    options: { language?: string } = {},
  ): Promise<RecordingDocument> {
    const recording = await this.updateRecording(recordingId, {
      $set: {
        transcription_status: 'queued',
        summarization_status: 'queued',
        ...(options.language
          ? { 'pipeline_options.language': options.language }
          : {}),
      },
      $unset: { error: '' },
    });
    this.enqueueTranscription(recordingId);
    return recording;
  }

  async requestSummary(
    recordingId: string,
    options: SummaryRequestOptions = {},
  ): Promise<RecordingDocument> {
    const current = await this.recordings.findById(recordingId).exec();
    if (current?.transcription_status !== 'completed') {
      throw conflict(
        'transcript_not_ready',
        'The recording has no completed transcript yet',
      );
    }
    const recording = await this.updateRecording(recordingId, {
      $set: {
        summarization_status: 'queued',
        ...(options.template_id
          ? { 'pipeline_options.template_id': options.template_id }
          : {}),
        ...(options.language
          ? { 'pipeline_options.summary_language': options.language }
          : {}),
      },
      $unset: { error: '' },
    });
    this.enqueueSummary(recordingId);
    return recording;
  }

  // ---------- jobs ----------

  private enqueueTranscription(recordingId: string): void {
    this.queue.enqueue(`transcription:${recordingId}`, () =>
      this.runTranscription(recordingId),
    );
  }

  private enqueueSummary(recordingId: string): void {
    this.queue.enqueue(`summarization:${recordingId}`, () =>
      this.runSummary(recordingId),
    );
  }

  private async runTranscription(recordingId: string): Promise<void> {
    const loaded = await this.loadWithOptions(recordingId);
    if (!loaded) return;
    const { recording, options } = loaded;

    const settings = await this.settings.get(recording.user_id);
    const language = options.language ?? settings.transcription_language;

    const completed = await this.runStep(recordingId, 'transcription', () =>
      this.transcription.transcribe(recording, language),
    );
    if (!completed) {
      // Without a transcript there is nothing to summarize.
      await this.setStatus(recordingId, 'summarization', 'none');
      return;
    }

    await this.indexForRetrieval(recordingId);
    await this.runSummary(recordingId);
  }

  private async runSummary(recordingId: string): Promise<void> {
    const loaded = await this.loadWithOptions(recordingId);
    if (!loaded) return;
    const { recording, options } = loaded;

    const summarized = await this.runStep(recordingId, 'summarization', () =>
      this.summaries.generate(recording, {
        template_id: options.template_id,
        language: options.summary_language,
      }),
    );
    // Exports (Notion, Google Drive, OneDrive) run in the background: they never delay or fail the pipeline.
    if (summarized) {
      void this.integrations.exportAfterSummary(recordingId);
      void this.googleDrive.exportAfterSummary(recordingId);
      void this.oneDrive.exportAfterSummary(recordingId);
    }
  }

  /** Runs one step with retries and keeps its status up to date. */
  private async runStep(
    recordingId: string,
    step: Exclude<PipelineStep, 'upload'>,
    task: () => Promise<unknown>,
  ): Promise<boolean> {
    await this.setStatus(recordingId, step, 'processing');
    try {
      await withRetries(task, {
        attempts: MAX_ATTEMPTS,
        baseDelayMs: RETRY_BASE_DELAY_MS,
        shouldRetry: (error) =>
          !(error instanceof PipelineError) || error.retryable,
      });
      await this.setStatus(recordingId, step, 'completed');
      return true;
    } catch (error) {
      await this.markFailed(recordingId, step, error);
      return false;
    }
  }

  /** Search/chat indexing must never fail the user-visible pipeline. */
  private async indexForRetrieval(recordingId: string): Promise<void> {
    try {
      await this.retrieval.indexRecording(recordingId);
    } catch (error) {
      this.logger.warn(
        `Could not index recording ${recordingId}: ${errorMessage(error)}`,
      );
    }
  }

  // ---------- persistence helpers ----------

  private async loadWithOptions(recordingId: string): Promise<{
    recording: RecordingDocument;
    options: PipelineOptions;
  } | null> {
    const recording = await this.recordings
      .findById(recordingId)
      .select('+pipeline_options')
      .exec();
    if (!recording) {
      this.logger.warn(`Recording ${recordingId} vanished before processing`);
      return null;
    }
    return { recording, options: recording.pipeline_options ?? {} };
  }

  private async updateRecording(
    recordingId: string,
    update: UpdateQuery<Recording>,
  ): Promise<RecordingDocument> {
    const recording = await this.recordings
      .findByIdAndUpdate(recordingId, update, { returnDocument: 'after' })
      .exec();
    if (!recording)
      throw notFound('recording_not_found', 'Recording not found');
    return recording;
  }

  private async setStatus(
    recordingId: string,
    step: Exclude<PipelineStep, 'upload'>,
    status: StepStatus,
  ): Promise<void> {
    await this.recordings
      .updateOne(
        { _id: recordingId },
        { $set: { [STATUS_FIELD[step]]: status } },
      )
      .exec();
  }

  private async markFailed(
    recordingId: string,
    step: Exclude<PipelineStep, 'upload'>,
    error: unknown,
  ): Promise<void> {
    const code =
      error instanceof PipelineError
        ? error.code
        : step === 'transcription'
          ? PIPELINE_ERROR_CODES.STT_FAILED
          : PIPELINE_ERROR_CODES.LLM_FAILED;
    this.logger.error(
      `${step} failed for recording ${recordingId} [${code}]: ${errorMessage(error)}`,
    );
    await this.recordings
      .updateOne(
        { _id: recordingId },
        {
          $set: {
            [STATUS_FIELD[step]]: 'failed',
            error: { step, code, message: errorMessage(error) },
          },
        },
      )
      .exec();
  }
}
