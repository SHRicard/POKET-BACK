import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { EMBEDDING_PROVIDER, LLM_PROVIDER, STT_PROVIDER } from './ai.types';
import { OpenAiClientService } from './openai/openai-client.service';
import { OpenAiEmbeddingProvider } from './openai/openai-embedding.provider';
import { OpenAiLlmProvider } from './openai/openai-llm.provider';
import { OpenAiSttProvider } from './openai/openai-stt.provider';

/**
 * AI capabilities behind provider interfaces. Everything is backed by OpenAI;
 * swapping a vendor only requires binding another class to the token here.
 */
@Module({
  imports: [ConfigModule],
  providers: [
    OpenAiClientService,
    { provide: STT_PROVIDER, useClass: OpenAiSttProvider },
    { provide: LLM_PROVIDER, useClass: OpenAiLlmProvider },
    { provide: EMBEDDING_PROVIDER, useClass: OpenAiEmbeddingProvider },
  ],
  exports: [STT_PROVIDER, LLM_PROVIDER, EMBEDDING_PROVIDER],
})
export class AiModule {}
