export interface RetryOptions {
  attempts: number;
  baseDelayMs: number;
  shouldRetry: (error: unknown) => boolean;
  sleep?: (ms: number) => Promise<void>;
}

const BACKOFF_FACTOR = 2;

const defaultSleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Runs `task`, retrying with exponential backoff while `shouldRetry` allows it. */
export async function withRetries<T>(
  task: () => Promise<T>,
  options: RetryOptions,
): Promise<T> {
  const sleep = options.sleep ?? defaultSleep;
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await task();
    } catch (error) {
      const isLastAttempt = attempt >= options.attempts;
      if (isLastAttempt || !options.shouldRetry(error)) throw error;
      await sleep(options.baseDelayMs * BACKOFF_FACTOR ** (attempt - 1));
    }
  }
}
