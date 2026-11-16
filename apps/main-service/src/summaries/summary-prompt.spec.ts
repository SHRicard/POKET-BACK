import { PipelineError } from '../common/errors/pipeline-error';
import { SYSTEM_TEMPLATES } from '../templates/system-templates';
import {
  SUMMARY_TITLE_MAX_CHARS,
  buildSummarySystemPrompt,
  languageInstruction,
  resolveOutputLanguage,
  splitByLines,
  validateSummaryDraft,
} from './summary-prompt';

describe('validateSummaryDraft', () => {
  const validDraft = {
    title: '  Weekly product sync  ',
    markdown: '## Decisions\n- Ship on the 22nd',
    key_points: ['Beta is stable', '  ', 42],
    action_items: [
      {
        text: 'Send the report',
        due_date_time: null,
        assignee: 'Ana',
        mentioned_by: 'Ana',
        source_time: '01:15',
        source_quote: 'I will send the report',
      },
      {
        text: '   ',
        due_date_time: null,
        assignee: null,
        mentioned_by: null,
        source_time: null,
        source_quote: null,
      },
    ],
  };

  it('normalizes a valid draft and drops empty entries', () => {
    const draft = validateSummaryDraft(validDraft);

    expect(draft.title).toBe('Weekly product sync');
    expect(draft.key_points).toEqual(['Beta is stable']);
    expect(draft.action_items).toHaveLength(1);
  });

  it('truncates titles that are too long', () => {
    const draft = validateSummaryDraft({
      ...validDraft,
      title: 'x'.repeat(300),
    });

    expect(draft.title).toHaveLength(SUMMARY_TITLE_MAX_CHARS);
  });

  it.each([
    null,
    {},
    { ...validDraft, markdown: '' },
    { ...validDraft, key_points: 'not-an-array' },
  ])('rejects an unusable draft (%#)', (value) => {
    expect(() => validateSummaryDraft(value)).toThrow(PipelineError);
  });
});

describe('splitByLines', () => {
  it('keeps short text in one part', () => {
    expect(splitByLines('a\nb', 100)).toEqual(['a\nb']);
  });

  it('splits on line boundaries without losing content', () => {
    const lines = Array.from({ length: 10 }, (_, i) => `line-${i}`);
    const parts = splitByLines(lines.join('\n'), 20);

    expect(parts.length).toBeGreaterThan(1);
    expect(parts.join('\n').split('\n')).toEqual(lines);
    for (const part of parts) expect(part.length).toBeLessThanOrEqual(20);
  });
});

describe('buildSummarySystemPrompt', () => {
  it('includes the template sections and the language rule', () => {
    const template = SYSTEM_TEMPLATES[1];
    const prompt = buildSummarySystemPrompt({
      template,
      language: 'es',
      recordedAt: new Date('2026-11-14T09:30:00Z'),
    });

    for (const section of template.sections) {
      expect(prompt).toContain(section.title);
    }
    expect(prompt).toContain(languageInstruction('es'));
    expect(prompt).toContain('2026-11-14T09:30:00.000Z');
  });
});

describe('output language', () => {
  it('names the language explicitly so the model does not drift into English', () => {
    const rule = languageInstruction('es');
    expect(rule).toContain('Spanish');
    expect(rule).toContain('"es"');
    expect(rule).toContain('title');
  });

  it('falls back to the ISO code for languages without a known name', () => {
    expect(languageInstruction('nl')).toContain('"nl"');
  });

  it('keeps an explicit language as is', () => {
    expect(resolveOutputLanguage('en', 'es')).toBe('en');
  });

  it('resolves "auto" to the language detected while transcribing', () => {
    expect(resolveOutputLanguage('auto', 'es')).toBe('es');
    expect(resolveOutputLanguage('auto', 'pt-BR')).toBe('pt');
  });

  it('stays "auto" when nothing was detected', () => {
    expect(resolveOutputLanguage('auto', undefined)).toBe('auto');
  });
});
