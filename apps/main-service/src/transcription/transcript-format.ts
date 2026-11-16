import type {
  TranscriptDocument,
  TranscriptSegment,
} from '../../../repositories/voice/schemas/transcript.schema';

const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;

export interface ApiTranscript {
  recording_id: string;
  version: number;
  language: string;
  provider: string;
  segments: (TranscriptSegment & { speaker_name?: string })[];
}

/** Shape returned by the API: segments carry the user-chosen speaker name. */
export function toApiTranscript(transcript: TranscriptDocument): ApiTranscript {
  const names = transcript.speaker_names ?? {};
  return {
    recording_id: transcript.recording_id,
    version: transcript.version,
    language: transcript.language,
    provider: transcript.provider,
    segments: transcript.segments.map((segment) => ({
      ...segment,
      speaker_name: names[segment.speaker_label],
    })),
  };
}

/** `75` -> `01:15`, `3675` -> `1:01:15`. */
export function formatTimestamp(totalSeconds: number): string {
  const seconds = Math.floor(totalSeconds);
  const hours = Math.floor(seconds / SECONDS_PER_HOUR);
  const minutes = Math.floor((seconds % SECONDS_PER_HOUR) / SECONDS_PER_MINUTE);
  const pad = (value: number) => String(value).padStart(2, '0');
  const tail = `${pad(minutes)}:${pad(seconds % SECONDS_PER_MINUTE)}`;
  return hours > 0 ? `${hours}:${tail}` : tail;
}

export function speakerDisplayName(
  segment: TranscriptSegment,
  speakerNames: Record<string, string> = {},
): string {
  return speakerNames[segment.speaker_label] ?? segment.speaker_label;
}

/** One line per segment, e.g. `[01:15] Ana: Good morning`. Used in prompts. */
export function formatSegmentsForPrompt(
  segments: TranscriptSegment[],
  speakerNames: Record<string, string> = {},
): string {
  return segments
    .map(
      (segment) =>
        `[${formatTimestamp(segment.start_time)}] ${speakerDisplayName(segment, speakerNames)}: ${segment.text}`,
    )
    .join('\n');
}

export function plainText(segments: TranscriptSegment[]): string {
  return segments.map((segment) => segment.text).join(' ');
}
