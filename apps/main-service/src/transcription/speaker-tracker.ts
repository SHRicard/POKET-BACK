import type { KnownSpeaker, SttSegment } from '../ai/ai.types';

const SPEAKER_LABEL_PREFIX = 'SPEAKER_';
/** The STT provider requires reference clips of 2–10 seconds. */
export const MIN_REFERENCE_CLIP_SEC = 2;
export const MAX_REFERENCE_CLIP_SEC = 8;

export interface ReferenceClipPlan {
  label: string;
  /** Seconds from the start of the chunk. */
  startSec: number;
  durationSec: number;
}

/**
 * Keeps speaker labels consistent across the chunks of a long recording.
 *
 * Diarization labels are only meaningful inside one request ("A" in chunk 1
 * is unrelated to "A" in chunk 2). The tracker assigns global labels
 * (`SPEAKER_0`, ...) and plans short reference clips so later chunks can
 * recognize speakers already heard.
 */
export class SpeakerTracker {
  private readonly labels: string[] = [];
  private readonly referenceClips = new Map<string, string>();

  /** @param maxReferences reference speakers accepted by the provider (0 = no diarization). */
  constructor(private readonly maxReferences: number) {}

  /** Speakers to pass as known references for the next chunk. */
  references(): KnownSpeaker[] {
    return [...this.referenceClips].map(([name, clipPath]) => ({
      name,
      clipPath,
    }));
  }

  /**
   * Returns the function translating one chunk's provider labels to global
   * labels. Call once per chunk: provider labels are scoped to it.
   */
  labelResolverForChunk(): (providerLabel: string) => string {
    if (this.maxReferences === 0) {
      // Without diarization the provider label is already stable.
      return (providerLabel) => providerLabel;
    }
    const chunkLabels = new Map<string, string>();
    return (providerLabel) => {
      if (this.referenceClips.has(providerLabel)) return providerLabel;
      const known = chunkLabels.get(providerLabel);
      if (known) return known;
      const label = `${SPEAKER_LABEL_PREFIX}${this.labels.length}`;
      this.labels.push(label);
      chunkLabels.set(providerLabel, label);
      return label;
    };
  }

  /**
   * Chooses, for speakers still lacking a reference, the best segment of the
   * chunk to cut a clip from. `segments` must already use global labels and
   * chunk-relative times.
   */
  planReferenceClips(segments: SttSegment[]): ReferenceClipPlan[] {
    const freeSlots = this.maxReferences - this.referenceClips.size;
    if (freeSlots <= 0) return [];

    const longestBySpeaker = new Map<string, SttSegment>();
    for (const segment of segments) {
      if (this.referenceClips.has(segment.speaker)) continue;
      const current = longestBySpeaker.get(segment.speaker);
      if (!current || duration(segment) > duration(current)) {
        longestBySpeaker.set(segment.speaker, segment);
      }
    }

    return [...longestBySpeaker.values()]
      .filter((segment) => duration(segment) >= MIN_REFERENCE_CLIP_SEC)
      .slice(0, freeSlots)
      .map((segment) => ({
        label: segment.speaker,
        startSec: segment.start,
        durationSec: Math.min(duration(segment), MAX_REFERENCE_CLIP_SEC),
      }));
  }

  registerReferenceClip(label: string, clipPath: string): void {
    this.referenceClips.set(label, clipPath);
  }
}

function duration(segment: SttSegment): number {
  return segment.end - segment.start;
}
