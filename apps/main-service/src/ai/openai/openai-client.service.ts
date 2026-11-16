import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import OpenAI from 'openai';
import {
  PIPELINE_ERROR_CODES,
  PipelineError,
} from '../../common/errors/pipeline-error';

export const OPENAI_ENV = {
  API_KEY: 'OPENAI_API_KEY',
  LLM_MODEL: 'OPENAI_MODEL',
  LIGHT_MODEL: 'OPENAI_LIGHT_MODEL',
  BACKGROUND_SERVICE_TIER: 'OPENAI_BACKGROUND_SERVICE_TIER',
  STT_MODEL: 'OPENAI_STT_MODEL',
  EMBEDDING_MODEL: 'OPENAI_EMBEDDING_MODEL',
} as const;

export const OPENAI_DEFAULTS = {
  /** Summaries and chat. */
  LLM_MODEL: 'gpt-6.1-terra',
  /** Simple high-volume tasks: speaker turns, part notes, mind maps. */
  LIGHT_MODEL: 'gpt-6-luna',
  /**
   * Current file-transcription model (plain text, billed per minute). The
   * legacy `gpt-4o-transcribe-diarize` still works until its shutdown on
   * 2027-02-26 and returns acoustic speaker labels and timestamps.
   */
  STT_MODEL: 'gpt-transcribe',
  EMBEDDING_MODEL: 'text-embedding-3-small',
} as const;

/**
 * Lazily builds the OpenAI SDK client so the API can boot (and non-AI routes
 * work) without a key; AI calls then fail with `ai_not_configured`.
 */
@Injectable()
export class OpenAiClientService {
  private cachedClient?: OpenAI;

  constructor(private readonly config: ConfigService) {}

  get client(): OpenAI {
    if (this.cachedClient) return this.cachedClient;

    const apiKey = this.config.get<string>(OPENAI_ENV.API_KEY);
    if (!apiKey) {
      throw new PipelineError(
        PIPELINE_ERROR_CODES.AI_NOT_CONFIGURED,
        `${OPENAI_ENV.API_KEY} is not set`,
      );
    }
    this.cachedClient = new OpenAI({ apiKey });
    return this.cachedClient;
  }

  get llmModel(): string {
    return this.modelFor(OPENAI_ENV.LLM_MODEL, OPENAI_DEFAULTS.LLM_MODEL);
  }

  get lightModel(): string {
    return this.modelFor(OPENAI_ENV.LIGHT_MODEL, OPENAI_DEFAULTS.LIGHT_MODEL);
  }

  /**
   * Service tier for background requests (e.g. `flex`: about half the price,
   * slower). `undefined` keeps the account default.
   */
  get backgroundServiceTier(): string | undefined {
    return (
      this.config.get<string>(OPENAI_ENV.BACKGROUND_SERVICE_TIER) || undefined
    );
  }

  get sttModel(): string {
    return this.modelFor(OPENAI_ENV.STT_MODEL, OPENAI_DEFAULTS.STT_MODEL);
  }

  get embeddingModel(): string {
    return this.modelFor(
      OPENAI_ENV.EMBEDDING_MODEL,
      OPENAI_DEFAULTS.EMBEDDING_MODEL,
    );
  }

  private modelFor(envName: string, fallback: string): string {
    return this.config.get<string>(envName) || fallback;
  }
}
