import { Injectable } from '@nestjs/common';
import type { ResponseCreateParams } from 'openai/resources/responses/responses';
import {
  PIPELINE_ERROR_CODES,
  PipelineError,
  errorMessage,
} from '../../common/errors/pipeline-error';
import type {
  LlmJsonRequest,
  LlmProvider,
  LlmStreamRequest,
} from '../ai.types';
import { OpenAiClientService } from './openai-client.service';

const TEXT_DELTA_EVENT = 'response.output_text.delta';

/** Text generation through the OpenAI Responses API. */
@Injectable()
export class OpenAiLlmProvider implements LlmProvider {
  constructor(private readonly openAi: OpenAiClientService) {}

  get defaultModel(): string {
    return this.openAi.llmModel;
  }

  async completeJson<T>(request: LlmJsonRequest): Promise<T> {
    const client = this.openAi.client;
    const serviceTier = request.background
      ? this.openAi.backgroundServiceTier
      : undefined;
    let outputText: string;
    try {
      const response = await client.responses.create({
        model:
          request.tier === 'light' ? this.openAi.lightModel : this.defaultModel,
        ...(serviceTier
          ? {
              service_tier: serviceTier as ResponseCreateParams['service_tier'],
            }
          : {}),
        input: [
          { role: 'system', content: request.system },
          { role: 'user', content: request.user },
        ],
        text: {
          format: {
            type: 'json_schema',
            name: request.schemaName,
            schema: request.schema,
            strict: true,
          },
        },
      });
      outputText = response.output_text;
    } catch (error) {
      throw new PipelineError(
        PIPELINE_ERROR_CODES.LLM_FAILED,
        `OpenAI request failed: ${errorMessage(error)}`,
        { cause: error },
      );
    }
    return parseJson<T>(outputText);
  }

  async *stream(request: LlmStreamRequest): AsyncIterable<string> {
    const client = this.openAi.client;
    const events = await client.responses.create(
      {
        model: this.defaultModel,
        input: [
          { role: 'system', content: request.system },
          ...request.messages,
        ],
        stream: true,
      },
      { signal: request.signal },
    );

    for await (const event of events) {
      if (event.type === TEXT_DELTA_EVENT) yield event.delta;
    }
  }
}

function parseJson<T>(text: string): T {
  try {
    return JSON.parse(text) as T;
  } catch (error) {
    throw new PipelineError(
      PIPELINE_ERROR_CODES.LLM_FAILED,
      'The model returned a response that is not valid JSON',
      { cause: error },
    );
  }
}
