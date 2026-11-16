import {
  parseTimestamp,
  SOURCE_QUOTE_MAX_CHARS,
  toActionItemContext,
} from './detected-context';

describe('parseTimestamp', () => {
  it('reads the [time] marks of the transcript prompt', () => {
    expect(parseTimestamp('03:21')).toBe(201);
    expect(parseTimestamp('1:03:21')).toBe(3801);
    expect(parseTimestamp(' 00:05 ')).toBe(5);
  });

  it('ignores free text and invalid values', () => {
    expect(parseTimestamp(null)).toBeUndefined();
    expect(parseTimestamp('at the end')).toBeUndefined();
    expect(parseTimestamp('03:75')).toBeUndefined();
  });
});

describe('toActionItemContext', () => {
  it('keeps who said it, when and the quote', () => {
    expect(
      toActionItemContext({
        mentioned_by: ' Ana ',
        source_time: '01:15',
        source_quote: 'I will  send the report tomorrow',
      }),
    ).toEqual({
      mentioned_by: 'Ana',
      source_start_sec: 75,
      source_quote: 'I will send the report tomorrow',
    });
  });

  it('drops empty fields and truncates long quotes', () => {
    const context = toActionItemContext({
      mentioned_by: null,
      source_time: null,
      source_quote: 'x'.repeat(SOURCE_QUOTE_MAX_CHARS + 50),
    });
    expect(context.mentioned_by).toBeUndefined();
    expect(context.source_start_sec).toBeUndefined();
    expect(context.source_quote).toHaveLength(SOURCE_QUOTE_MAX_CHARS);
  });
});
