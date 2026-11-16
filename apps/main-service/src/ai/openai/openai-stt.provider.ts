import { Injectable } from '@nestjs/common';
import { createReadStream } from 'fs';
import { readFile } from 'fs/promises';
import type OpenAI from 'openai';
import {
  PIPELINE_ERROR_CODES,
  PipelineError,
  errorMessage,
} from '../../common/errors/pipeline-error';
import type {
  KnownSpeaker,
  SttInput,
  SttProvider,
  SttResult,
  SttSegment,
} from '../ai.types';
import { OpenAiClientService } from './openai-client.service';

const BYTES_PER_MB = 1024 * 1024;
/** Upload limit of the OpenAI transcription endpoint. */
const OPENAI_MAX_FILE_MB = 25;
/** The diarization model accepts at most four reference speakers. */
const OPENAI_MAX_KNOWN_SPEAKERS = 4;
const DIARIZE_MODEL_SUFFIX = '-diarize';
const REFERENCE_CLIP_MIME = 'audio/mpeg';
/** Diarized results are timestamped, so long chunks lose nothing. */
const DIARIZED_CHUNK_SECONDS = 600;
/**
 * Plain-text models return no timestamps: shorter chunks keep the estimated
 * times of each speaker turn close to reality (billing is per minute, so
 * more requests cost the same).
 */
const PLAIN_TEXT_CHUNK_SECONDS = 120;
/** Label used when the configured model cannot separate speakers. */
export const SINGLE_SPEAKER_LABEL = 'SPEAKER_0';

@Injectable()
export class OpenAiSttProvider implements SttProvider {
  readonly maxFileBytes = OPENAI_MAX_FILE_MB * BYTES_PER_MB;

  constructor(private readonly openAi: OpenAiClientService) {}

  get name(): string {
    return `openai:${this.openAi.sttModel}`;
  }

  get maxKnownSpeakers(): number {
    return this.separatesSpeakers ? OPENAI_MAX_KNOWN_SPEAKERS : 0;
  }

  get separatesSpeakers(): boolean {
    return this.openAi.sttModel.endsWith(DIARIZE_MODEL_SUFFIX);
  }

  get chunkSeconds(): number {
    return this.separatesSpeakers
      ? DIARIZED_CHUNK_SECONDS
      : PLAIN_TEXT_CHUNK_SECONDS;
  }

  async transcribe(input: SttInput): Promise<SttResult> {
    const client = this.openAi.client;
    try {
      return this.separatesSpeakers
        ? await this.transcribeWithSpeakers(client, input)
        : await this.transcribePlain(client, input);
    } catch (error) {
      if (error instanceof PipelineError) throw error;
      throw new PipelineError(
        PIPELINE_ERROR_CODES.STT_FAILED,
        `OpenAI transcription failed: ${errorMessage(error)}`,
        { cause: error },
      );
    }
  }

  private async transcribeWithSpeakers(
    client: OpenAI,
    input: SttInput,
  ): Promise<SttResult> {
    const knownSpeakers = (input.knownSpeakers ?? []).slice(
      0,
      OPENAI_MAX_KNOWN_SPEAKERS,
    );
    const references = await Promise.all(knownSpeakers.map(toDataUrl));

    const response = (await client.audio.transcriptions.create({
      file: createReadStream(input.filePath),
      model: this.openAi.sttModel,
      response_format: 'diarized_json',
      chunking_strategy: 'auto',
      ...(input.language ? { language: input.language } : {}),
      ...(knownSpeakers.length > 0
        ? {
            known_speaker_names: knownSpeakers.map((s) => s.name),
            known_speaker_references: references,
          }
        : {}),
    })) as OpenAI.Audio.TranscriptionDiarized;

    const segments: SttSegment[] = response.segments
      .filter((segment) => segment.text.trim().length > 0)
      .map((segment) => ({
        speaker: segment.speaker,
        start: segment.start,
        end: segment.end,
        text: segment.text.trim(),
      }));

    return { language: input.language, segments };
  }

  /** Models without diarization return plain text: one segment per file. */
  private async transcribePlain(
    client: OpenAI,
    input: SttInput,
  ): Promise<SttResult> {
    const response = (await client.audio.transcriptions.create({
      file: createReadStream(input.filePath),
      model: this.openAi.sttModel,
      ...(input.language ? { languages: [input.language] } : {}),
    })) as { text: string; languages?: { code: string }[] };

    const text = response.text.trim();
    const segments: SttSegment[] = text
      ? [
          {
            speaker: SINGLE_SPEAKER_LABEL,
            start: 0,
            end: input.durationSec,
            text,
          },
        ]
      : [];

    return {
      language: response.languages?.[0]?.code ?? input.language,
      segments,
    };
  }
}

async function toDataUrl(speaker: KnownSpeaker): Promise<string> {
  const clip = await readFile(speaker.clipPath);
  return `data:${REFERENCE_CLIP_MIME};base64,${clip.toString('base64')}`;
}
