import { AUTO_LANGUAGE } from '../../../repositories/voice/schemas/user-settings.schema';
import type { DetectedActionItem } from '../action-items/action-items.service';
import {
  PIPELINE_ERROR_CODES,
  PipelineError,
} from '../common/errors/pipeline-error';
import type { ResolvedTemplate } from '../templates/system-templates';

export const SUMMARY_TITLE_MAX_CHARS = 80;
export const SUMMARY_SCHEMA_NAME = 'recording_summary';
export const PART_NOTES_SCHEMA_NAME = 'transcript_part_notes';

export interface SummaryDraft {
  title: string;
  markdown: string;
  key_points: string[];
  action_items: DetectedActionItem[];
}

const NULLABLE_STRING = { type: ['string', 'null'] };

/** Strict JSON schema of the model answer (structured outputs). */
export const SUMMARY_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    title: { type: 'string' },
    markdown: { type: 'string' },
    key_points: { type: 'array', items: { type: 'string' } },
    action_items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          text: { type: 'string' },
          due_date_time: NULLABLE_STRING,
          assignee: NULLABLE_STRING,
          mentioned_by: NULLABLE_STRING,
          source_time: NULLABLE_STRING,
          source_quote: NULLABLE_STRING,
        },
        required: [
          'text',
          'due_date_time',
          'assignee',
          'mentioned_by',
          'source_time',
          'source_quote',
        ],
        additionalProperties: false,
      },
    },
  },
  required: ['title', 'markdown', 'key_points', 'action_items'],
  additionalProperties: false,
};

export const PART_NOTES_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: { notes: { type: 'string' } },
  required: ['notes'],
  additionalProperties: false,
};

/** English names the model reliably follows (a bare ISO code is easy to ignore). */
const LANGUAGE_NAMES: Record<string, string> = {
  es: 'Spanish',
  en: 'English',
  pt: 'Portuguese',
  fr: 'French',
  de: 'German',
  it: 'Italian',
};

/**
 * Output-language rule for every generation prompt. It is explicit on purpose: the prompts and the
 * system templates are written in English, and a vague rule lets the model drift into English.
 */
export function languageInstruction(language: string): string {
  if (language === AUTO_LANGUAGE) {
    return 'Write every text field in the same language as the transcript, even though these instructions are in English.';
  }
  const name = LANGUAGE_NAMES[language];
  const target = name
    ? `${name} (ISO 639-1 "${language}")`
    : `the language with ISO 639-1 code "${language}"`;
  return (
    `Write every text field (title, headings, summary, key points, tasks, node labels) in ${target}, ` +
    'even if the transcript, the template or these instructions are in another language.'
  );
}

/**
 * Language to generate in: the requested one, or, for "auto", the language detected while
 * transcribing (so a Spanish recording is summarized in Spanish, not in the prompt's English).
 */
export function resolveOutputLanguage(
  requested: string,
  detected: string | null | undefined,
): string {
  if (requested !== AUTO_LANGUAGE) return requested;
  const code = detected?.trim().toLowerCase().split(/[-_]/)[0];
  return code ? code : AUTO_LANGUAGE;
}

export function buildSummarySystemPrompt(params: {
  template: ResolvedTemplate;
  language: string;
  recordedAt: Date;
  /** Calendar event block (`formatMeetingContext`), empty when there is none. */
  meetingContext?: string;
}): string {
  const sections = params.template.sections
    .map(
      (section, index) =>
        `${index + 1}. "${section.title}": ${section.instructions}`,
    )
    .join('\n');

  return [
    'You are an assistant that summarizes voice recordings from their transcript.',
    'Only use information present in the transcript; never invent facts, names or dates.',
    languageInstruction(params.language),
    `The recording was made on ${params.recordedAt.toISOString()}; resolve relative dates ("tomorrow", "next Friday") against it.`,
    '',
    'Return a JSON object with:',
    `- "title": a specific title of at most ${SUMMARY_TITLE_MAX_CHARS} characters.`,
    '- "markdown": the summary in Markdown, with one "## " heading per template section, in the given order, translated to the output language.',
    '- "key_points": 3 to 7 short standalone sentences with the most important points.',
    '- "action_items": every task or commitment mentioned. "due_date_time" is the deadline as an ISO-8601 date-time: fill it whenever a date or deadline is stated or can be resolved from the recording date, otherwise null. "assignee" is the responsible person or null. "mentioned_by" is the speaker who said it, written exactly as in the transcript, or null. "source_time" is the [time] mark of the line where it is said (e.g. "03:21"), or null. "source_quote" is a short verbatim excerpt (at most one sentence) of that line, or null.',
    '',
    `TEMPLATE "${params.template.name}" — sections:`,
    sections,
    ...(params.meetingContext ? ['', params.meetingContext] : []),
  ].join('\n');
}

export function buildPartNotesSystemPrompt(language: string): string {
  return [
    'You are condensing one part of a long transcript so it can be summarized later.',
    'Write dense notes that keep: topics, decisions, tasks with owners and dates, figures, names and notable quotes with their [time] marks.',
    languageInstruction(language),
    'Return a JSON object with a single "notes" string.',
  ].join('\n');
}

/** Splits text on line boundaries into parts of at most `maxChars`. */
export function splitByLines(text: string, maxChars: number): string[] {
  const parts: string[] = [];
  let current = '';
  for (const line of text.split('\n')) {
    const wouldOverflow = current.length + line.length + 1 > maxChars;
    if (wouldOverflow && current.length > 0) {
      parts.push(current);
      current = '';
    }
    current = current ? `${current}\n${line}` : line;
  }
  if (current) parts.push(current);
  return parts;
}

/**
 * Checks the business rules the JSON schema cannot express and normalizes
 * the draft. Throws `llm_failed` when the answer is unusable.
 */
export function validateSummaryDraft(value: unknown): SummaryDraft {
  const draft = value as Partial<SummaryDraft> | null;
  const isValid =
    !!draft &&
    typeof draft.title === 'string' &&
    typeof draft.markdown === 'string' &&
    draft.title.trim().length > 0 &&
    draft.markdown.trim().length > 0 &&
    Array.isArray(draft.key_points) &&
    Array.isArray(draft.action_items);

  if (!isValid) {
    throw new PipelineError(
      PIPELINE_ERROR_CODES.LLM_FAILED,
      'The summary returned by the model does not match the expected shape',
    );
  }

  return {
    title: draft.title!.trim().slice(0, SUMMARY_TITLE_MAX_CHARS),
    markdown: draft.markdown!.trim(),
    key_points: draft
      .key_points!.filter((point) => typeof point === 'string')
      .map((point) => point.trim())
      .filter((point) => point.length > 0),
    action_items: draft.action_items!.filter(
      (item) => typeof item?.text === 'string' && item.text.trim().length > 0,
    ),
  };
}
