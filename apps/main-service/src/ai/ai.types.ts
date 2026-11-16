/** Injection tokens: every AI capability sits behind an interface. */
export const STT_PROVIDER = Symbol('STT_PROVIDER');
export const LLM_PROVIDER = Symbol('LLM_PROVIDER');
export const EMBEDDING_PROVIDER = Symbol('EMBEDDING_PROVIDER');

// ---------- Speech to text ----------

export interface SttSegment {
  /** Provider label, or one of the `knownSpeakers` names when recognized. */
  speaker: string;
  /** Seconds from the start of the submitted file. */
  start: number;
  end: number;
  text: string;
}

export interface KnownSpeaker {
  name: string;
  /** Local path of a 2–10 s reference clip of this speaker. */
  clipPath: string;
}

export interface SttInput {
  filePath: string;
  /** ISO 639-1 code; omit for automatic detection. */
  language?: string;
  /** Total duration of the file, used when the model returns no timestamps. */
  durationSec: number;
  knownSpeakers?: KnownSpeaker[];
}

export interface SttResult {
  /** Detected or requested language (ISO 639-1), `undefined` if unknown. */
  language?: string;
  segments: SttSegment[];
}

export interface SttProvider {
  readonly name: string;
  /** Largest file accepted by a single `transcribe` call. */
  readonly maxFileBytes: number;
  /** Max reference speakers accepted by `knownSpeakers` (0 = unsupported). */
  readonly maxKnownSpeakers: number;
  /**
   * `true` when results carry real speaker labels and timestamps. Otherwise
   * `transcribe` returns one plain-text segment spanning the whole file.
   */
  readonly separatesSpeakers: boolean;
  /** Preferred length of the audio chunks sent to `transcribe`. */
  readonly chunkSeconds: number;
  transcribe(input: SttInput): Promise<SttResult>;
}

// ---------- Text generation ----------

export type LlmTier = 'standard' | 'light';

export interface LlmMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface LlmJsonRequest {
  system: string;
  user: string;
  /** Identifier of the schema (letters, digits, `_`, `-`). */
  schemaName: string;
  /** Strict JSON schema: every property required, no additional properties. */
  schema: Record<string, unknown>;
  /** `light` selects the cheapest model, for simple high-volume tasks. */
  tier?: LlmTier;
  /**
   * `true` for work nobody is waiting on (pipeline jobs): the provider may
   * run it on a cheaper, slower service tier.
   */
  background?: boolean;
}

export interface LlmStreamRequest {
  system: string;
  messages: LlmMessage[];
  signal?: AbortSignal;
}

export interface LlmProvider {
  readonly defaultModel: string;
  completeJson<T>(request: LlmJsonRequest): Promise<T>;
  /** Yields text deltas as they are generated. */
  stream(request: LlmStreamRequest): AsyncIterable<string>;
}

// ---------- Embeddings ----------

export interface EmbeddingProvider {
  readonly model: string;
  embed(texts: string[]): Promise<number[][]>;
}
