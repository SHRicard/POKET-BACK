import type { SttSegment } from '../ai/ai.types';

export interface SpeakerTurn {
  speaker: string;
  text: string;
}

export const SPEAKER_LABEL_REGEX = /^SPEAKER_\d+$/;
export const FIRST_SPEAKER_LABEL = 'SPEAKER_0';
export const SPEAKER_TURNS_SCHEMA_NAME = 'speaker_turns';

/** Strict JSON schema of the model answer (structured outputs). */
export const SPEAKER_TURNS_SCHEMA: Record<string, unknown> = {
  type: 'object',
  properties: {
    turns: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          speaker: { type: 'string' },
          text: { type: 'string' },
        },
        required: ['speaker', 'text'],
        additionalProperties: false,
      },
    },
  },
  required: ['turns'],
  additionalProperties: false,
};

export const SPEAKER_TURNS_SYSTEM_PROMPT = [
  'You split a speech transcript excerpt into speaker turns.',
  'Rules:',
  '- Copy the text exactly: never add, remove, reorder, correct or translate words. Every word of the excerpt must appear in exactly one turn, in order.',
  '- Label speakers SPEAKER_0, SPEAKER_1, ... Reuse the labels of PREVIOUS TURNS when the same person keeps talking; introduce the next free number for a new voice.',
  '- Infer speaker changes only from clear evidence in the text (questions and answers, people addressed by name, greetings, changes of point of view).',
  '- When there is no clear evidence of several speakers, return a single turn.',
  'Return a JSON object with a "turns" array of { "speaker", "text" }.',
].join('\n');

export function buildSpeakerTurnsUserPrompt(
  text: string,
  previousTurns: SpeakerTurn[],
): string {
  const context =
    previousTurns.length > 0
      ? previousTurns.map((turn) => `${turn.speaker}: ${turn.text}`).join('\n')
      : '(none, this is the start of the recording)';
  return `PREVIOUS TURNS:\n${context}\n\nEXCERPT TO SPLIT:\n${text}`;
}

/** Letters and digits only, so spacing/punctuation differences are ignored. */
function normalizeForComparison(text: string): string {
  return text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

/**
 * `true` when the turns are a faithful split of `original`: valid labels,
 * no empty turn and the very same words in the same order.
 */
export function turnsPreserveText(
  original: string,
  turns: SpeakerTurn[],
): boolean {
  if (turns.length === 0) return false;
  const areWellFormed = turns.every(
    (turn) =>
      typeof turn?.text === 'string' &&
      turn.text.trim().length > 0 &&
      typeof turn?.speaker === 'string' &&
      SPEAKER_LABEL_REGEX.test(turn.speaker),
  );
  if (!areWellFormed) return false;
  const rebuilt = turns.map((turn) => turn.text).join(' ');
  return normalizeForComparison(rebuilt) === normalizeForComparison(original);
}

/**
 * Gives each turn a time span inside `[0, durationSec]` proportional to its
 * length. The model used has no timestamps, so these are approximations
 * good enough to seek the player near the right moment.
 */
export function allocateTurnTimes(
  turns: SpeakerTurn[],
  durationSec: number,
): SttSegment[] {
  const totalChars = turns.reduce((sum, turn) => sum + turn.text.length, 0);
  let consumedChars = 0;
  return turns.map((turn) => {
    const start = (consumedChars / totalChars) * durationSec;
    consumedChars += turn.text.length;
    const end = (consumedChars / totalChars) * durationSec;
    return { speaker: turn.speaker, start, end, text: turn.text.trim() };
  });
}
