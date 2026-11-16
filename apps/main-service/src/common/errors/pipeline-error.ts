export const PIPELINE_ERROR_CODES = {
  FILE_CORRUPTED: 'file_corrupted',
  FILE_TOO_LARGE: 'file_too_large',
  EMPTY_TRANSCRIPT: 'empty_transcript',
  STT_FAILED: 'stt_failed',
  LLM_FAILED: 'llm_failed',
  AI_NOT_CONFIGURED: 'ai_not_configured',
  AUDIO_MISSING: 'audio_missing',
} as const;

export type PipelineErrorCode =
  (typeof PIPELINE_ERROR_CODES)[keyof typeof PIPELINE_ERROR_CODES];

/** Codes that will fail again no matter how many times the job is retried. */
const NON_RETRYABLE_CODES: ReadonlySet<PipelineErrorCode> = new Set([
  PIPELINE_ERROR_CODES.FILE_CORRUPTED,
  PIPELINE_ERROR_CODES.FILE_TOO_LARGE,
  PIPELINE_ERROR_CODES.EMPTY_TRANSCRIPT,
  PIPELINE_ERROR_CODES.AI_NOT_CONFIGURED,
  PIPELINE_ERROR_CODES.AUDIO_MISSING,
]);

/** Failure of a processing step, persisted in `recording.error`. */
export class PipelineError extends Error {
  readonly retryable: boolean;

  constructor(
    readonly code: PipelineErrorCode,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'PipelineError';
    this.retryable = !NON_RETRYABLE_CODES.has(code);
  }
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
