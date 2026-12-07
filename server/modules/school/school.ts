/**
 * THE SCHOOL SHEETS — the weekly assignment sheets, on the wall and phones.
 *
 * One sheet per student per week: subject rows carrying their check-off
 * cells verbatim from the paper ('13A', '13B', 'C', 'H', 'T'). A student
 * checks a cell at the wall behind their own Tasks PIN (the same four digits
 * as a chore) or signed in on a phone; a parent can check or uncheck any
 * cell. Everything is due Thursday night, so the wall shows each student's
 * progress ring the same way chores do, and a parent's Friday view flags
 * whatever is left.
 *
 * - Sheets are BUILT by a parent: by hand on the portal, or from the XLS the
 *   family already authors (`import.ts` runs the parse; `bun run school:load`
 *   is the one command). A re-import for the same week REPLACES that week's
 *   items wholesale before any cell is checked — never after: the week's
 *   check-offs are the student's work, and an import never destroys them.
 * - The wall card shows one student at a time (subject + cells + ring); the
 *   phone shows the signed-in student's own sheet stacked like the paper.
 * - Export: `school/sheets.json`, every sheet ever, in the durable export.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { audit } from '../../audit.ts';
import { getUser } from '../../actor.ts';
import type { Actor } from '../../auth.ts';
import type { DB } from '../../db.ts';
import { badRequest, forbidden, HttpError, json, notFound } from '../../lib/http.ts';
import { rid } from '../../lib/ids.ts';
import { inNets } from '../../lib/nets.ts';
import { maskGuest } from '../../lib/guests.ts';
import { exactKeys, fileText } from '../../lib/restore.ts';
import type { BurrowModule, Ctx, ExportFile, PanelApiCtx, RestorePeople, Route } from '../../module.ts';
import type { TextNormalization } from '../../lib/text.ts';
import { openWall } from '../tasks/pin.ts';
import { dayKey } from '../scriptorium/day.ts';

export const SCHOOL_KINDS = ['check'] as const;

export type CellRow = {
  id: string;
  item_id: string;
  slot: number;
  label: string;
  done_at: string | null;
  done_by: string | null;
};

export type ItemRow = {
  id: string;
  sheet_id: string;
  seq: number;
  subject: string;
  goal: string | null;
  this_week: string | null;
  /** Dad's Friday subject check-off: when and by whom, or null. */
  dad_at: string | null;
  dad_by: string | null;
};

export type SheetRow = {
  id: string;
  student_id: string;
  week_of: string;
  grade_label: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

export type CellView = {
  id: string;
  slot: number;
  label: string;
  done: boolean;
  done_at: string | null;
  /** Who checked it, in the viewer's words; null when nobody or when a guest. */
  done_by: string | null;
};

export type ItemView = {
  id: string;
  subject: string;
  goal: string | null;
  this_week: string | null;
  /** Dad's Friday subject check-off: true once a parent has checked the subject. */
  dad_checked: boolean;
  dad_at: string | null;
  /** Who checked the subject, in the viewer's words; null when nobody or a guest. */
  dad_by: string | null;
  cells: CellView[];
};

export type SheetView = {
  id: string;
  student: { id: string; name: string };
  week_of: string;
  grade_label: string | null;
  /** The Thursday everything is due by (YYYY-MM-DD). */
  due_day: string;
  items: ItemView[];
  cells_total: number;
  cells_done: number;
  /** Whole percent 0..100, the ring's fill. */
  progress: number;
};

const MAX_SUBJECT = 120;
const MAX_TEXT = 200;
const MAX_LABEL = 40;
const MAX_CELLS = 16;
const MAX_ITEMS = 24;
const SCHOOL_FILE = 'school/sheets.json';

/** Who the audit log names for a wall write: the wall itself, never a person. */
const WALL: Actor = { kind: 'agent', id: 'panel', name: 'Kitchen panel', scopes: [] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/** A YYYY-MM-DD that is real and a Monday; sheets key on their week's Monday. */
export function mondayOf(day: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw badRequest('name a week by its Monday, as 2026-11-30');
  const at = Date.parse(`${day}T00:00:00Z`);
  if (Number.isNaN(at) || new Date(at).toISOString().slice(0, 10) !== day) {
    throw badRequest('name a real day');
  }
  const weekday = new Date(at).getUTCDay(); // 0 Sunday .. 4 Thursday
  const back = (weekday + 6) % 7; // days since Monday
  return new Date(at - back * 86_400_000).toISOString().slice(0, 10);
}

/** The Thursday a Monday's week is due by. */
export function dueDayOf(weekOf: string): string {
  const at = Date.parse(`${weekOf}T00:00:00Z`);
  return new Date(at + 3 * 86_400_000).toISOString().slice(0, 10);
}

function cellsOf(db: DB, itemId: string, viewerId: string | null): CellView[] {
  return db
    .query<CellRow, [string]>('SELECT * FROM school_cells WHERE item_id = ? ORDER BY slot')
    .all(itemId)
    .map((row) => {
      const who = row.done_by ? getUser(db, row.done_by) : null;
      return {
        id: row.id,
        slot: row.slot,
        label: row.label,
        done: row.done_at !== null,
        done_at: row.done_at,
        done_by: who
          ? maskGuest(db, { id: who.id, name: who.name }, viewerId, 'Someone').name ?? who.name
          : null,
      };
    });
}

/** One sheet as one viewer sees it: items in order, cells in slot order, the ring's numbers. */
export function sheetView(db: DB, sheetId: string, viewerId: string | null): SheetView {
  const sheet = db
    .query<SheetRow, [string]>('SELECT * FROM school_sheets WHERE id = ?')
    .get(sheetId);
  if (!sheet) throw notFound('there is no such school sheet');
  const student = getUser(db, sheet.student_id);
  const items = db
    .query<ItemRow, [string]>('SELECT * FROM school_items WHERE sheet_id = ? ORDER BY seq')
    .all(sheetId)
    .map((item) => {
      const dad = item.dad_by ? getUser(db, item.dad_by) : null;
      return {
        id: item.id,
        subject: item.subject,
        goal: item.goal,
        this_week: item.this_week,
        dad_checked: item.dad_at !== null,
        dad_at: item.dad_at,
        dad_by: dad
          ? maskGuest(db, { id: dad.id, name: dad.name }, viewerId, 'Someone').name ?? dad.name
          : null,
        cells: cellsOf(db, item.id, viewerId),
      };
    });
  const cells = items.flatMap((item) => item.cells);
  return {
    id: sheet.id,
    student: {
      id: sheet.student_id,
      name: student
        ? maskGuest(db, { id: student.id, name: student.name }, viewerId, 'Someone').name ?? student.name
        : 'Someone',
    },
    week_of: sheet.week_of,
    grade_label: sheet.grade_label,
    due_day: dueDayOf(sheet.week_of),
    items,
    cells_total: cells.length,
    cells_done: cells.filter((cell) => cell.done).length,
    progress: cells.length === 0 ? 0 : Math.round((100 * cells.filter((cell) => cell.done).length) / cells.length),
  };
}

/** The sheet for one student and week, or null when none was ever made. */
export function sheetFor(db: DB, studentId: string, weekOf: string): SheetRow | null {
  return (
    db
      .query<SheetRow, [string, string]>(
        'SELECT * FROM school_sheets WHERE student_id = ? AND week_of = ?',
      )
      .get(studentId, weekOf) ?? null
  );
}

/** This week's Monday, in BURROW_TZ. */
export function thisWeekOf(at: Date = new Date()): string {
  return mondayOf(dayKey(at));
}

// ── building: a parent's write, whole-sheet ─────────────────────────────────

export type BuildItem = { subject: string; goal?: string | null; this_week?: string | null; cells: string[] };

/** A parent's one write: the sheet's whole content, replaced in one transaction. */
export function buildSheet(
  db: DB,
  studentId: string,
  weekOf: string,
  grade: string | null,
  items: BuildItem[],
  by: string,
): string {
  const student = getUser(db, studentId);
  if (!student) throw notFound('there is no such student');
  const week = mondayOf(weekOf);
  if (!Array.isArray(items) || items.length === 0) throw badRequest('a sheet holds at least one subject');
  if (items.length > MAX_ITEMS) throw badRequest(`a sheet holds at most ${MAX_ITEMS} subjects`);
  const iso = new Date().toISOString();
  const id = rid('sch');
  db.transaction(() => {
    // A rebuild REPLACES the week's sheet while nothing is checked: the paper
    // version is authoritative. The moment one cell is checked the sheet is
    // the student's week, and a rebuild REFUSES (409) — the import never
    // destroys a student's check-offs. A parent edits that week on the
    // portal instead.
    const existing = sheetFor(db, studentId, week);
    if (existing) {
      const done = db
        .query<{ n: number }, [string]>(
          'SELECT COUNT(*) AS n FROM school_cells c JOIN school_items i ON c.item_id = i.id WHERE i.sheet_id = ? AND c.done_at IS NOT NULL',
        )
        .get(existing.id)!.n;
      if (done > 0) {
        throw new HttpError(409, 'this week already has schoolwork checked off: the sheet is the student\u2019s; edit it on the portal instead of re-importing');
      }
      db.query('DELETE FROM school_sheets WHERE id = ?').run(existing.id);
    }
    db.query(
      'INSERT INTO school_sheets (id, student_id, week_of, grade_label, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).run(id, studentId, week, grade, by, iso, iso);
    let seq = 1;
    for (const item of items) {
      if (!isRecord(item) || typeof item.subject !== 'string' || item.subject.trim() === '') {
        throw badRequest('a subject row is a name and its cells');
      }
      const subject = item.subject.trim().slice(0, MAX_SUBJECT);
      const goal = typeof item.goal === 'string' && item.goal.trim() !== '' ? item.goal.trim().slice(0, MAX_TEXT) : null;
      const thisWeek =
        typeof item.this_week === 'string' && item.this_week.trim() !== ''
          ? item.this_week.trim().slice(0, MAX_TEXT)
          : null;
      const labels = (Array.isArray(item.cells) ? item.cells : [])
        .filter((cell): cell is string => typeof cell === 'string' && cell.trim() !== '')
        .map((cell) => cell.trim().slice(0, MAX_LABEL));
      if (labels.length > MAX_CELLS) throw badRequest(`a subject holds at most ${MAX_CELLS} cells`);
      const itemId = rid('sit');
      db.query(
        'INSERT INTO school_items (id, sheet_id, seq, subject, goal, this_week) VALUES (?, ?, ?, ?, ?, ?)',
      ).run(itemId, id, seq++, subject, goal, thisWeek);
      let slot = 1;
      for (const label of labels) {
        db.query('INSERT INTO school_cells (id, item_id, slot, label) VALUES (?, ?, ?, ?)').run(
          rid('scl'),
          itemId,
          slot++,
          label,
        );
      }
    }
  }).immediate();
  return id;
}

// ── checking ────────────────────────────────────────────────────────────────

function cellRow(db: DB, cellId: string): CellRow | null {
  return db.query<CellRow, [string]>('SELECT * FROM school_cells WHERE id = ?').get(cellId) ?? null;
}

function cellOwner(db: DB, cellId: string): { student_id: string; week_of: string } | null {
  const row = db
    .query<{ student_id: string; week_of: string }, [string]>(
      'SELECT s.student_id, s.week_of FROM school_sheets s JOIN school_items i ON i.sheet_id = s.id JOIN school_cells c ON c.item_id = i.id WHERE c.id = ?',
    )
    .get(cellId);
  return row ?? null;
}

/** Whether the actor may check or uncheck this cell: their own sheet, or a parent's. */
function mayCheck(db: DB, cellId: string, viewer: { id: string; role: string }): boolean {
  const owner = cellOwner(db, cellId);
  if (!owner) return false;
  return viewer.role === 'admin' || owner.student_id === viewer.id;
}

function setCell(db: DB, cellId: string, done: boolean, by: string, at: Date): void {
  db.transaction(() => {
    if (done) {
      db.query('UPDATE school_cells SET done_at = ?, done_by = ? WHERE id = ?').run(
        at.toISOString(),
        by,
        cellId,
      );
    } else {
      db.query('UPDATE school_cells SET done_at = NULL, done_by = NULL WHERE id = ?').run(cellId);
    }
  }).immediate();
}

// ── Dad's Friday check: a parent checks a whole subject ──────────────────────

function itemRow(db: DB, itemId: string): ItemRow | null {
  return db.query<ItemRow, [string]>('SELECT * FROM school_items WHERE id = ?').get(itemId) ?? null;
}

function setDad(db: DB, itemId: string, checked: boolean, by: string, at: Date): void {
  db.transaction(() => {
    if (checked) {
      db.query('UPDATE school_items SET dad_at = ?, dad_by = ? WHERE id = ?').run(
        at.toISOString(),
        by,
        itemId,
      );
    } else {
      db.query('UPDATE school_items SET dad_at = NULL, dad_by = NULL WHERE id = ?').run(itemId);
    }
  }).immediate();
}

// ── the acting viewer ───────────────────────────────────────────────────────

function viewerOf(ctx: Ctx): { id: string; role: string } | null {
  const actor = ctx.actor as unknown as { kind: string; user?: { id: string; role: string } };
  if (actor && actor.kind === 'user' && actor.user) return { id: actor.user.id, role: actor.user.role };
  return null;
}

// ── routes ──────────────────────────────────────────────────────────────────

/** GET /sheet?student=<id>&week=<YYYY-MM-DD> — the sheet, or { sheet: null }. */
const getSheet: Route['handler'] = (ctx) => {
  const viewer = viewerOf(ctx);
  const student = ctx.url.searchParams.get('student');
  const week = ctx.url.searchParams.get('week');
  const weekOf = week ? mondayOf(week) : thisWeekOf();
  const who = student ?? viewer?.id ?? null;
  if (!who) return { sheet: null, week_of: weekOf };
  const sheet = sheetFor(ctx.db, who, weekOf);
  return { sheet: sheet ? sheetView(ctx.db, sheet.id, viewer?.id ?? null) : null, week_of: weekOf };
};

export const SCHOOL_ROUTES: Route[] = [
  { method: 'GET', path: '/sheet', scope: 'school:read', handler: getSheet },
  {
    method: 'POST',
    path: '/build',
    scope: 'school:write',
    admin: true,
    handler: async (ctx) => {
      const body = await ctx.body<{
        student?: unknown;
        week?: unknown;
        grade?: unknown;
        items?: unknown;
      }>();
      const student = typeof body.student === 'string' ? body.student : '';
      if (!student) throw badRequest('name the student');
      const week = typeof body.week === 'string' ? body.week : thisWeekOf();
      const grade = typeof body.grade === 'string' && body.grade.trim() !== '' ? body.grade.trim() : null;
      const id = buildSheet(ctx.db, student, week, grade, body.items as BuildItem[], ctx.actor.kind === 'user' ? ctx.actor.user.id : '');
      audit(ctx.db, ctx.actor, 'school.sheet.build', id, {});
      return { sheet: sheetView(ctx.db, id, null) };
    },
  },
  {
    method: 'POST',
    path: '/cells/:id/check',
    scope: 'school:write',
    handler: async (ctx) => {
      const viewer = viewerOf(ctx);
      if (!viewer) throw forbidden('check your own work signed in');
      const id = ctx.params.id!;
      if (!mayCheck(ctx.db, id, viewer)) throw forbidden('this sheet is not yours to check');
      if (!cellRow(ctx.db, id)) throw notFound('there is no such cell');
      setCell(ctx.db, id, true, viewer.id, new Date());
      audit(ctx.db, ctx.actor, 'school.cell.check', id, {});
      return { ok: true };
    },
  },
  {
    method: 'POST',
    path: '/cells/:id/uncheck',
    scope: 'school:write',
    handler: async (ctx) => {
      const viewer = viewerOf(ctx);
      if (!viewer) throw forbidden('check your own work signed in');
      const id = ctx.params.id!;
      if (!mayCheck(ctx.db, id, viewer)) throw forbidden('this sheet is not yours to uncheck');
      if (!cellRow(ctx.db, id)) throw notFound('there is no such cell');
      setCell(ctx.db, id, false, viewer.id, new Date());
      audit(ctx.db, ctx.actor, 'school.cell.uncheck', id, {});
      return { ok: true };
    },
  },
  {
    method: 'POST',
    path: '/items/:id/dad-check',
    scope: 'school:write',
    admin: true,
    handler: async (ctx) => {
      const viewer = viewerOf(ctx);
      if (!viewer) throw forbidden('a parent checks a subject signed in');
      const id = ctx.params.id!;
      if (!itemRow(ctx.db, id)) throw notFound('there is no such subject');
      setDad(ctx.db, id, true, viewer.id, new Date());
      audit(ctx.db, ctx.actor, 'school.item.dad_check', id, {});
      return { ok: true };
    },
  },
  {
    method: 'POST',
    path: '/items/:id/dad-uncheck',
    scope: 'school:write',
    admin: true,
    handler: async (ctx) => {
      const viewer = viewerOf(ctx);
      if (!viewer) throw forbidden('a parent checks a subject signed in');
      const id = ctx.params.id!;
      if (!itemRow(ctx.db, id)) throw notFound('there is no such subject');
      setDad(ctx.db, id, false, viewer.id, new Date());
      audit(ctx.db, ctx.actor, 'school.item.dad_uncheck', id, {});
      return { ok: true };
    },
  },
];

// ── the wall ─────────────────────────────────────────────────────────────────

/** The wall's writes answer only the wall's own networks; unset, nobody's. */
function fromTheWall(ip: string): void {
  if (!inNets(ip, process.env.BURROW_WALL_NETS)) throw forbidden('school is checked at the kitchen wall');
}

/**
 * The wall's school routes, login-free: read a sheet, and check/uncheck a
 * cell behind the student's own Tasks PIN (the same four digits as a chore).
 */
export async function schoolPanelApi(ctx: PanelApiCtx): Promise<Response | null> {
  const { db, subPath, method } = ctx;
  if (subPath === '/sheet' && method === 'GET') {
    const url = new URL(ctx.req.url);
    const student = url.searchParams.get('student');
    const week = url.searchParams.get('week');
    const weekOf = week ? mondayOf(week) : thisWeekOf();
    const who = student ?? null;
    const sheet = who ? sheetFor(db, who, weekOf) : null;
    return json({ sheet: sheet ? sheetView(db, sheet.id, null) : null, week_of: weekOf });
  }
  if (subPath === '/open' && method === 'POST') {
    fromTheWall(ctx.ip);
    const body = await ctx.body<{ student?: unknown; pin?: unknown }>();
    if (typeof body.student !== 'string' || !body.student) throw badRequest('name whose sheet');
    if (typeof body.pin !== 'string') throw badRequest('a PIN is four digits');
    const opened = await openWall(db, body.student, body.pin);
    if (!opened || typeof opened !== 'object' || !('state' in opened) || opened.state !== 'open') {
      return json({ refused: opened ?? { state: 'wrong_pin' } });
    }
    const wall = opened as unknown as { user_id: string };
    const sheet = sheetFor(db, body.student, thisWeekOf());
    if (!sheet) return json({ sheet: null });
    // The student opens their own sheet; a parent's PIN opens any student's.
    const student = getUser(db, body.student);
    if (!student) throw notFound('there is no such student');
    if (student.id !== wall.user_id && student.role !== 'admin') {
      return json({ refused: { state: 'wrong_pin' } });
    }
    return json({ sheet: sheetView(db, sheet.id, null) });
  }
  if ((subPath === '/check' || subPath === '/uncheck') && method === 'POST') {
    fromTheWall(ctx.ip);
    const body = await ctx.body<{ student?: unknown; pin?: unknown; cell?: unknown }>();
    if (typeof body.student !== 'string' || !body.student) throw badRequest('name whose sheet');
    if (typeof body.pin !== 'string') throw badRequest('a PIN is four digits');
    const opened = await openWall(db, body.student, body.pin);
    if (!opened || typeof opened !== 'object' || !('state' in opened) || opened.state !== 'open') {
      return json({ refused: opened ?? { state: 'wrong_pin' } });
    }
    const wall = opened as unknown as { wall_session: string; user_id: string };
    if (typeof body.cell !== 'string' || !body.cell) throw badRequest('name the cell');
    if (!mayCheck(db, body.cell, { id: wall.user_id, role: 'member' })) {
      throw forbidden('this sheet is not yours to check');
    }
    setCell(db, body.cell, subPath === '/check', wall.user_id, new Date());
    audit(db, WALL, subPath === '/check' ? 'school.cell.check' : 'school.cell.uncheck', body.cell, {
      at: 'wall',
    });
    return json({ ok: true });
  }
  return null;
}

// ── export / restore ─────────────────────────────────────────────────────────

type ExportedCell = Omit<CellRow, never>;
type ExportedItem = Omit<ItemRow, never> & { cells: ExportedCell[] };
type ExportedSheet = Omit<SheetRow, never> & { items: ExportedItem[] };

/** `school/sheets.json`: every sheet ever, every column, in the durable export. */
export function exportSchool(db: DB): ExportFile[] {
  const sheets = db.query<SheetRow, []>('SELECT * FROM school_sheets ORDER BY week_of, student_id').all();
  if (sheets.length === 0) return [];
  const out: ExportedSheet[] = sheets.map((sheet) => ({
    ...sheet,
    items: db
      .query<ItemRow, [string]>('SELECT * FROM school_items WHERE sheet_id = ? ORDER BY seq')
      .all(sheet.id)
      .map((item) => ({
        ...item,
        cells: db
          .query<CellRow, [string]>('SELECT * FROM school_cells WHERE item_id = ? ORDER BY slot')
          .all(item.id),
      })),
  }));
  return [{ path: SCHOOL_FILE, content: JSON.stringify({ sheets: out }, null, 2) + '\n' }];
}

const iso = (value: unknown): value is string =>
  typeof value === 'string' && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString() === value;

/** Read `school/sheets.json` back, exactly. */
export function restoreSchool(db: DB, files: readonly ExportFile[]): void {
  if (!files.some((file) => file.path === SCHOOL_FILE)) return;
  const content = fileText(files, SCHOOL_FILE);
  if (content === undefined) throw new Error(`${SCHOOL_FILE} is not a plain file`);
  const parsed: unknown = JSON.parse(content);
  if (!isRecord(parsed) || !exactKeys(parsed, ['sheets']) || !Array.isArray(parsed.sheets)) {
    throw new Error(`${SCHOOL_FILE} must hold exactly { sheets: [...] }`);
  }
  const ids = new Set<string>();
  for (const [i, value] of parsed.sheets.entries()) {
    const where = `${SCHOOL_FILE} sheet ${i}`;
    const keys = ['id', 'student_id', 'week_of', 'grade_label', 'created_by', 'created_at', 'updated_at', 'items'];
    if (!isRecord(value) || !exactKeys(value, keys)) throw new Error(`${where} must contain exactly ${keys.join(', ')}`);
    const sheet = value as unknown as { id: string; student_id: string; week_of: string; grade_label: string | null; created_by: string | null; created_at: string; updated_at: string; items: unknown[] };
    if (!sheet.id || ids.has(sheet.id)) throw new Error(`${where} has a missing or repeated id`);
    if (!sheet.student_id) throw new Error(`${where} names no student`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(sheet.week_of) || sheet.week_of !== mondayOf(sheet.week_of)) {
      throw new Error(`${where} names a week that is not a Monday`);
    }
    if (!(sheet.grade_label === null || typeof sheet.grade_label === 'string')) throw new Error(`${where} is malformed`);
    if (!(sheet.created_by === null || typeof sheet.created_by === 'string')) throw new Error(`${where} is malformed`);
    if (!iso(sheet.created_at) || !iso(sheet.updated_at)) throw new Error(`${where} is malformed`);
    ids.add(sheet.id);
    db.query(
      'INSERT INTO school_sheets (id, student_id, week_of, grade_label, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
    ).run(sheet.id, sheet.student_id, sheet.week_of, sheet.grade_label, sheet.created_by, sheet.created_at, sheet.updated_at);
    const itemIds = new Set<string>();
    let lastSeq = 0;
    for (const [j, rawItem] of sheet.items.entries()) {
      const at = `${where} item ${j}`;
      // Dad's Friday subject check-off rides on items (002_dad_check.sql); an
      // export from before the column existed carries neither, and restores
      // as never-checked.
      const dadAt = isRecord(rawItem) && 'dad_at' in rawItem ? (rawItem as Record<string, unknown>).dad_at : null;
      const dadBy = isRecord(rawItem) && 'dad_by' in rawItem ? (rawItem as Record<string, unknown>).dad_by : null;
      const bareItem = isRecord(rawItem) ? { ...rawItem } : rawItem;
      if (isRecord(bareItem)) {
        delete (bareItem as Record<string, unknown>).dad_at;
        delete (bareItem as Record<string, unknown>).dad_by;
      }
      const itemKeys = ['id', 'sheet_id', 'seq', 'subject', 'goal', 'this_week', 'cells'];
      if (!isRecord(bareItem) || !exactKeys(bareItem, itemKeys)) throw new Error(`${at} must contain exactly ${itemKeys.join(', ')}`);
      const item = bareItem as unknown as { id: string; sheet_id: string; seq: number; subject: string; goal: string | null; this_week: string | null; cells: unknown[] };
      if (!(dadAt === null || (iso(dadAt) && dadBy)) || !(dadBy === null || typeof dadBy === 'string')) {
        throw new Error(`${at} is malformed`);
      }
      if (!item.id || itemIds.has(item.id)) throw new Error(`${at} has a missing or repeated id`);
      if (item.sheet_id !== sheet.id) throw new Error(`${at} names another sheet`);
      if (!Number.isInteger(item.seq) || item.seq <= lastSeq) throw new Error(`${at} is out of order`);
      if (typeof item.subject !== 'string' || item.subject === '') throw new Error(`${at} names no subject`);
      if (!(item.goal === null || typeof item.goal === 'string')) throw new Error(`${at} is malformed`);
      if (!(item.this_week === null || typeof item.this_week === 'string')) throw new Error(`${at} is malformed`);
      itemIds.add(item.id);
      lastSeq = item.seq;
      db.query(
        'INSERT INTO school_items (id, sheet_id, seq, subject, goal, this_week, dad_at, dad_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      ).run(item.id, item.sheet_id, item.seq, item.subject, item.goal, item.this_week, dadAt as string | null, dadBy as string | null);
      const cellIds = new Set<string>();
      let lastSlot = 0;
      for (const [k, rawCell] of item.cells.entries()) {
        const where2 = `${at} cell ${k}`;
        const cellKeys = ['id', 'item_id', 'slot', 'label', 'done_at', 'done_by'];
        if (!isRecord(rawCell) || !exactKeys(rawCell, cellKeys)) throw new Error(`${where2} must contain exactly ${cellKeys.join(', ')}`);
        const cell = rawCell as unknown as { id: string; item_id: string; slot: number; label: string; done_at: string | null; done_by: string | null };
        if (!cell.id || cellIds.has(cell.id)) throw new Error(`${where2} has a missing or repeated id`);
        if (cell.item_id !== item.id) throw new Error(`${where2} names another item`);
        if (!Number.isInteger(cell.slot) || cell.slot <= lastSlot) throw new Error(`${where2} is out of order`);
        if (typeof cell.label !== 'string' || cell.label === '') throw new Error(`${where2} holds no label`);
        if (!(iso(cell.done_at) && cell.done_by) && !(cell.done_at === null && cell.done_by === null)) {
          throw new Error(`${where2} is malformed`);
        }
        cellIds.add(cell.id);
        lastSlot = cell.slot;
        db.query(
          'INSERT INTO school_cells (id, item_id, slot, label, done_at, done_by) VALUES (?, ?, ?, ?, ?, ?)',
        ).run(cell.id, cell.item_id, cell.slot, cell.label, cell.done_at, cell.done_by);
      }
    }
  }
}

// ── the module ──────────────────────────────────────────────────────────────

import { parseSchoolXlsx, schoolImport } from './import.ts';

export const school: BurrowModule = {
  id: 'school',
  title: 'The School Sheets',
  nav: { label: 'School', glyph: 'school', href: '/school', order: 36 },

  migrations: [
    {
      name: 'school/001_sheets.sql',
      sql: readFileSync(join(import.meta.dir, '001_sheets.sql'), 'utf8'),
    },
    {
      name: 'school/002_dad_check.sql',
      sql: readFileSync(join(import.meta.dir, '002_dad_check.sql'), 'utf8'),
    },
  ],

  routes: SCHOOL_ROUTES,

  /** The personal home screen: the signed-in student's own week, one glance. */
  widget: (ctx) => {
    const weekOf = thisWeekOf(ctx.today);
    const sheet = sheetFor(ctx.db, ctx.userId, weekOf);
    if (!sheet) return null;
    const view = sheetView(ctx.db, sheet.id, ctx.userId);
    return {
      week_of: view.week_of,
      due_day: view.due_day,
      cells_total: view.cells_total,
      cells_done: view.cells_done,
      progress: view.progress,
    };
  },

  /**
   * The ambient wall panel. The wall asks with an empty `userId` (app.ts
   * renders the panel for the house, not a person): answer every student's
   * week, each with its own ring, so the wall's school card can show the
   * whole family's schoolwork at a glance. A per-person ask (a widget)
   * answers that one student alone.
   */
  panel: (ctx) => {
    const weekOf = thisWeekOf(ctx.today);
    const sheets = ctx.db
      .query<{ id: string; student_id: string }, [string]>(
        'SELECT id, student_id FROM school_sheets WHERE week_of = ? ORDER BY student_id',
      )
      .all(weekOf);
    return {
      week_of: weekOf,
      sheets: sheets.map((row) => sheetView(ctx.db, row.id, null)),
    };
  },

  panelApi: schoolPanelApi,

  exportContent: (db: DB, text?: TextNormalization): ExportFile[] => exportSchool(db),
  restore: (db: DB, files: readonly ExportFile[], people: RestorePeople, text: TextNormalization): void =>
    restoreSchool(db, files),
};

export { parseSchoolXlsx, schoolImport };