import type { Citation } from '../../../repositories/voice/schemas/chat.schema';
import type { TranscriptSegment } from '../../../repositories/voice/schemas/transcript.schema';

const QUOTE_MAX_CHARS = 200;
const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;
/** Numbered source markers such as `[3]`. */
const SOURCE_MARKER_REGEX = /\[(\d{1,2})\]/g;
/** Time markers such as `[01:15]` or `[1:01:15]`. */
const TIME_MARKER_REGEX = /\[(?:(\d{1,2}):)?(\d{1,2}):(\d{2})\]/g;

/** A numbered excerpt given to the model as context. */
export interface ContextSource {
  recording_id: string;
  recording_title: string;
  start_time: number;
  text: string;
}

export function toQuote(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > QUOTE_MAX_CHARS
    ? `${flat.slice(0, QUOTE_MAX_CHARS - 1)}…`
    : flat;
}

/** Citations for the `[n]` markers the answer actually used, in order. */
export function citationsFromSourceMarkers(
  answer: string,
  sources: ContextSource[],
): Citation[] {
  const usedIndexes = new Set<number>();
  for (const match of answer.matchAll(SOURCE_MARKER_REGEX)) {
    const index = Number(match[1]) - 1;
    if (index >= 0 && index < sources.length) usedIndexes.add(index);
  }
  return [...usedIndexes].map((index) => {
    const source = sources[index];
    return {
      recording_id: source.recording_id,
      recording_title: source.recording_title,
      start_time: source.start_time,
      quote: toQuote(source.text),
    };
  });
}

/** Citations for the `[mm:ss]` markers of an answer about one recording. */
export function citationsFromTimeMarkers(
  answer: string,
  recording: { id: string; title: string },
  segments: TranscriptSegment[],
): Citation[] {
  const citedSegments = new Map<string, TranscriptSegment>();
  for (const match of answer.matchAll(TIME_MARKER_REGEX)) {
    const [, hours, minutes, seconds] = match;
    const time =
      Number(hours ?? 0) * SECONDS_PER_HOUR +
      Number(minutes) * SECONDS_PER_MINUTE +
      Number(seconds);
    const segment = segmentAt(segments, time);
    if (segment) citedSegments.set(segment.id, segment);
  }
  return [...citedSegments.values()].map((segment) => ({
    recording_id: recording.id,
    recording_title: recording.title,
    start_time: segment.start_time,
    quote: toQuote(segment.text),
  }));
}

/** Last segment starting at or before `time` (markers are floored to seconds). */
function segmentAt(
  segments: TranscriptSegment[],
  time: number,
): TranscriptSegment | undefined {
  let found: TranscriptSegment | undefined;
  for (const segment of segments) {
    if (Math.floor(segment.start_time) > time) break;
    found = segment;
  }
  return found;
}
