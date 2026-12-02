import { describe, expect, test } from 'bun:test';
import { expandIcs, icsFeeds } from '../server/modules/calendar/ics.ts';
import { feedConfigs, isKnownFeed } from '../server/modules/calendar/feeds.ts';
import { toRow, type SyncWindow } from '../server/modules/calendar/sync.ts';

/** A window in BURROW_TZ=America/New_York terms, the shape syncWindow() builds. */
function windowOf(fromDay: string, toDay: string, timeMin: string, timeMax: string): SyncWindow {
  return { fromDay, toDay, timeMin, timeMax };
}

// December 2026: Nov 3 2026 – Jan 30 2027, EST throughout (no DST inside).
const WINTER = windowOf('2026-11-03', '2027-01-30', '2026-11-03T05:00:00.000Z', '2027-01-31T05:00:00.000Z');

const CALENDAR_HEAD = [
  'BEGIN:VCALENDAR',
  'PRODID:-//Proton AG//ProtonCalendar 1.0.0//EN',
  'VERSION:2.0',
  'BEGIN:VTIMEZONE',
  'TZID:America/New_York',
  'END:VTIMEZONE',
].join('\r\n');

function ics(...events: string[]): string {
  return `${CALENDAR_HEAD}\r\n${events.join('\r\n')}\r\nEND:VCALENDAR\r\n`;
}

function event(body: string): string {
  return `BEGIN:VEVENT\r\n${body}\r\nEND:VEVENT`;
}

const WEEKLY_TRASH = event([
  'UID:trash@proton.me',
  'DTSTART;TZID=America/New_York:20250819T170000',
  'DTEND;TZID=America/New_York:20250819T173000',
  'RRULE:FREQ=WEEKLY',
  'EXDATE;TZID=America/New_York:20261215T170000',
  'DTSTAMP:20261202T025738Z',
  'STATUS:CONFIRMED',
  'SUMMARY:Trash Out',
].join('\r\n'));

describe('the ics mirror', () => {
  test('a weekly event fills the window except its EXDATEs, keeping wall-clock times', () => {
    const events = expandIcs(ics(WEEKLY_TRASH), WINTER);
    const titles = events.map((e) => e.summary);
    expect(titles.every((t) => t === 'Trash Out')).toBe(true);

    // Tuesdays from Nov 3 2026 through Jan 30 2027, minus Dec 15.
    const starts = events.map((e) => e.start?.dateTime).sort();
    const tuesdays: string[] = [];
    for (let d = new Date('2026-11-03T00:00:00Z'); d <= new Date('2027-01-30T23:59:59Z'); d.setUTCDate(d.getUTCDate() + 1)) {
      if (d.getUTCDay() === 2) tuesdays.push(new Date(d).toISOString().slice(0, 10));
    }
    expect(starts.length).toBe(tuesdays.length - 1); // one EXDATE inside
    // EST: 17:00 America/New_York is 22:00 UTC.
    for (const at of starts) {
      expect(at!.slice(11, 16)).toBe('22:00');
    }
    // The excluded Tuesday is absent.
    expect(starts.some((at) => at!.startsWith('2026-12-15'))).toBe(false);
  });

  test('an every-other-week event lands on alternate weeks only', () => {
    const biweekly = event([
      'UID:adventure@proton.me',
      'DTSTART;TZID=America/New_York:20250823T100000',
      'DTEND;TZID=America/New_York:20250823T140000',
      'RRULE:FREQ=WEEKLY;INTERVAL=2',
      'DTSTAMP:20261202T025741Z',
      'SUMMARY:Family Adventure Day',
    ].join('\r\n'));
    const events = expandIcs(ics(biweekly), WINTER);
    // Saturdays, every second one, anchored at 2025-08-23.
    const days = events.map((e) => e.start?.dateTime!.slice(0, 10)).sort();
    for (const day of days) {
      expect(new Date(`${day}T12:00:00Z`).getUTCDay()).toBe(6);
    }
    const weeks = new Set(days.map((day) => Math.floor(Date.parse(`${day}T00:00:00Z`) / 86_400_000 / 7)));
    // No two occurrences land in adjacent weeks.
    const sorted = [...weeks].sort((a, b) => a - b);
    for (let i = 1; i < sorted.length; i++) {
      expect(sorted[i]! - sorted[i - 1]!).toBe(2);
    }
    expect(days.length).toBeGreaterThan(0);
  });

  test('an all-day weekly event carries calendar dates, not instants', () => {
    const allDay = event([
      'UID:dinner@proton.me',
      'DTSTART;VALUE=DATE:20250817',
      'DTEND;VALUE=DATE:20250818',
      'RRULE:FREQ=WEEKLY;BYDAY=SU;WKST=SU',
      'EXDATE;TZID=America/New_York:20261206',
      'DTSTAMP:20261202T025742Z',
      'SUMMARY:Dinner',
    ].join('\r\n'));
    const events = expandIcs(ics(allDay), WINTER);
    expect(events.length).toBeGreaterThan(0);
    for (const e of events) {
      expect(e.start?.date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(e.start?.dateTime).toBeUndefined();
      // One day long: end date is exclusive, exactly one day after the start.
      const dayAfter = new Date(Date.parse(`${e.start!.date!}T00:00:00Z`) + 86_400_000)
        .toISOString()
        .slice(0, 10);
      expect(e.end?.date).toBe(dayAfter);
    }
    // Every occurrence is a Sunday; Dec 6 is excluded.
    const days = events.map((e) => e.start!.date!);
    expect(days.includes('2026-12-06')).toBe(false);
    expect(days.includes('2026-12-13')).toBe(true);
  });

  test('a one-off event inside the window mirrors, and a cancelled one does not', () => {
    const one = event([
      'UID:one@proton.me',
      'DTSTART;TZID=America/New_York:20261210T183000',
      'DTEND;TZID=America/New_York:20261210T193000',
      'DTSTAMP:20261202T025738Z',
      'SUMMARY:One-off',
      'LOCATION:Home',
    ].join('\r\n'));
    const cancelled = event([
      'UID:gone@proton.me',
      'DTSTART;TZID=America/New_York:20261211T183000',
      'DTEND;TZID=America/New_York:20261211T193000',
      'DTSTAMP:20261202T025738Z',
      'STATUS:CANCELLED',
      'SUMMARY:Cancelled One-off',
    ].join('\r\n'));
    const events = expandIcs(ics(one, cancelled), WINTER);
    // Cancellation flows through the expansion as a status; `toRow` is the
    // step that refuses to mirror it.
    expect(events.map((e) => [e.summary, e.status])).toEqual([
      ['One-off', 'confirmed'],
      ['Cancelled One-off', 'cancelled'],
    ]);
    // toRow keeps the live one and drops the cancelled one by status.
    const rows = events.map((e) => toRow('tim', e)).filter((r) => r !== null);
    expect(rows.length).toBe(1);
    expect(rows[0]!.feed_id).toBe('tim');
    expect(rows[0]!.id.startsWith('tim:one@proton.me#')).toBe(true);
    expect(rows[0]!.all_day).toBe(0);
    expect(rows[0]!.location).toBe('Home');
  });

  test('summer occurrences carry EDT, winter ones EST — the same 6 PM reads differently in UTC', () => {
    const weekly = event([
      'UID:midrash@proton.me',
      'DTSTART;TZID=America/New_York:20250819T180000',
      'DTEND;TZID=America/New_York:20250819T183000',
      'RRULE:FREQ=WEEKLY',
      'DTSTAMP:20261202T025738Z',
      'SUMMARY:Family Midrash',
    ].join('\r\n'));
    const summer = expandIcs(ics(weekly), windowOf('2026-06-01', '2026-08-31', '2026-06-01T04:00:00.000Z', '2026-09-01T04:00:00.000Z'));
    const winter = expandIcs(ics(weekly), WINTER);
    // EDT is UTC-4: 18:00 local reads 22:00 UTC.
    for (const e of summer) expect(e.start!.dateTime!.slice(11, 16)).toBe('22:00');
    // EST is UTC-5: 18:00 local reads 23:00 UTC.
    for (const e of winter) expect(e.start!.dateTime!.slice(11, 16)).toBe('23:00');
  });

  test('feeds are discovered from the environment, ids lowercased, reserved ids refused', () => {
    process.env.BURROW_CAL_ICS_TIM_URL = 'https://example.test/tim.ics';
    process.env.BURROW_CAL_ICS_TIM_PERSON = 'tim';
    process.env.BURROW_CAL_ICS_FAMILY_URL = 'https://example.test/pretend.ics';
    try {
      const found = icsFeeds();
      expect(found.map((feed) => feed.id)).toEqual(['tim']);
      expect(found[0]!.username).toBe('tim');
      expect(isKnownFeed('tim')).toBe(true);
      expect(isKnownFeed('nobody')).toBe(false);

      const configs = feedConfigs();
      const tim = configs.find((config) => config.id === 'tim');
      expect(tim?.kind).toBe('ics');
      expect(tim?.configured).toBe(true);
      expect(tim?.client).toBeNull();
    } finally {
      delete process.env.BURROW_CAL_ICS_TIM_URL;
      delete process.env.BURROW_CAL_ICS_TIM_PERSON;
      delete process.env.BURROW_CAL_ICS_FAMILY_URL;
    }
  });
});
