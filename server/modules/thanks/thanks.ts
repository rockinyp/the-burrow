/**
 * THE THANKFUL JAR — notes of gratitude, dropped all week, read together.
 *
 * Anyone in the family drops a note whenever gratitude strikes: from a signed-in
 * phone, or at the kitchen wall behind the dropper's own four-digit PIN (the
 * Tasks PIN, verified the same way a chore checkoff is). Notes wait in the jar
 * with the Friday they belong to; on the Shabbat meal the family reads the week
 * and a Keeper marks it revealed, which is the archive — nothing is deleted,
 * every past week stays readable.
 *
 * - The jar is BOUNDED: `MAX_BODY_CHARS` a note, `MAX_WEEK_NOTES` a week, so a
 *   wall nobody can watch cannot fill the database.
 * - A note's author is named by the name the VIEWER uses for them (the one name
 *   seam, `lib/guests.ts`); a guest's note never leaks a family name.
 * - Removal is the author's own or a parent's; a revealed note stays (history is
 *   history, and the family already heard it).
 * - It is durable: `thanks/notes.json` exports every note and `restoreThanks`
 *   reads them back exactly.
 */
import { audit } from '../../audit.ts';
import type { DB } from '../../db.ts';
import { badRequest, forbidden, json, notFound } from '../../lib/http.ts';
import { rid } from '../../lib/ids.ts';
import { maskGuest } from '../../lib/guests.ts';
import { exactKeys, fileText } from '../../lib/restore.ts';
import type { Ctx, ExportFile, PanelApiCtx, Route } from '../../module.ts';
import { dayKey } from '../scriptorium/day.ts';
import { getUser } from '../../actor.ts';
import { openWall } from '../tasks/pin.ts';
import { inNets } from '../../lib/nets.ts';
import type { Actor } from '../../auth.ts';

/** The most one note holds. */
export const MAX_BODY_CHARS = 300;
/** The most one week holds; the jar on the wall says the count, so a family sees it filling. */
export const MAX_WEEK_NOTES = 80;
/** How many past weeks the history view shows. */
export const HISTORY_WEEKS = 12;

/** Who the audit log names for a write from the wall: the wall itself, never a person. */
const WALL: Actor = { kind: 'agent', id: 'panel', name: 'Kitchen panel', scopes: [] };

const NOTE_FILE = 'thanks/notes.json';
const DAY_MS = 86_400_000;

/** The Friday a note dropped now belongs to: the coming Friday, or today when it is Friday. */
export function weekKeyOf(at: Date): string {
  const key = dayKey(at);
  const [y, m, d] = key.split('-').map(Number);
  const weekday = new Date(Date.UTC(y!, m! - 1, d!)).getUTCDay(); // 0 = Sunday
  const untilFriday = (5 - weekday + 7) % 7;
  const friday = new Date(Date.UTC(y!, m! - 1, d!) + untilFriday * DAY_MS);
  return friday.toISOString().slice(0, 10);
}

type NoteRow = {
  id: string;
  author_id: string;
  body: string;
  created_at: string;
  week_key: string;
  revealed_at: string | null;
};

export type JarNote = {
  id: string;
  body: string;
  author: string;
  created_at: string;
  mine: boolean;
};

export type JarView = {
  week: string;
  /** True when today is the week's Friday: the wall and the portal say "read these tonight". */
  review_day: boolean;
  notes: JarNote[];
  /** How many notes wait in the jar this week. */
  count: number;
};

export type HistoryWeek = { week: string; revealed_at: string | null; notes: JarNote[] };

function notesToViews(db: DB, rows: NoteRow[], viewerId: string | null): JarNote[] {
  return rows.map((row) => {
    const author = getUser(db, row.author_id);
    const name = author
      ? maskGuest(db, { id: author.id, name: author.name }, viewerId, 'Someone').name ?? author.name
      : 'Someone';
    return {
      id: row.id,
      body: row.body,
      author: name,
      created_at: row.created_at,
      mine: viewerId !== null && row.author_id === viewerId,
    };
  });
}

/** The jar as one viewer sees it: this week's notes, newest first. */
export function jarView(db: DB, viewerId: string | null, at: Date): JarView {
  const week = weekKeyOf(at);
  const rows = db
    .query<NoteRow, [string]>(
      'SELECT * FROM thanks_notes WHERE week_key = ? ORDER BY created_at DESC, id',
    )
    .all(week);
  const today = dayKey(at);
  return {
    week,
    review_day: today === week,
    notes: notesToViews(db, rows, viewerId),
    count: rows.length,
  };
}

/** The last `HISTORY_WEEKS` weeks before this one, revealed weeks read forever. */
export function historyView(db: DB, viewerId: string | null, at: Date): HistoryWeek[] {
  const week = weekKeyOf(at);
  const rows = db
    .query<NoteRow, [string]>(
      `SELECT * FROM thanks_notes WHERE week_key < ? ORDER BY week_key DESC, created_at DESC, id`,
    )
    .all(week);
  const byWeek = new Map<string, NoteRow[]>();
  for (const row of rows) {
    const list = byWeek.get(row.week_key) ?? [];
    list.push(row);
    byWeek.set(row.week_key, list);
  }
  return [...byWeek.entries()]
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .slice(0, HISTORY_WEEKS)
    .map(([key, list]) => ({
      week: key,
      revealed_at: list.find((row) => row.revealed_at)?.revealed_at ?? null,
      notes: notesToViews(db, list, viewerId),
    }));
}

/** One note's body, checked: one line to a few, never empty, never the whole roll of paper. */
function noteBody(raw: unknown): string {
  if (typeof raw !== 'string') throw badRequest('a note is some words');
  const body = raw.trim().replace(/\s+/g, ' ');
  if (body === '') throw badRequest('a note is some words');
  if (body.length > MAX_BODY_CHARS) {
    throw badRequest(`a note holds at most ${MAX_BODY_CHARS} letters — the jar takes short ones`);
  }
  return body;
}

/** Drop one note in the jar. */
export function addNote(db: DB, authorId: string, rawBody: unknown, at: Date): JarNote {
  const body = noteBody(rawBody);
  const iso = at.toISOString();
  const week = weekKeyOf(at);
  db.transaction(() => {
    const held = db
      .query<{ n: number }, [string]>('SELECT COUNT(*) AS n FROM thanks_notes WHERE week_key = ?')
      .get(week)!.n;
    if (held >= MAX_WEEK_NOTES) throw badRequest('the jar is full this week');
    db.query(
      'INSERT INTO thanks_notes (id, author_id, body, created_at, week_key, revealed_at) VALUES (?, ?, ?, ?, ?, NULL)',
    ).run(rid('thx'), authorId, body, iso, week);
  }).immediate();
  const row = db
    .query<NoteRow, [string, string]>('SELECT * FROM thanks_notes WHERE author_id = ? AND created_at = ? ORDER BY id DESC LIMIT 1')
    .get(authorId, iso)!;
  return notesToViews(db, [row], authorId)[0]!;
}

/** Take a note back out: its author's own, or a parent's. A revealed note stays — it was already heard. */
export function removeNote(db: DB, noteId: string, viewer: { id: string; role: string }): void {
  db.transaction(() => {
    const row = db.query<NoteRow, [string]>('SELECT * FROM thanks_notes WHERE id = ?').get(noteId);
    if (!row) throw notFound('there is no such note in the jar');
    if (row.revealed_at) throw badRequest('the family already read this note: it stays in the history');
    if (row.author_id !== viewer.id && viewer.role !== 'admin') {
      throw forbidden('only the note\'s own author or a parent takes a note out');
    }
    db.query('DELETE FROM thanks_notes WHERE id = ?').run(noteId);
  }).immediate();
}

/** The Keeper's act at the Shabbat meal: the week's notes are read, and the jar is archived. */
export function revealWeek(db: DB, week: string, at: Date): number {
  const iso = at.toISOString();
  return db
    .query(
      `UPDATE thanks_notes SET revealed_at = ? WHERE week_key = ? AND revealed_at IS NULL`,
    )
    .run(iso, week).changes;
}

/** The wall's writes answer only the wall's own networks; unset, they answer nobody. */
function fromTheWall(ip: string): void {
  if (!inNets(ip, process.env.BURROW_WALL_NETS)) throw forbidden('the jar is written only at the kitchen wall');
}

/**
 * The jar's wall routes, under `/api/panel/m/thanks`, login-free: the wall
 * READS the jar, and a family member DROPS a note behind their own Tasks PIN
 * (the same four digits that check off a chore).
 */
export async function thanksPanelApi(ctx: PanelApiCtx): Promise<Response | null> {
  const { db, subPath, method } = ctx;
  if (subPath === '/jar' && method === 'GET') {
    return json({ jar: jarView(db, null, new Date()) });
  }
  if (subPath === '/jar' && method === 'POST') {
    fromTheWall(ctx.ip);
    const body = await ctx.body<{ user?: unknown; pin?: unknown; note?: unknown }>();
    if (typeof body.user !== 'string' || !body.user) throw badRequest('name who is thankful');
    if (typeof body.pin !== 'string') throw badRequest('a PIN is four digits');
    const opened = await openWall(db, body.user, body.pin);
    if (opened && typeof opened === 'object' && 'state' in opened && opened.state === 'wait') {
      return json({ wait: opened });
    }
    const userId = typeof opened === 'string' ? opened : (opened as { user_id?: string }).user_id;
    if (!userId || typeof userId !== 'string') throw forbidden('that PIN did not open the jar');
    const note = addNote(db, userId, body.note, new Date());
    audit(db, WALL, 'thanks.note.add', note.id, { at: 'wall' });
    return json({ note, jar: jarView(db, userId, new Date()) });
  }
  return null;
}

/**
 * The acting family member. The jar answers a signed-in member: a Keeper-bound
 * token acts strictly as its own person (the Owlery's `mine` rule, ISC-532 —
 * no `?user=` is ever taken at face value).
 */
function viewerOf(ctx: Ctx): { id: string; role: string } | null {
  if (ctx.actor.kind === 'user' && ctx.actor.user) {
    return { id: ctx.actor.user.id, role: ctx.actor.user.role };
  }
  return null;
}

/** The portal routes, under `/api/m/thanks`. */
export const THANKS_ROUTES: Route[] = [
  {
    method: 'GET',
    path: '/jar',
    scope: 'thanks:read',
    handler: (ctx) => {
      const viewer = viewerOf(ctx);
      return { jar: jarView(ctx.db, viewer?.id ?? null, new Date()), me: viewer?.id ?? null };
    },
  },
  {
    method: 'GET',
    path: '/history',
    scope: 'thanks:read',
    handler: (ctx) => {
      const viewer = viewerOf(ctx);
      return { weeks: historyView(ctx.db, viewer?.id ?? null, new Date()) };
    },
  },
  {
    method: 'POST',
    path: '/notes',
    scope: 'thanks:write',
    handler: async (ctx) => {
      const viewer = viewerOf(ctx);
      if (!viewer) throw forbidden('the jar answers a signed-in family member');
      const body = await ctx.body<{ note?: unknown }>();
      const note = addNote(ctx.db, viewer.id, body.note, new Date());
      audit(ctx.db, ctx.actor, 'thanks.note.add', note.id, {});
      return { note, jar: jarView(ctx.db, viewer.id, new Date()) };
    },
  },
  {
    method: 'DELETE',
    path: '/notes/:id',
    scope: 'thanks:write',
    handler: (ctx) => {
      const viewer = viewerOf(ctx);
      if (!viewer) throw forbidden('the jar answers a signed-in family member');
      removeNote(ctx.db, ctx.params.id!, viewer);
      audit(ctx.db, ctx.actor, 'thanks.note.remove', ctx.params.id!, {});
      return { jar: jarView(ctx.db, viewer.id, new Date()) };
    },
  },
  {
    method: 'POST',
    path: '/reveal',
    scope: 'thanks:keeper',
    admin: true,
    handler: async (ctx) => {
      const body = await ctx.body<{ week?: unknown }>();
      if (typeof body.week !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(body.week)) {
        throw badRequest('name the week to reveal, as its Friday');
      }
      const revealed = revealWeek(ctx.db, body.week, new Date());
      audit(ctx.db, ctx.actor, 'thanks.week.reveal', body.week, { notes: revealed });
      const viewer = viewerOf(ctx);
      return { revealed, jar: jarView(ctx.db, viewer?.id ?? null, new Date()) };
    },
  },
];

type ExportedNote = Omit<NoteRow, never>;

/** `thanks/notes.json`: every note ever dropped, every column. */
export function exportThanks(db: DB): ExportFile[] {
  const rows = db.query<NoteRow, []>('SELECT * FROM thanks_notes ORDER BY created_at, id').all();
  if (rows.length === 0) return [];
  return [{ path: NOTE_FILE, content: JSON.stringify({ notes: rows }, null, 2) + '\n' }];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

const iso = (value: unknown): value is string =>
  typeof value === 'string' && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString() === value;
const isoOrNull = (value: unknown): value is string | null =>
  value === null || iso(value);

/** Read `thanks/notes.json` back, exactly. */
export function restoreThanks(db: DB, files: readonly ExportFile[]): void {
  if (!files.some((file) => file.path === NOTE_FILE)) return;
  const content = fileText(files, NOTE_FILE);
  if (content === undefined) throw new Error(`${NOTE_FILE} is not a plain file`);
  const parsed: unknown = JSON.parse(content);
  if (!isRecord(parsed) || !exactKeys(parsed, ['notes']) || !Array.isArray(parsed.notes)) {
    throw new Error(`${NOTE_FILE} must hold exactly { notes: [...] }`);
  }
  const ids = new Set<string>();
  for (const [i, value] of parsed.notes.entries()) {
    const where = `${NOTE_FILE} note ${i}`;
    const keys = ['id', 'author_id', 'body', 'created_at', 'week_key', 'revealed_at'];
    if (!isRecord(value) || !exactKeys(value, keys)) throw new Error(`${where} must contain exactly ${keys.join(', ')}`);
    if (typeof value.id !== 'string' || !value.id || ids.has(value.id)) throw new Error(`${where} has a missing or repeated id`);
    if (typeof value.author_id !== 'string' || !value.author_id) throw new Error(`${where} has no author`);
    if (typeof value.body !== 'string' || value.body === '') throw new Error(`${where} holds no words`);
    if (!iso(value.created_at)) throw new Error(`${where} is malformed`);
    if (typeof value.week_key !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value.week_key)) throw new Error(`${where} names no week`);
    if (!isoOrNull(value.revealed_at)) throw new Error(`${where} is malformed`);
    if (value.revealed_at !== null && value.revealed_at < value.created_at) {
      throw new Error(`${where} was revealed before it was dropped`);
    }
    ids.add(value.id);
    db.query(
      'INSERT INTO thanks_notes (id, author_id, body, created_at, week_key, revealed_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(value.id, value.author_id, value.body, value.created_at, value.week_key, value.revealed_at);
  }
}
