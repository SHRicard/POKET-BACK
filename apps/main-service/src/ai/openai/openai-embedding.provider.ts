import { Injectable } from '@nestjs/common';
import {
  PIPELINE_ERROR_CODES,
  PipelineError,
  errorMessage,
} from '../../common/errors/pipeline-error';
import type { EmbeddingProvider } from '../ai.types';
import { OpenAiClientService } from './openai-client.service';

/** Inputs per request; keeps each call well under the API payload limits. */
const EMBEDDING_BATCH_SIZE = 64;

@Injectable()
export class OpenAiEmbeddingProvider implements EmbeddingProvider {
  constructor(private readonly openAi: OpenAiClientService) {}

  get model(): string {
    return this.openAi.embeddingModel;
  }

  async embed(texts: string[]): Promise<number[][]> {
    const client = this.openAi.client;
    const vectors: number[][] = [];
    try {
      for (let i = 0; i < texts.length; i += EMBEDDING_BATCH_SIZE) {
        const batch = texts.slice(i, i + EMBEDDING_BATCH_SIZE);
        const { data } = await client.embeddings.create({
          model: this.model,
          input: batch,
          encoding_format: 'float',
        });
        const ordered = [...data].sort((a, b) => a.index - b.index);
        vectors.push(...ordered.map((item) => item.embedding));
      }
    } catch (error) {
      throw new PipelineError(
        PIPELINE_ERROR_CODES.LLM_FAILED,
        `OpenAI embeddings failed: ${errorMessage(error)}`,
        { cause: error },
      );
    }
    return vectors;
  }
}
