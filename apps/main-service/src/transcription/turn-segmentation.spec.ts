import {
  allocateTurnTimes,
  buildSpeakerTurnsUserPrompt,
  turnsPreserveText,
} from './turn-segmentation';

const ORIGINAL = 'Hola, ¿cómo estás? Muy bien, gracias. ¿Empezamos?';

describe('turnsPreserveText', () => {
  it('accepts a faithful split regardless of spacing and punctuation', () => {
    expect(
      turnsPreserveText(ORIGINAL, [
        { speaker: 'SPEAKER_0', text: 'Hola, ¿cómo estás?' },
        { speaker: 'SPEAKER_1', text: 'Muy bien gracias.  ¿Empezamos?' },
      ]),
    ).toBe(true);
  });

  it.each([
    ['dropped words', [{ speaker: 'SPEAKER_0', text: 'Hola, ¿cómo estás?' }]],
    [
      'changed words',
      [{ speaker: 'SPEAKER_0', text: ORIGINAL.replace('gracias', 'thanks') }],
    ],
    ['invalid label', [{ speaker: 'Ana', text: ORIGINAL }]],
    [
      'empty turn',
      [
        { speaker: 'SPEAKER_0', text: ORIGINAL },
        { speaker: 'SPEAKER_1', text: '  ' },
      ],
    ],
    ['no turns', []],
  ])('rejects a split with %s', (_reason, turns) => {
    expect(turnsPreserveText(ORIGINAL, turns)).toBe(false);
  });
});

describe('allocateTurnTimes', () => {
  it('spreads the chunk duration proportionally to the text length', () => {
    const segments = allocateTurnTimes(
      [
        { speaker: 'SPEAKER_0', text: 'a'.repeat(30) },
        { speaker: 'SPEAKER_1', text: 'b'.repeat(10) },
      ],
      120,
    );

    expect(segments.map((s) => [s.speaker, s.start, s.end])).toEqual([
      ['SPEAKER_0', 0, 90],
      ['SPEAKER_1', 90, 120],
    ]);
  });
});

describe('buildSpeakerTurnsUserPrompt', () => {
  it('includes previous turns as context when there are any', () => {
    const prompt = buildSpeakerTurnsUserPrompt('Next words', [
      { speaker: 'SPEAKER_1', text: 'Earlier words' },
    ]);

    expect(prompt).toContain('SPEAKER_1: Earlier words');
    expect(prompt).toContain('EXCERPT TO SPLIT:\nNext words');
  });
});
