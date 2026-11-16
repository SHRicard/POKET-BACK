/**
 * What every export integration writes for one processed recording, and the
 * pieces of the document shared by all of them (copy, metadata lines, task
 * lines). Pure: no I/O.
 */

export interface ExportTask {
  text: string;
  done: boolean;
  assignee: string | null;
  due: Date | null;
}

export interface RecordingExportContent {
  title: string;
  recordedAt: Date;
  durationSec: number | null;
  meeting: {
    title: string;
    attendees: string[];
    location: string | null;
  } | null;
  summaryMarkdown: string | null;
  keyPoints: string[];
  tasks: ExportTask[];
  /** One line per speaker turn: `[mm:ss] Name: text`. */
  transcriptLines: string[];
  /** `es`, `en`... picks the language of the headings. */
  language: string;
}

const COPY = {
  es: {
    recorded: 'Grabada',
    duration: 'Duración',
    meeting: 'Reunión',
    attendees: 'Invitados',
    location: 'Lugar',
    summary: 'Resumen',
    keyPoints: 'Puntos clave',
    tasks: 'Tareas',
    transcript: 'Transcripción',
    due: 'vence',
    footer: 'Creado automáticamente por useTeam Pocket',
  },
  en: {
    recorded: 'Recorded',
    duration: 'Duration',
    meeting: 'Meeting',
    attendees: 'Attendees',
    location: 'Place',
    summary: 'Summary',
    keyPoints: 'Key points',
    tasks: 'Tasks',
    transcript: 'Transcript',
    due: 'due',
    footer: 'Created automatically by useTeam Pocket',
  },
} as const;

export type ExportCopy = (typeof COPY)[keyof typeof COPY];

const isSpanish = (language: string) => language.toLowerCase().startsWith('es');

export function copyFor(language: string): ExportCopy {
  return isSpanish(language) ? COPY.es : COPY.en;
}

const locale = (language: string) => (isSpanish(language) ? 'es' : 'en');

export function formatDuration(totalSec: number): string {
  const minutes = Math.floor(totalSec / 60);
  const seconds = Math.round(totalSec % 60);
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export function formatDate(date: Date, language: string): string {
  return date.toLocaleString(locale(language), {
    dateStyle: 'long',
    timeStyle: 'short',
  });
}

/** Task text followed by its assignee and due date, when present. */
export function taskLine(task: ExportTask, language: string): string {
  const copy = copyFor(language);
  const extras = [
    task.assignee,
    task.due
      ? `${copy.due} ${task.due.toLocaleDateString(locale(language))}`
      : null,
  ].filter(Boolean);
  return extras.length > 0 ? `${task.text} (${extras.join(' · ')})` : task.text;
}

export interface MetaLine {
  label: string;
  value: string;
}

/** Date, duration and meeting details shown at the top of the document. */
export function metaLines(content: RecordingExportContent): MetaLine[] {
  const copy = copyFor(content.language);
  const meeting = content.meeting;
  const lines: (MetaLine | null)[] = [
    {
      label: copy.recorded,
      value: formatDate(content.recordedAt, content.language),
    },
    content.durationSec
      ? { label: copy.duration, value: formatDuration(content.durationSec) }
      : null,
    meeting ? { label: copy.meeting, value: meeting.title } : null,
    meeting && meeting.attendees.length > 0
      ? { label: copy.attendees, value: meeting.attendees.join(', ') }
      : null,
    meeting?.location
      ? { label: copy.location, value: meeting.location }
      : null,
  ];
  return lines.filter((line): line is MetaLine => line !== null);
}
