/** Longest quote kept per task (the model is asked for a short excerpt). */
export const SOURCE_QUOTE_MAX_CHARS = 280;

const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;

/** Where a detected task comes from in the transcript. */
export interface ActionItemContext {
  mentioned_by?: string;
  source_start_sec?: number;
  source_quote?: string;
}

/**
 * `"03:21"` / `"1:03:21"` (the `[time]` marks of the transcript prompt) -> seconds.
 * Anything else is ignored, because the model may answer with free text.
 */
export function parseTimestamp(
  value: string | null | undefined,
): number | undefined {
  const match = /^\s*(?:(\d+):)?(\d{1,2}):(\d{2})\s*$/.exec(value ?? '');
  if (!match) return undefined;
  const [, hours, minutes, seconds] = match;
  if (Number(seconds) >= SECONDS_PER_MINUTE) return undefined;
  return (
    Number(hours ?? 0) * SECONDS_PER_HOUR +
    Number(minutes) * SECONDS_PER_MINUTE +
    Number(seconds)
  );
}

function cleanText(
  value: string | null | undefined,
  maxChars: number,
): string | undefined {
  const text = value?.trim().replace(/\s+/g, ' ');
  if (!text) return undefined;
  return text.length > maxChars
    ? `${text.slice(0, maxChars - 1).trimEnd()}…`
    : text;
}

/** Normalizes the context the model returned for a task; empty fields are dropped. */
export function toActionItemContext(item: {
  mentioned_by?: string | null;
  source_time?: string | null;
  source_quote?: string | null;
}): ActionItemContext {
  const context: ActionItemContext = {};
  const mentionedBy = cleanText(item.mentioned_by, SOURCE_QUOTE_MAX_CHARS);
  const startSec = parseTimestamp(item.source_time);
  const quote = cleanText(item.source_quote, SOURCE_QUOTE_MAX_CHARS);
  if (mentionedBy) context.mentioned_by = mentionedBy;
  if (startSec !== undefined) context.source_start_sec = startSec;
  if (quote) context.source_quote = quote;
  return context;
}
