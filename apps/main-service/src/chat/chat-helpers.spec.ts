import type { TranscriptSegment } from '../../../repositories/voice/schemas/transcript.schema';
import {
  citationsFromSourceMarkers,
  citationsFromTimeMarkers,
  toQuote,
} from './citations';
import { buildChunks, cosineSimilarity } from './retrieval.service';

const segments: TranscriptSegment[] = [
  {
    id: 's1',
    speaker_label: 'SPEAKER_0',
    start_time: 0,
    end_time: 14.2,
    text: 'Good morning everyone',
  },
  {
    id: 's2',
    speaker_label: 'SPEAKER_1',
    start_time: 75.4,
    end_time: 90,
    text: 'We ship on the 22nd',
  },
  {
    id: 's3',
    speaker_label: 'SPEAKER_0',
    start_time: 3700,
    end_time: 3710,
    text: 'See you next week',
  },
];

describe('citationsFromSourceMarkers', () => {
  const sources = [
    {
      recording_id: 'r1',
      recording_title: 'Sync',
      start_time: 10,
      text: 'first excerpt',
    },
    {
      recording_id: 'r2',
      recording_title: 'Class',
      start_time: 20,
      text: 'second excerpt',
    },
  ];

  it('returns only the sources the answer cites, once each', () => {
    const citations = citationsFromSourceMarkers(
      'Yes [2]. Also [2] and [9].',
      sources,
    );

    expect(citations).toEqual([
      {
        recording_id: 'r2',
        recording_title: 'Class',
        start_time: 20,
        quote: 'second excerpt',
      },
    ]);
  });

  it('returns nothing when the answer has no markers', () => {
    expect(citationsFromSourceMarkers('No idea.', sources)).toEqual([]);
  });
});

describe('citationsFromTimeMarkers', () => {
  const recording = { id: 'r1', title: 'Sync' };

  it('maps mm:ss and h:mm:ss markers to the segment at that time', () => {
    const citations = citationsFromTimeMarkers(
      'Decided at [01:15], closed at [1:01:40].',
      recording,
      segments,
    );

    expect(citations.map((c) => c.start_time)).toEqual([75.4, 3700]);
    expect(citations[0].quote).toBe('We ship on the 22nd');
  });
});

describe('toQuote', () => {
  it('flattens whitespace and truncates long text', () => {
    expect(toQuote('a\n  b')).toBe('a b');
    expect(toQuote('x'.repeat(500)).length).toBe(200);
  });
});

describe('buildChunks', () => {
  it('groups consecutive segments and keeps time bounds', () => {
    const chunks = buildChunks(segments, { SPEAKER_0: 'Ana' });

    expect(chunks).toHaveLength(1);
    expect(chunks[0].start_time).toBe(0);
    expect(chunks[0].end_time).toBe(3710);
    expect(chunks[0].text).toContain('Ana: Good morning everyone');
    expect(chunks[0].text).toContain('SPEAKER_1: We ship on the 22nd');
  });

  it('starts a new chunk when the size limit is reached', () => {
    const long = Array.from({ length: 5 }, (_, i) => ({
      id: `s${i}`,
      speaker_label: 'SPEAKER_0',
      start_time: i * 10,
      end_time: i * 10 + 9,
      text: 'word '.repeat(150),
    }));

    const chunks = buildChunks(long);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks[1].start_time).toBeGreaterThan(chunks[0].start_time);
  });
});

describe('cosineSimilarity', () => {
  it('is 1 for parallel vectors, 0 for orthogonal or empty ones', () => {
    expect(cosineSimilarity([1, 2], [2, 4])).toBeCloseTo(1);
    expect(cosineSimilarity([1, 0], [0, 1])).toBe(0);
    expect(cosineSimilarity([0, 0], [1, 1])).toBe(0);
  });
});
