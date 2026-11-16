import type { SttSegment } from '../ai/ai.types';
import { MAX_REFERENCE_CLIP_SEC, SpeakerTracker } from './speaker-tracker';

const segment = (speaker: string, start: number, end: number): SttSegment => ({
  speaker,
  start,
  end,
  text: 'text',
});

describe('SpeakerTracker', () => {
  it('assigns global labels per chunk and keeps them stable inside it', () => {
    const tracker = new SpeakerTracker(4);
    const first = tracker.labelResolverForChunk();

    expect(first('A')).toBe('SPEAKER_0');
    expect(first('B')).toBe('SPEAKER_1');
    expect(first('A')).toBe('SPEAKER_0');
  });

  it('does not reuse provider labels across chunks without a reference', () => {
    const tracker = new SpeakerTracker(4);
    tracker.labelResolverForChunk()('A');

    expect(tracker.labelResolverForChunk()('A')).toBe('SPEAKER_1');
  });

  it('recognizes speakers returned under their reference name', () => {
    const tracker = new SpeakerTracker(4);
    const label = tracker.labelResolverForChunk()('A');
    tracker.registerReferenceClip(label, '/tmp/ref.mp3');

    const next = tracker.labelResolverForChunk();
    expect(next('SPEAKER_0')).toBe('SPEAKER_0');
    expect(next('A')).toBe('SPEAKER_1');
    expect(tracker.references()).toEqual([
      { name: 'SPEAKER_0', clipPath: '/tmp/ref.mp3' },
    ]);
  });

  it('passes provider labels through when diarization is unsupported', () => {
    const tracker = new SpeakerTracker(0);

    expect(tracker.labelResolverForChunk()('SPEAKER_0')).toBe('SPEAKER_0');
    expect(tracker.labelResolverForChunk()('SPEAKER_0')).toBe('SPEAKER_0');
    expect(tracker.planReferenceClips([segment('SPEAKER_0', 0, 30)])).toEqual(
      [],
    );
  });

  it('plans a clip from the longest long-enough segment of each speaker', () => {
    const tracker = new SpeakerTracker(4);
    const plans = tracker.planReferenceClips([
      segment('SPEAKER_0', 0, 3),
      segment('SPEAKER_0', 10, 30),
      segment('SPEAKER_1', 40, 41), // too short to be a reference
    ]);

    expect(plans).toEqual([
      { label: 'SPEAKER_0', startSec: 10, durationSec: MAX_REFERENCE_CLIP_SEC },
    ]);
  });

  it('never plans more clips than the provider accepts', () => {
    const tracker = new SpeakerTracker(1);
    tracker.registerReferenceClip('SPEAKER_0', '/tmp/ref.mp3');

    expect(tracker.planReferenceClips([segment('SPEAKER_1', 0, 5)])).toEqual(
      [],
    );
  });
});
