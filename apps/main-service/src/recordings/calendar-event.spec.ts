import { describe, expect, it } from 'vitest';
import { formatMeetingContext, toCalendarEvent } from './calendar-event';

describe('toCalendarEvent', () => {
  it('trims texts, drops blank values and de-duplicates attendees', () => {
    const event = toCalendarEvent({
      title: '  Weekly sync ',
      starts_at: '2026-11-24T15:00:00.000Z',
      ends_at: '2026-11-24T16:00:00.000Z',
      location: '   ',
      attendees: ['Ana', ' Juan ', '', 'Ana'],
      notes: undefined,
    });
    expect(event).toEqual({
      title: 'Weekly sync',
      starts_at: new Date('2026-11-24T15:00:00.000Z'),
      ends_at: new Date('2026-11-24T16:00:00.000Z'),
      location: null,
      attendees: ['Ana', 'Juan'],
      notes: null,
    });
  });
});

describe('formatMeetingContext', () => {
  it('is empty without an event', () => {
    expect(formatMeetingContext(null)).toBe('');
    expect(formatMeetingContext(undefined)).toBe('');
  });

  it('lists only the fields that are present', () => {
    const text = formatMeetingContext(
      toCalendarEvent({
        title: 'Budget review',
        starts_at: '2026-11-24T15:00:00.000Z',
        ends_at: '2026-11-24T16:00:00.000Z',
        attendees: ['Ana Gómez', 'Juan Pérez'],
        notes: 'Q1 numbers',
      }),
    );
    expect(text).toContain('- Title: Budget review');
    expect(text).toContain('- Invited: Ana Gómez, Juan Pérez');
    expect(text).toContain('- Agenda / description: Q1 numbers');
    expect(text).not.toContain('Location');
  });
});
