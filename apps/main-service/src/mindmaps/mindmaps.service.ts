import {
  BadGatewayException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import {
  MindMap,
  MindMapDocument,
  MindMapType,
} from '../../../repositories/voice/schemas/mind-map.schema';
import { LLM_PROVIDER } from '../ai/ai.types';
import type { LlmProvider } from '../ai/ai.types';
import { conflict, notFound } from '../common/errors/api-errors';
import {
  PIPELINE_ERROR_CODES,
  PipelineError,
} from '../common/errors/pipeline-error';
import { RecordingAccessService } from '../recordings/recording-access.service';
import { SettingsService } from '../settings/settings.service';
import { SummariesService } from '../summaries/summaries.service';
import { languageInstruction } from '../summaries/summary-prompt';
import { formatSegmentsForPrompt } from '../transcription/transcript-format';
import { TranscriptionService } from '../transcription/transcription.service';
import {
  MIND_MAP_LIMITS,
  MIND_MAP_SCHEMA,
  MIND_MAP_SCHEMA_NAME,
  normalizeMindMap,
} from './mind-map-tree';

const DEFAULT_MIND_MAP_TYPE: MindMapType = 'tree';
/** Longer transcripts are represented by their summary instead. */
const TRANSCRIPT_MAX_CHARS = 100_000;

@Injectable()
export class MindMapsService {
  constructor(
    @InjectModel(MindMap.name) private readonly mindMaps: Model<MindMap>,
    @Inject(LLM_PROVIDER) private readonly llm: LlmProvider,
    private readonly transcription: TranscriptionService,
    private readonly summaries: SummariesService,
    private readonly settings: SettingsService,
    private readonly access: RecordingAccessService,
  ) {}

  async get(userId: string, recordingId: string): Promise<MindMapDocument> {
    await this.access.findOwned(userId, recordingId);
    const mindMap = await this.mindMaps
      .findOne({ recording_id: recordingId })
      .exec();
    if (!mindMap) throw notFound('mindmap_not_found', 'Mind map not found');
    return mindMap;
  }

  /** Generates (or regenerates) the mind map of a recording. */
  async generate(
    userId: string,
    recordingId: string,
    type: MindMapType = DEFAULT_MIND_MAP_TYPE,
  ): Promise<MindMapDocument> {
    await this.access.findOwned(userId, recordingId);
    const source = await this.buildSource(recordingId);
    const settings = await this.settings.get(userId);

    let raw: unknown;
    try {
      raw = await this.llm.completeJson<unknown>({
        system: buildSystemPrompt(settings.summary_language),
        user: source,
        schemaName: MIND_MAP_SCHEMA_NAME,
        schema: MIND_MAP_SCHEMA,
        tier: 'light',
      });
    } catch (error) {
      throw toHttpError(error);
    }

    let root;
    try {
      root = normalizeMindMap(raw);
    } catch (error) {
      throw toHttpError(error);
    }

    return this.mindMaps
      .findOneAndUpdate(
        { recording_id: recordingId },
        { $set: { user_id: userId, type, root } },
        { upsert: true, returnDocument: 'after' },
      )
      .exec();
  }

  private async buildSource(recordingId: string): Promise<string> {
    const transcript = await this.transcription.getLatest(recordingId);
    if (!transcript || transcript.segments.length === 0) {
      throw conflict(
        'transcript_not_ready',
        'The recording has no transcript yet',
      );
    }
    const transcriptText = formatSegmentsForPrompt(
      transcript.segments,
      transcript.speaker_names,
    );
    if (transcriptText.length <= TRANSCRIPT_MAX_CHARS) {
      return `TRANSCRIPT:\n${transcriptText}`;
    }
    const summary = await this.summaries.getLatest(recordingId);
    return summary
      ? `SUMMARY OF THE RECORDING:\n${summary.markdown}`
      : `TRANSCRIPT (truncated):\n${transcriptText.slice(0, TRANSCRIPT_MAX_CHARS)}`;
  }
}

function buildSystemPrompt(language: string): string {
  return [
    'You build a mind map of a voice recording: central topic -> branches -> leaves.',
    languageInstruction(language),
    `Rules: 3 to ${MIND_MAP_LIMITS.MAX_BRANCHES} main branches; at most ${MIND_MAP_LIMITS.MAX_CHILDREN} children per node; labels of at most ${MIND_MAP_LIMITS.MAX_LABEL_WORDS} words; at most ${MIND_MAP_LIMITS.MAX_NODES} nodes in total.`,
    'Use an empty "children" array for leaves. Only use ideas present in the source.',
    'Return a JSON object with a "root" node.',
  ].join('\n');
}

/** Mind maps are generated inside the request, so AI failures map to HTTP. */
function toHttpError(error: unknown): Error {
  if (!(error instanceof PipelineError)) return error as Error;
  const body = { code: error.code, message: error.message };
  return error.code === PIPELINE_ERROR_CODES.AI_NOT_CONFIGURED
    ? new ServiceUnavailableException(body)
    : new BadGatewayException(body);
}
