import { Inject, Injectable, Logger } from '@nestjs/common';
import { LLM_PROVIDER } from '../ai/ai.types';
import type { LlmProvider, SttSegment } from '../ai/ai.types';
import {
  PIPELINE_ERROR_CODES,
  PipelineError,
  errorMessage,
} from '../common/errors/pipeline-error';
import {
  FIRST_SPEAKER_LABEL,
  SPEAKER_TURNS_SCHEMA,
  SPEAKER_TURNS_SCHEMA_NAME,
  SPEAKER_TURNS_SYSTEM_PROMPT,
  SpeakerTurn,
  allocateTurnTimes,
  buildSpeakerTurnsUserPrompt,
  turnsPreserveText,
} from './turn-segmentation';

/** Previous turns given to the model so labels stay consistent across chunks. */
const CONTEXT_TURNS = 6;

/**
 * Splits plain transcribed text into speaker turns with a text model, for
 * speech-to-text models that return neither speakers nor timestamps.
 *
 * The split is inferred from the words alone (no voice information), so it
 * is an approximation; the transcript text itself is never altered.
 */
@Injectable()
export class TurnSegmenterService {
  private readonly logger = new Logger(TurnSegmenterService.name);

  constructor(@Inject(LLM_PROVIDER) private readonly llm: LlmProvider) {}

  /**
   * @param text transcript of one audio chunk
   * @param durationSec duration of that chunk
   * @param previousTurns turns already produced for earlier chunks
   * @returns segments with chunk-relative, approximate times
   */
  async toSegments(
    text: string,
    durationSec: number,
    previousTurns: SpeakerTurn[],
  ): Promise<SttSegment[]> {
    const recentTurns = previousTurns.slice(-CONTEXT_TURNS);
    const fallbackSpeaker =
      recentTurns[recentTurns.length - 1]?.speaker ?? FIRST_SPEAKER_LABEL;
    const turns = await this.inferTurns(text, recentTurns, fallbackSpeaker);
    return allocateTurnTimes(turns, durationSec);
  }

  /** Never throws for a bad split: speakers are optional, the text is not. */
  private async inferTurns(
    text: string,
    recentTurns: SpeakerTurn[],
    fallbackSpeaker: string,
  ): Promise<SpeakerTurn[]> {
    const singleTurn = [{ speaker: fallbackSpeaker, text }];
    try {
      const { turns } = await this.llm.completeJson<{ turns: SpeakerTurn[] }>({
        system: SPEAKER_TURNS_SYSTEM_PROMPT,
        user: buildSpeakerTurnsUserPrompt(text, recentTurns),
        schemaName: SPEAKER_TURNS_SCHEMA_NAME,
        schema: SPEAKER_TURNS_SCHEMA,
        tier: 'light',
        background: true,
      });
      if (turnsPreserveText(text, turns)) return turns;
      this.logger.warn(
        'Discarded a speaker split that changed the transcript text',
      );
      return singleTurn;
    } catch (error) {
      const isMisconfiguration =
        error instanceof PipelineError &&
        error.code === PIPELINE_ERROR_CODES.AI_NOT_CONFIGURED;
      if (isMisconfiguration) throw error;
      this.logger.warn(`Speaker split failed: ${errorMessage(error)}`);
      return singleTurn;
    }
  }
}
