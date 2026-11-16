import { createHash } from 'node:crypto';
import {
  BadGatewayException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/**
 * Text to speech with ElevenLabs, used by the app's step-by-step guide to read
 * its bubbles aloud. The key stays on the server (never in the app bundle).
 * https://elevenlabs.io/docs/api-reference/text-to-speech/convert
 */

const ELEVENLABS_URL = 'https://api.elevenlabs.io/v1/text-to-speech';
/** Voice only: 64 kbps sounds the same as 128 at half the size. */
const OUTPUT_FORMAT = 'mp3_44100_64';
/** Multilingual: reads Spanish and English with the same voice. */
const DEFAULT_MODEL_ID = 'eleven_multilingual_v2';
export const SPEECH_LANGUAGES = ['es', 'en'] as const;
export type SpeechLanguage = (typeof SPEECH_LANGUAGES)[number];

/**
 * Premade voice (Sarah) every plan can use: read with it when ElevenLabs refuses the configured
 * voice because of the plan (library voices need a paid plan). The multilingual model reads
 * Spanish with it too.
 */
const FALLBACK_VOICE_ID = 'EXAVITQu4vr4xnSDxMaL';
const HTTP_PAYMENT_REQUIRED = 402;

/** The guide reads the same few texts for everyone: keep them to save credits. */
const CACHE_MAX_ITEMS = 200;

const ENV = {
  apiKey: 'ELEVENLABS_API_KEY',
  voiceIds: {
    es: 'ELEVENLABS_VOICE_ID_ES',
    en: 'ELEVENLABS_VOICE_ID_EN',
  } satisfies Record<SpeechLanguage, string>,
  modelId: 'ELEVENLABS_MODEL_ID',
} as const;

@Injectable()
export class SpeechService {
  private readonly logger = new Logger(SpeechService.name);
  private readonly cache = new Map<string, Buffer>();

  constructor(private readonly config: ConfigService) {}

  /**
   * MP3 audio of `text`, read by the voice of `language`. `isFallback`: read by the premade voice
   * because the plan refused the configured one (not cached, so the real voice is used once allowed).
   */
  async synthesize(
    text: string,
    language: SpeechLanguage,
  ): Promise<{ audio: Buffer; isFallback: boolean }> {
    const apiKey = this.config.get<string>(ENV.apiKey);
    // One voice per app language; a language without a voice is not read aloud.
    const voiceId = this.config.get<string>(ENV.voiceIds[language]);
    if (!apiKey || !voiceId) {
      throw new ServiceUnavailableException({
        code: 'speech_not_configured',
        message: 'Text to speech is not configured',
      });
    }
    const modelId = this.config.get<string>(ENV.modelId) || DEFAULT_MODEL_ID;
    const key = createHash('sha256')
      .update(`${voiceId}\n${modelId}\n${text}`)
      .digest('hex');

    const cached = this.cache.get(key);
    if (cached) return { audio: cached, isFallback: false };

    const request = (voice: string) =>
      fetch(
        `${ELEVENLABS_URL}/${encodeURIComponent(voice)}?output_format=${OUTPUT_FORMAT}`,
        {
          method: 'POST',
          headers: {
            'xi-api-key': apiKey,
            'Content-Type': 'application/json',
            Accept: 'audio/mpeg',
          },
          body: JSON.stringify({ text, model_id: modelId }),
        },
      );

    let response = await request(voiceId);
    let isFallback = false;
    if (
      response.status === HTTP_PAYMENT_REQUIRED &&
      voiceId !== FALLBACK_VOICE_ID
    ) {
      this.logger.warn(
        `Voice ${voiceId} needs a paid ElevenLabs plan: reading with the premade fallback voice`,
      );
      response = await request(FALLBACK_VOICE_ID);
      isFallback = true;
    }
    if (!response.ok) {
      const detail = (await response.text()).slice(0, 300);
      this.logger.warn(`ElevenLabs answered ${response.status}: ${detail}`);
      throw new BadGatewayException({
        code: 'speech_failed',
        message: 'The voice could not be generated',
      });
    }

    const audio = Buffer.from(await response.arrayBuffer());
    if (isFallback) return { audio, isFallback };
    if (this.cache.size >= CACHE_MAX_ITEMS) {
      const oldest = this.cache.keys().next().value;
      if (oldest !== undefined) this.cache.delete(oldest);
    }
    this.cache.set(key, audio);
    return { audio, isFallback };
  }
}
