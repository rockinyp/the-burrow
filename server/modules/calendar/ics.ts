/**
 * THE ICS MIRROR — a read-only feed from any calendar that publishes .ics
 * (Proton Calendar's secret share links, and anything else that speaks iCal).
 *
 * The Google feeds are written against `events.list`, which hands back every
 * recurring instance already expanded. An .ics file does not: it hands back
 * RULES — a DTSTART, an RRULE, a set of EXDATEs — and the expansion is ours to
 * do. So this file's one job is to turn a calendar's rules into the same
 * `GoogleEvent[]` the rest of the module already knows how to mirror, with the
 * window doing the bounding: nothing outside it is ever generated, because
 * that is the whole window a wall can show (`sync.ts`).
 *
 * Deliberately a subset of RFC 5545, not a parser for all of it:
 *   - FREQ DAILY / WEEKLY / MONTHLY / YEARLY, INTERVAL, BYDAY (weekly),
 *     UNTIL and COUNT — the shapes Proton, Google exports and Apple actually
 *     emit for family calendars. Anything else (BYYEARDAY, RDATE, multiple
 *     RRULEs, RECURRENCE-ID overrides) is skipped or warned, never guessed at.
 *   - EXDATE — the cancelled occurrences, which is how "no BJJ on 9/27"
 *     reaches the wall. EXDATE consumes a COUNT slot, as RFC 5545 says.
 *   - STATUS:CANCELLED flows through as `cancelled` so `toRow` drops it.
 *
 * Recurrence walks in WALL-CLOCK time (the zone's own calendar), not instants,
 * so a DST jump moves an occurrence's UTC stamp but never its family-facing
 * time: 6:00 PM stays 6:00 PM. Instants are produced per occurrence by
 * `localToInstant`, which resolves the zone's offset at that moment.
 *
 * Feeds are found in the ENVIRONMENT, Google-style: one feed per
 * `BURROW_CAL_ICS_<NAME>_URL`, with optional `_PERSON` (a username to bind the
 * feed to a family member, the way the work feed is bound) and `_LABEL`. The
 * feed id is the lowercased name: BURROW_CAL_ICS_TIM_URL → 'tim'. Nothing is
 * written to the repository, and the URL — which carries Proton's secret
 * token — never leaves the environment it was set in.
 */

import type { GoogleEvent } from './google.ts';
import type { SyncWindow } from './sync.ts';

/** One discovered ICS feed, from its three (or one) env settings. */
export type IcsFeedSource = {
  id: string;
  url: string;
  label: string | null;
  username: string | null;
};

/** Fetch deadline: a stalled calendar host must not stack ticks. */
export const ICS_TIMEOUT_MS = 30_000;

function envValue(name: string): string | null {
  const raw = process.env[name];
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  return value === '' ? null : value;
}

const ICS_URL_ENV = /^BURROW_CAL_ICS_([A-Z][A-Z0-9]*)_URL$/;

/**
 * Every ICS feed the environment declares, in env-name order so the feed list
 * is stable from boot to boot. A name with no URL is not a feed.
 */
export function icsFeeds(): IcsFeedSource[] {
  const out: IcsFeedSource[] = [];
  for (const key of Object.keys(process.env).sort()) {
    const match = ICS_URL_ENV.exec(key);
    if (!match) continue;
    const url = envValue(key);
    if (!url) continue;
    const name = match[1]!;
    const id = name.toLowerCase();
    // The two Google feeds own their ids; a mirror taking one would shadow
    // the Google feed's config, so the setting is ignored outright.
    if (id === 'family' || id === 'work') continue;
    out.push({
      id,
      url,
      label: envValue(`BURROW_CAL_ICS_${name}_LABEL`),
      username: envValue(`BURROW_CAL_ICS_${name}_PERSON`),
    });
  }
  return out;
}

/** The failure modes a sync treats differently (`sync.ts`). */
export class IcsError extends Error {
  constructor(
    message: string,
    /** `permanent` disconnects the feed (a revoked or wrong URL); `transient` retries. */
    readonly kind: 'permanent' | 'transient',
  ) {
    super(message);
    this.name = 'IcsError';
  }
}

/** Fetch one calendar's text, or say why in IcsError terms. */
export async function fetchIcs(url: string, timeoutMs = ICS_TIMEOUT_MS): Promise<string> {
  let response: Response;
  try {
    response = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      headers: { Accept: 'text/calendar, text/plain, */*' },
    });
  } catch (error) {
    const cause = error instanceof Error ? error.message : 'the calendar host did not answer';
    throw new IcsError(cause, 'transient');
  }
  if (!response.ok) {
    // 401/403/404 on a secret-link calendar means the link was revoked or
    // mistyped; retrying every few minutes will not fix it, the Keeper has to.
    const kind =
      response.status === 401 || response.status === 403 || response.status === 404
        ? 'permanent'
        : 'transient';
    throw new IcsError(`the calendar host answered ${response.status}`, kind);
  }
  return response.text();
}

/** An unfolded VEVENT: every property this mirror reads, EXDATEs as a list. */
type RawEvent = {
  uid: string | null;
  summary: string | null;
  location: string | null;
  status: string | null;
  stamp: string | null;
  /** iCal local date-time, all-day date, or UTC Z time. */
  start: string | null;
  end: string | null;
  /** `TZID` of DTSTART / DTEND, when they have one. */
  startTz: string | null;
  endTz: string | null;
  /** True when DTSTART arrived as a bare date (an all-day event). */
  allDay: boolean;
  rrule: string | null;
  exdates: string[];
};

/** Unfold continuation lines (RFC 5545 §3.1): CRLF + space/HTAB joins. */
function unfold(text: string): string[] {
  const lines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const out: string[] = [];
  for (const line of lines) {
    if ((line.startsWith(' ') || line.startsWith('\t')) && out.length > 0) {
      out[out.length - 1] += line.slice(1);
    } else {
      out.push(line);
    }
  }
  return out;
}

/** Split `NAME;PARAM=V:value` into its three parts. */
function property(line: string): { name: string; params: Record<string, string>; value: string } | null {
  const colon = line.indexOf(':');
  if (colon < 0) return null;
  const head = line.slice(0, colon);
  const value = line.slice(colon + 1);
  const parts = head.split(';');
  const name = (parts.shift() ?? '').toUpperCase();
  const params: Record<string, string> = {};
  for (const part of parts) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    params[part.slice(0, eq).toUpperCase()] = part.slice(eq + 1).replace(/^"|"$/g, '');
  }
  return { name, params, value };
}

/** Un-escape an iCal text value (\, \; \n \N). */
function unescapeText(value: string): string {
  return value
    .replace(/\\n/gi, '\n')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\');
}

/**
 * Parse the VEVENTs out of one calendar. VTIMEZONE is skipped whole: the TZID
 * an event names is resolved by name through Intl, not by replaying the
 * zone's own rules, because the platform already holds the same truth.
 */
export function parseIcs(text: string): RawEvent[] {
  const events: RawEvent[] = [];
  let current: RawEvent | null = null;
  for (const line of unfold(text)) {
    const prop = property(line);
    if (!prop) continue;
    const { name, params, value } = prop;
    if (name === 'BEGIN' && value.trim().toUpperCase() === 'VEVENT') {
      current = {
        uid: null, summary: null, location: null, status: null, stamp: null,
        start: null, end: null, startTz: null, endTz: null, allDay: false,
        rrule: null, exdates: [],
      };
      continue;
    }
    if (!current) continue;
    switch (name) {
      case 'END':
        if (value.trim().toUpperCase() === 'VEVENT') {
          events.push(current);
          current = null;
        }
        break;
      case 'UID':
        current.uid = value.trim();
        break;
      case 'SUMMARY':
        current.summary = unescapeText(value);
        break;
      case 'LOCATION':
        current.location = unescapeText(value);
        break;
      case 'STATUS':
        current.status = value.trim().toUpperCase();
        break;
      case 'DTSTAMP':
        current.stamp = value.trim();
        break;
      case 'DTSTART':
        current.start = value.trim();
        current.startTz = params.TZID ?? null;
        current.allDay = (params.VALUE ?? '').toUpperCase() === 'DATE' || /^\d{8}$/.test(value.trim());
        break;
      case 'DTEND':
        current.end = value.trim();
        current.endTz = params.TZID ?? null;
        break;
      case 'RRULE':
        current.rrule = value.trim().toUpperCase();
        break;
      case 'EXDATE':
        // One EXDATE can carry several dates comma-separated; several EXDATE
        // lines can carry one each. Both shapes land in the same list.
        for (const item of value.split(',')) current.exdates.push(item.trim());
        break;
      default:
        break;
    }
  }
  return events;
}

// ————————————————————————————— wall clock —————————————————————————————

export type WallTime = { y: number; mo: number; d: number; h: number; mi: number; s: number };

/** The zone's wall clock reading at an instant. */
export function wallClock(at: number, zone: string): WallTime {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hour12: false,
  }).formatToParts(new Date(at));
  const get = (type: string): number => Number(parts.find((p) => p.type === type)?.value ?? '0');
  return { y: get('year'), mo: get('month'), d: get('day'), h: get('hour') % 24, mi: get('minute'), s: get('second') };
}

/**
 * A local wall time in a named zone → the instant it means.
 *
 * The offset is looked up at the GUESSED instant and applied twice — the
 * standard two-pass fix for the DST boundary, where a naive `local + offset`
 * can land an hour off when the guess and the truth straddle a transition.
 * Null when the zone name is not one Intl knows (the caller warns and skips
 * the event rather than guessing a zone).
 */
export function localToInstant(local: string, zone: string): number | null {
  const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})$/.exec(local);
  if (!match) return null;
  const [, y, mo, d, h, mi, s] = match;
  const asUtc = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s));
  const offset = (at: number): number => {
    try {
      const wall = wallClock(at, zone);
      return Date.UTC(wall.y, wall.mo - 1, wall.d, wall.h, wall.mi, wall.s) - at;
    } catch {
      return Number.NaN;
    }
  };
  const firstOffset = offset(asUtc);
  if (Number.isNaN(firstOffset)) return null;
  // Second pass: the instant is asUtc minus the offset AT the instant, and
  // the first guess is close enough to read that offset even across a DST
  // boundary. (Subtracting from the GUESS would apply the offset twice.)
  const secondOffset = offset(asUtc - firstOffset);
  if (Number.isNaN(secondOffset)) return null;
  return asUtc - secondOffset;
}

const DAY_MS = 86_400_000;
const DAY_CODES = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'] as const;

/** `SU`-style code → 0..6, Sunday-first, the offset from a week's Sunday. */
function sundayOffset(code: string): number {
  return DAY_CODES.indexOf(code.toUpperCase() as (typeof DAY_CODES)[number]);
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

/** A wall date as YYYYMMDD, the shape all-day recurrence walks in. */
function dayNumberOf(wall: { y: number; mo: number; d: number }): number {
  return wall.y * 10000 + wall.mo * 100 + wall.d;
}

/** Whole days from one wall date to a later one (UTC arithmetic: wall dates have no DST). */
function daysBetween(from: { y: number; mo: number; d: number }, to: { y: number; mo: number; d: number }): number {
  const a = Date.UTC(from.y, from.mo - 1, from.d);
  const b = Date.UTC(to.y, to.mo - 1, to.d);
  return Math.round((b - a) / DAY_MS);
}

function addDays(wall: { y: number; mo: number; d: number }, days: number): { y: number; mo: number; d: number } {
  const at = new Date(Date.UTC(wall.y, wall.mo - 1, wall.d) + days * DAY_MS);
  return { y: at.getUTCFullYear(), mo: at.getUTCMonth() + 1, d: at.getUTCDate() };
}

/** An RRULE this expander understands, or null when it does not. */
type Rule = {
  freq: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';
  interval: number;
  byDay: string[] | null;
  /** UTC instant when UNTIL carried Z; else null. */
  until: number | null;
  /** YYYYMMDD when UNTIL was a bare date; else null. */
  untilDay: number | null;
  count: number | null;
};

function parseRule(rrule: string): Rule | null {
  const parts = new Map<string, string>();
  for (const chunk of rrule.split(';')) {
    const eq = chunk.indexOf('=');
    if (eq > 0) parts.set(chunk.slice(0, eq), chunk.slice(eq + 1));
  }
  const freq = parts.get('FREQ');
  if (freq !== 'DAILY' && freq !== 'WEEKLY' && freq !== 'MONTHLY' && freq !== 'YEARLY') return null;
  const interval = Number(parts.get('INTERVAL') ?? '1');
  if (!Number.isFinite(interval) || interval < 1) return null;
  const byDay = parts.has('BYDAY')
    ? parts
        .get('BYDAY')!
        .split(',')
        .map((code) => code.trim())
        .filter((code) => sundayOffset(code) >= 0)
        .sort((a, b) => sundayOffset(a) - sundayOffset(b))
    : null;
  let until: number | null = null;
  let untilDay: number | null = null;
  const untilRaw = parts.get('UNTIL');
  if (untilRaw) {
    if (/^\d{8}T\d{6}Z$/.test(untilRaw)) {
      until = Date.parse(
        `${untilRaw.slice(0, 4)}-${untilRaw.slice(4, 6)}-${untilRaw.slice(6, 8)}T` +
          `${untilRaw.slice(9, 11)}:${untilRaw.slice(11, 13)}:${untilRaw.slice(13, 15)}Z`,
      );
    } else if (/^\d{8}$/.test(untilRaw)) {
      untilDay = Number(untilRaw);
    }
  }
  const count = parts.has('COUNT') ? Number(parts.get('COUNT')) : null;
  if (count !== null && (!Number.isFinite(count) || count < 1)) return null;
  return {
    freq,
    interval,
    byDay: byDay && byDay.length > 0 ? byDay : null,
    until,
    untilDay,
    count,
  };
}

// ————————————————————————————— expansion —————————————————————————————

/** An iCal UTC or local date-time → epoch ms, or null when unreadable. */
function instantOf(value: string, zone: string): number | null {
  if (/^\d{8}T\d{6}Z$/.test(value)) {
    return Date.parse(
      `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}T` +
        `${value.slice(9, 11)}:${value.slice(11, 13)}:${value.slice(13, 15)}Z`,
    );
  }
  if (/^\d{8}T\d{6}$/.test(value)) return localToInstant(value, zone);
  return null;
}

/**
 * One event's occurrences within the window, as `GoogleEvent`s.
 *
 * The instance id is `${uid}#${startKey}` — stable across syncs, unique per
 * occurrence, and opaque, which is all `toRow` needs: a sync replaces the
 * window wholesale, so an id only ever has to name the SAME instance twice.
 * `startKey` is the epoch-ms start for timed events and the YYYYMMDD day for
 * all-day ones.
 */
export function occurrencesOf(
  event: RawEvent,
  window: SyncWindow,
  warn: (message: string) => void,
): GoogleEvent[] {
  if (!event.uid || !event.start) return [];
  const status = event.status ?? 'CONFIRMED';
  const base = {
    summary: event.summary ?? undefined,
    location: event.location && event.location.trim() !== '' ? event.location : undefined,
    updated: event.stamp
      ? new Date(
          Date.parse(
            `${event.stamp.slice(0, 4)}-${event.stamp.slice(4, 6)}-${event.stamp.slice(6, 8)}T` +
              `${event.stamp.slice(9, 11)}:${event.stamp.slice(11, 13)}:${event.stamp.slice(13, 15) || '00'}Z`,
          ),
        ).toISOString()
      : undefined,
    status: status === 'CANCELLED' ? 'cancelled' : status === 'TENTATIVE' ? 'tentative' : 'confirmed',
  };
  const rule = event.rrule ? parseRule(event.rrule) : null;
  if (event.rrule && !rule) {
    warn(`ics: ${event.uid} carries an RRULE this build cannot expand — skipped`);
    return [];
  }

  if (event.allDay) return allDayOccurrences(event, rule, base, window);
  return timedOccurrences(event, rule, base, window, warn);
}

type EventBase = Pick<GoogleEvent, 'summary' | 'location' | 'updated' | 'status'>;

/** The window as YYYYMMDD bounds — all-day events recur in calendar days. */
function windowDays(window: SyncWindow): { from: number; to: number } {
  return {
    from: Number(window.fromDay.replace(/-/g, '')),
    to: Number(window.toDay.replace(/-/g, '')),
  };
}

function allDayOccurrences(
  event: RawEvent,
  rule: Rule | null,
  base: EventBase,
  window: SyncWindow,
): GoogleEvent[] {
  const startDay = event.start!;
  if (!/^\d{8}$/.test(startDay)) return [];
  const start = { y: Number(startDay.slice(0, 4)), mo: Number(startDay.slice(4, 6)), d: Number(startDay.slice(6, 8)) };
  const startNum = dayNumberOf(start);
  // The event's LENGTH in days, carried by every occurrence: a recurring
  // all-day event repeats the DTSTART→DTEND span, never the original DTEND
  // as an absolute date.
  const endDay = event.end && /^\d{8}$/.test(event.end) && event.end > startDay ? event.end : null;
  const durationDays = endDay
    ? daysBetween(start, { y: Number(endDay.slice(0, 4)), mo: Number(endDay.slice(4, 6)), d: Number(endDay.slice(6, 8)) })
    : 1;
  const toGoogleDay = (day: string): GoogleEvent => {
    const date = `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6, 8)}`;
    const next = addDays({ y: Number(day.slice(0, 4)), mo: Number(day.slice(4, 6)), d: Number(day.slice(6, 8)) }, durationDays);
    const nextDate = `${next.y}-${pad(next.mo)}-${pad(next.d)}`;
    return {
      ...base,
      id: `${event.uid}#${day}`,
      start: { date },
      end: { date: nextDate },
    };
  };

  const excluded = new Set(event.exdates.filter((value) => /^\d{8}$/.test(value)));
  const { from, to } = windowDays(window);
  if (!rule) return excluded.has(startDay) ? [] : [toGoogleDay(startDay)];

  const out: GoogleEvent[] = [];
  const codes = rule.byDay ?? [DAY_CODES[new Date(Date.UTC(start.y, start.mo - 1, start.d)).getUTCDay()]];
  const anchorSunday = addDays(start, -new Date(Date.UTC(start.y, start.mo - 1, start.d)).getUTCDay());

  let counted = 0;
  let cursor = { ...start };
  // The walk is bounded by the window's far edge: an all-day occurrence past
  // `to` can never show, and a COUNT that would reach further costs nothing
  // the wall can see. Guard against pathological rules all the same.
  for (let guard = 0; guard < 5000; guard++) {
    const num = dayNumberOf(cursor);
    if (rule.untilDay !== null && num > rule.untilDay) break;
    if (num > to) break;
    const weekday = DAY_CODES[new Date(Date.UTC(cursor.y, cursor.mo - 1, cursor.d)).getUTCDay()];
    const sinceStart = daysBetween(start, cursor);
    const sinceSunday = daysBetween(anchorSunday, cursor);
    let hits = false;
    switch (rule.freq) {
      case 'DAILY':
        hits = sinceStart >= 0 && sinceStart % rule.interval === 0;
        break;
      case 'WEEKLY':
        hits =
          sinceStart >= 0 &&
          codes.includes(weekday) &&
          Math.floor(sinceSunday / 7) % rule.interval === 0;
        break;
      case 'MONTHLY':
        hits =
          sinceStart >= 0 &&
          cursor.d === start.d &&
          ((cursor.y - start.y) * 12 + (cursor.mo - start.mo)) % rule.interval === 0;
        break;
      case 'YEARLY':
        hits =
          sinceStart >= 0 &&
          cursor.mo === start.mo &&
          cursor.d === start.d &&
          (cursor.y - start.y) % rule.interval === 0;
        break;
    }
    if (hits) {
      counted++;
      const iso = `${cursor.y}${pad(cursor.mo)}${pad(cursor.d)}`;
      if (num >= from && num <= to && !excluded.has(iso)) out.push(toGoogleDay(iso));
      if (rule.count !== null && counted >= rule.count) break;
    }
    cursor = addDays(cursor, 1);
  }
  return out;
}

function timedOccurrences(
  event: RawEvent,
  rule: Rule | null,
  base: EventBase,
  window: SyncWindow,
  warn: (message: string) => void,
): GoogleEvent[] {
  const zone = event.startTz ?? 'UTC';
  const startMs = instantOf(event.start!, zone);
  if (startMs === null || Number.isNaN(startMs)) {
    warn(`ics: ${event.uid} has a DTSTART this build cannot read — skipped`);
    return [];
  }
  const endMsRaw = event.end ? instantOf(event.end, event.endTz ?? zone) : null;
  const durationMs =
    endMsRaw === null || Number.isNaN(endMsRaw) ? 0 : Math.max(0, endMsRaw - startMs);

  const excluded = new Set<number>();
  for (const ex of event.exdates) {
    const instant = instantOf(ex, zone);
    if (instant !== null && !Number.isNaN(instant)) excluded.add(instant);
  }

  const from = Date.parse(window.timeMin);
  const to = Date.parse(window.timeMax);
  const one = (at: number): GoogleEvent => ({
    ...base,
    id: `${event.uid}#${at}`,
    start: { dateTime: new Date(at).toISOString() },
    end: { dateTime: new Date(at + durationMs).toISOString() },
  });
  const push = (out: GoogleEvent[], at: number): boolean => {
    // EXDATE matches the START of the occurrence, as RFC 5545 means it.
    if (excluded.has(at)) return false;
    if (at < from || at >= to) return false;
    out.push(one(at));
    return true;
  };

  if (!rule) {
    const out: GoogleEvent[] = [];
    push(out, startMs);
    return out;
  }

  const startWall = wallClock(startMs, zone);
  const at = (wall: { y: number; mo: number; d: number }): number | null =>
    localToInstant(
      `${wall.y}${pad(wall.mo)}${pad(wall.d)}T${pad(startWall.h)}${pad(startWall.mi)}${pad(startWall.s)}`,
      zone,
    );
  const startDay = { y: startWall.y, mo: startWall.mo, d: startWall.d };
  const codes = rule.byDay ?? [DAY_CODES[new Date(Date.UTC(startDay.y, startDay.mo - 1, startDay.d)).getUTCDay()]];
  const anchorSunday = addDays(startDay, -new Date(Date.UTC(startDay.y, startDay.mo - 1, startDay.d)).getUTCDay());

  const out: GoogleEvent[] = [];
  let counted = 0;
  const stop = (): boolean => {
    if (rule.count !== null && counted >= rule.count) return true;
    return false;
  };

  if (rule.freq === 'DAILY') {
    for (let n = 0; n < 2000; n++) {
      const instant = at(addDays(startDay, n * rule.interval));
      if (instant === null) return out;
      if (rule.until !== null && instant > rule.until) break;
      if (instant >= to) break;
      counted++;
      push(out, instant);
      if (stop()) break;
    }
  } else if (rule.freq === 'WEEKLY') {
    for (let week = 0; week < 300; week++) {
      let anyCandidate = false;
      for (const code of codes) {
        const wall = addDays(anchorSunday, week * rule.interval * 7 + sundayOffset(code));
        if (dayNumberOf(wall) < dayNumberOf(startDay)) continue; // before the rule began
        const instant = at(wall);
        if (instant === null) return out;
        if (rule.until !== null && instant > rule.until) return out;
        if (instant >= to) return out;
        anyCandidate = true;
        counted++;
        push(out, instant);
        if (stop()) return out;
      }
      void anyCandidate;
    }
  } else if (rule.freq === 'MONTHLY') {
    for (let n = 0; n < 120; n++) {
      const wall = addMonths(startDay, n * rule.interval);
      const instant = at(wall);
      if (instant === null) return out;
      if (rule.until !== null && instant > rule.until) break;
      if (instant >= to) break;
      counted++;
      push(out, instant);
      if (stop()) break;
    }
  } else {
    for (let n = 0; n < 20; n++) {
      const wall = { y: startDay.y + n * rule.interval, mo: startDay.mo, d: startDay.d };
      const instant = at(wall);
      if (instant === null) return out;
      if (rule.until !== null && instant > rule.until) break;
      if (instant >= to) break;
      counted++;
      push(out, instant);
      if (stop()) break;
    }
  }
  return out;
}

/** A wall date plus N months, clamped to the month's end (Jan 31 → Feb 28). */
function addMonths(wall: { y: number; mo: number; d: number }, months: number): { y: number; mo: number; d: number } {
  const total = (wall.y * 12 + (wall.mo - 1)) + months;
  const y = Math.floor(total / 12);
  const mo = (total % 12) + 1;
  const lastDay = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  return { y, mo, d: Math.min(wall.d, lastDay) };
}

/**
 * One calendar's whole window. EXDATEs are honoured, COUNT and UNTIL bound the
 * rules, unreadable events are warned once, and a calendar that yields nothing
 * yields nothing — the sync says `synced, 0 events`, which is the truth.
 */
export function expandIcs(text: string, window: SyncWindow): GoogleEvent[] {
  const out: GoogleEvent[] = [];
  for (const event of parseIcs(text)) {
    out.push(
      ...occurrencesOf(event, window, (message) => console.warn(message)),
    );
  }
  return out;
}
