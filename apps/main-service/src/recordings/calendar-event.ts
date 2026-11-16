import type { RecordingCalendarEvent } from '../../../repositories/voice/schemas/recording.schema';

export const CALENDAR_TITLE_MAX_LENGTH = 200;
export const CALENDAR_LOCATION_MAX_LENGTH = 300;
export const CALENDAR_NOTES_MAX_LENGTH = 2000;
export const CALENDAR_ATTENDEE_MAX_LENGTH = 120;
export const CALENDAR_MAX_ATTENDEES = 50;

/** Shape received from the app (dates as ISO-8601 strings). */
export interface CalendarEventInput {
  title: string;
  starts_at: string;
  ends_at: string;
  location?: string | null;
  attendees?: string[];
  notes?: string | null;
}

const blankToNull = (value: string | null | undefined): string | null => {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
};

/** Normalizes what the app sent: trimmed texts, unique attendees, real dates. */
export function toCalendarEvent(
  input: CalendarEventInput,
): RecordingCalendarEvent {
  const attendees = (input.attendees ?? [])
    .map((name) => name.trim())
    .filter((name) => name.length > 0);
  return {
    title: input.title.trim(),
    starts_at: new Date(input.starts_at),
    ends_at: new Date(input.ends_at),
    location: blankToNull(input.location),
    attendees: [...new Set(attendees)],
    notes: blankToNull(input.notes),
  };
}

/**
 * Context block for the AI prompts. The event says who was invited and what
 * was planned; the transcript remains the only source of what was said.
 */
export function formatMeetingContext(
  event: RecordingCalendarEvent | null | undefined,
): string {
  if (!event) return '';
  const lines = [
    'CALENDAR EVENT the recording was made in (planning data, not what was said):',
    `- Title: ${event.title}`,
    `- Scheduled: ${event.starts_at.toISOString()} to ${event.ends_at.toISOString()}`,
  ];
  if (event.location) lines.push(`- Location: ${event.location}`);
  if (event.attendees.length > 0) {
    lines.push(`- Invited: ${event.attendees.join(', ')}`);
  }
  if (event.notes) lines.push(`- Agenda / description: ${event.notes}`);
  lines.push(
    'Use it to understand the topic and to spell names correctly. Attribute a statement or a task to an invited person only when the transcript makes it clear who that speaker is; never assume who said what from the invitation alone.',
  );
  return lines.join('\n');
}
