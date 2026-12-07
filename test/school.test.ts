// The School Sheets: build, check, ring, and the XLS import (pure parse).
import { afterEach, describe, expect, test } from 'bun:test';
import { setSystemTime } from 'bun:test';
import { createApp } from '../server/app.ts';
import { seedUsers, userId } from '../server/seed.ts';
import { COOKIE } from '../server/auth.ts';
import { sha256 } from '../server/lib/ids.ts';
import { parseSchoolXlsx } from '../server/modules/school/import.ts';
import { buildSheet, mondayOf, dueDayOf, thisWeekOf } from '../server/modules/school/school.ts';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

afterEach(() => setSystemTime());

/** Tuesday, December 1 2026 — this week's Monday is 2026-11-30. */
const TUESDAY = new Date('2026-12-01T12:00:00.000Z');

type Sheet = {
  id: string;
  student: { id: string; name: string };
  week_of: string;
  due_day: string;
  items: { id: string; subject: string; cells: { id: string; label: string; done: boolean; done_by: string | null }[] }[];
  cells_total: number;
  cells_done: number;
  progress: number;
};

function house(at: Date = TUESDAY) {
  setSystemTime(at);
  const app = createApp(':memory:');
  seedUsers(app.db);
  const session = (name: string) => {
    const raw = crypto.randomUUID();
    app.db.query("INSERT INTO sessions(id,user_id,created_at,expires_at) VALUES (?,?,?,'2099-01-01')").run(
      sha256(raw), userId(name), new Date().toISOString());
    return `${COOKIE}=${raw}`;
  };
  const call = (name: string, path: string, method = 'GET', body?: unknown) =>
    app.fetch(new Request(`http://burrow.local${path}`, {
      method,
      headers: { host: 'burrow.local', 'content-type': 'application/json', cookie: session(name) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }));
  return { app, call };
}

const WEEK = '2026-11-30';

// The demo roster (data/family.json) seeds the names the tests run against;
// Toby lives only in the parser fixture's title, never in the DB.
const KID = 'Maya';
const OTHER_KID = 'Nora';
const PARENT = 'Sam';

function kidSheet() {
  return {
    subject: 'Math-U-See Zeta',
    goal: '1 Lesson/Week',
    this_week: 'Lesson 13',
    cells: ['13A', '13B', '13C', '13D', 'T'],
  };
}

describe('the school sheets', () => {
  test('week math: Monday keys, Thursday due', () => {
    expect(mondayOf('2026-12-02')).toBe('2026-11-30'); // Wednesday back to Monday
    expect(mondayOf('2026-11-30')).toBe('2026-11-30'); // Monday itself
    expect(mondayOf('2026-12-06')).toBe('2026-11-30'); // Sunday of the same week
    expect(dueDayOf('2026-11-30')).toBe('2026-12-03'); // Thursday
    expect(thisWeekOf(TUESDAY)).toBe('2026-11-30');
    expect(() => mondayOf('2026-02-30')).toThrow(); // not a real day
  });

  test('a parent builds the week; the student sees and checks it', async () => {
    const h = house();
    const built = await h.call(PARENT, '/api/m/school/build', 'POST', {
      student: userId(KID),
      week: WEEK,
      grade: '6th Grade',
      items: [kidSheet(), { subject: 'Art History · Co-Op', goal: 'Hopewell Co-Op', cells: ['C', 'H'] }],
    });
    expect(built.status).toBe(200);
    const sheet = (await built.json()) as { sheet: Sheet };
    expect(sheet.sheet.cells_total).toBe(7);
    expect(sheet.sheet.due_day).toBe('2026-12-03');

    // The student sees their own sheet, unchecked.
    const mine = await h.call(KID, '/api/m/school/sheet');
    const view = (await mine.json()) as { sheet: Sheet | null };
    expect(view.sheet!.student.name).toBe(KID);
    expect(view.sheet!.cells_done).toBe(0);

    // The student checks a cell; the ring follows.
    const cellId = view.sheet!.items[0]!.cells[0]!.id;
    expect((await h.call(KID, `/api/m/school/cells/${cellId}/check`, 'POST')).status).toBe(200);
    const after = await (await h.call(KID, '/api/m/school/sheet')).json() as { sheet: Sheet | null };
    expect(after.sheet!.cells_done).toBe(1);
    expect(after.sheet!.progress).toBe(14); // 1/7 rounds to 14
    expect(after.sheet!.items[0]!.cells[0]!.done).toBe(true);

    // Another kid cannot uncheck this student's cell.
    expect((await h.call(OTHER_KID, `/api/m/school/cells/${cellId}/uncheck`, 'POST')).status).toBe(403);
    // The student's own uncheck, and a parent's, both work.
    expect((await h.call(PARENT, `/api/m/school/cells/${cellId}/uncheck`, 'POST')).status).toBe(200);
    const last = await (await h.call(KID, '/api/m/school/sheet')).json() as { sheet: Sheet | null };
    expect(last.sheet!.cells_done).toBe(0);
  });

  test('only a parent builds; a kid cannot', async () => {
    const h = house();
    const res = await h.call(KID, '/api/m/school/build', 'POST', {
      student: userId(KID), week: WEEK, items: [kidSheet()],
    });
    expect(res.status).toBe(403);
    expect((await (await h.call(PARENT, '/api/m/school/sheet')).json() as { sheet: Sheet | null }).sheet).toBeNull();
  });

  test('a parent checks a subject for Dad’s Friday review; a kid cannot', async () => {
    const h = house();
    await h.call(PARENT, '/api/m/school/build', 'POST', {
      student: userId(KID), week: WEEK, grade: null, items: [kidSheet()],
    });
    const view = await (await h.call(KID, '/api/m/school/sheet')).json() as { sheet: { items: { id: string }[] } };
    const itemId = view.sheet.items[0]!.id;
    // the student cannot Dad-check their own subject
    expect((await h.call(KID, `/api/m/school/items/${itemId}/dad-check`, 'POST')).status).toBe(403);
    // the parent can, and the view carries it
    expect((await h.call(PARENT, `/api/m/school/items/${itemId}/dad-check`, 'POST')).status).toBe(200);
    const after = await (await h.call(KID, '/api/m/school/sheet')).json() as { sheet: { items: { dad_checked: boolean; dad_by: string | null }[] } };
    expect(after.sheet.items[0]!.dad_checked).toBe(true);
    expect(after.sheet.items[0]!.dad_by).toBeTruthy(); // the family's display name for the parent, like a cell's done_by
    // and the parent can take it back
    expect((await h.call(PARENT, `/api/m/school/items/${itemId}/dad-uncheck`, 'POST')).status).toBe(200);
    const last = await (await h.call(KID, '/api/m/school/sheet')).json() as { sheet: { items: { dad_checked: boolean }[] } };
    expect(last.sheet.items[0]!.dad_checked).toBe(false);
  });

  test('the xlsx import parses a week workbook', () => {
    // The real family workbook never ships in the repo (kids' names); the
    // checked-in fixture carries Toby's sheet in the same shape.
    const bytes = new Uint8Array(readFileSync(join(import.meta.dir, 'fixtures', 'school-sample.xlsx')));
    const imports = parseSchoolXlsx(bytes);
    expect(imports.length).toBe(1); // the fixture holds Toby's sheet
    const parsed = imports.find((one) => one.student === 'Toby');
    expect(parsed).toBeTruthy();
    expect(parsed!.weekOf).toBe('2026-11-30');
    const math = parsed!.items.find((item) => item.subject.includes('Zeta'));
    expect(math!.cells).toEqual(['13A', '13B', '13C', '13D', 'T']);
    const coOp = parsed!.items.find((item) => item.subject === 'Art History');
    expect(coOp!.cells).toEqual(['C', 'H']);
  });

  test('a rebuild replaces only while nothing is checked', async () => {
    const h = house();
    const one = await h.call(PARENT, '/api/m/school/build', 'POST', {
      student: userId(KID), week: WEEK, grade: null, items: [kidSheet()],
    });
    expect(one.status).toBe(200);
    // the student checks a cell: the sheet is now theirs, not the paper's
    const view = await (await h.call(KID, '/api/m/school/sheet')).json() as { sheet: Sheet };
    const cellId = view.sheet.items[0]!.cells[0]!.id;
    await h.call(KID, `/api/m/school/cells/${cellId}/check`, 'POST');
    // a rebuild of a week with work done on it REFUSES: the import never
    // destroys a student's check-offs
    const two = await h.call(PARENT, '/api/m/school/build', 'POST', {
      student: userId(KID), week: WEEK, grade: null,
      items: [kidSheet(), { subject: 'Mystery of History II', cells: ['37', '38', '39'] }],
    });
    expect(two.status).toBe(409);
    // the checked cell stands
    const after = await (await h.call(KID, '/api/m/school/sheet')).json() as { sheet: Sheet };
    expect(after.sheet.cells_done).toBe(1);
  });
});