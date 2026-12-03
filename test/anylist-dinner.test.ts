/**
 * The AnyList meal plan mirror (server/modules/grocery/anylist.ts): what counts
 * as a placed day, the joined line a day makes, and who owns a row once the
 * mirror has written it. Every dish, name and day here is made up; no test
 * reaches the network.
 */
import { describe, expect, test } from 'bun:test';
import { openDb, type DB } from '../server/db.ts';
import { allMigrations } from '../server/modules/index.ts';
import { DISH_MAX } from '../server/modules/grocery/dinner.ts';
import {
  applyMealPlan, cleanTitle, isPlaced, planDays, planLine,
} from '../server/modules/grocery/anylist.ts';
import { seedUsers, userId } from '../server/seed.ts';

/** A made-up Wednesday. */
const TODAY = '2026-12-02';

type DinnerRow = { day: string; dish: string; via: string; set_by: string };
const rows = (db: DB) => db.query<DinnerRow, []>('SELECT day, dish, via, set_by FROM grocery_dinners ORDER BY day').all();

describe('the mapping: only a day Dana placed counts', () => {
  test('a placed event is its day\'s UTC midnight; a tap-defaulted pile does not count', () => {
    expect(isPlaced(new Date('2026-12-04T00:00:00.000Z'))).toBe(true);
    expect(isPlaced(new Date('2026-12-02T23:52:23.031Z'))).toBe(false);
  });

  test('the window\'s plan keeps placed events in order and reads a recipe\'s name', () => {
    const window = ['2026-12-02', '2026-12-03'];
    const plan = planDays([
      { date: new Date('2026-12-02T23:52:23.031Z'), title: 'Piled up' }, // undated staging pile
      { date: new Date('2026-12-02T00:00:00.000Z'), title: 'Frito Pie' },
      { date: new Date('2026-12-03T00:00:00.000Z'), title: null, recipe: { name: 'Meatloaf' } },
      { date: new Date('2026-12-04T00:00:00.000Z'), title: 'Outside the window' },
      { date: new Date('2026-12-03T00:00:00.000Z'), title: 'Easy Baklava' },
    ], window);
    expect([...plan.keys()]).toEqual(['2026-12-02', '2026-12-03']);
    expect(plan.get('2026-12-02')).toEqual(['Frito Pie']);
    expect(plan.get('2026-12-03')).toEqual(['Meatloaf', 'Easy Baklava']);
  });

  test('a title is cleaned for the wall and never written twice', () => {
    expect(cleanTitle(' 🌮 Frito\u00A0Pie\t\t🍖 ')).toBe('Frito Pie');
    const plan = planDays([
      { date: new Date('2026-12-02T00:00:00.000Z'), title: 'Frito Pie' },
      { date: new Date('2026-12-02T00:00:00.000Z'), title: 'Frito Pie' },
      { date: new Date('2026-12-02T00:00:00.000Z'), title: ' \u200B ' },
    ], ['2026-12-02']);
    expect(plan.get('2026-12-02')).toEqual(['Frito Pie']);
  });

  test('the line joins a day and ends at DISH_MAX letters, never over a word', () => {
    expect(planLine(['Meatloaf', 'Easy Baklava'])).toBe('Meatloaf · Easy Baklava');
    const long = planLine([`${'sweet'.repeat(30)} pie`, 'a plain dessert']);
    expect([...long].length).toBeLessThanOrEqual(DISH_MAX);
    expect(long.endsWith('…')).toBe(true);
    expect(long).not.toMatch(/sweet\s+pie/);
  });
});

describe('the merge: the mirror owns only its own rows', () => {
  test('it writes her plan, clears its own empty days, and leaves a person\'s word standing', () => {
    const db = openDb(':memory:', allMigrations());
    seedUsers(db);
    const add = (day: string, dish: string, via: string, setBy: string) => db.query(
      'INSERT INTO grocery_dinners (day, dish, via, set_by, set_at) VALUES (?, ?, ?, ?, ?)',
    ).run(day, dish, via, setBy, '2026-12-01T12:00:00.000Z');

    // A parent typed tonight's line on a phone; the mirror must not touch it.
    add(TODAY, 'Mom\'s own soup', 'phone', userId('Alex'));
    // A line the mirror wrote yesterday that her plan no longer carries.
    add('2026-12-05', 'Old mirrored chili', 'anylist', userId('Sam'));
    // Pat heard one; that word stands too.
    add('2026-12-06', 'Said to Pat', 'voice', userId('Alex'));

    const plan = new Map([['2026-12-04', ['Meatloaf', 'Easy Baklava']], ['2026-12-06', ['Never mind']]]);
    const outcome = applyMealPlan(db, TODAY, plan, userId('Sam'));

    expect(outcome).toEqual({ written: 1, cleared: 1 });
    expect(rows(db)).toEqual([
      { day: TODAY, dish: 'Mom\'s own soup', via: 'phone', set_by: userId('Alex') },
      { day: '2026-12-04', dish: 'Meatloaf · Easy Baklava', via: 'anylist', set_by: userId('Sam') },
      { day: '2026-12-06', dish: 'Said to Pat', via: 'voice', set_by: userId('Alex') },
    ]);

    // The next pass over the same plan changes nothing.
    expect(applyMealPlan(db, TODAY, plan, userId('Sam'))).toEqual({ written: 0, cleared: 0 });
  });

  test('a mirror row a parent replaced on the phone is the parent\'s from then on', () => {
    const db = openDb(':memory:', allMigrations());
    seedUsers(db);
    db.query('INSERT INTO grocery_dinners (day, dish, via, set_by, set_at) VALUES (?, ?, ?, ?, ?)')
      .run(TODAY, 'Old mirrored chili', 'anylist', userId('Sam'), '2026-12-01T12:00:00.000Z');
    db.query("UPDATE grocery_dinners SET dish = ?, via = 'phone', set_by = ? WHERE day = ?")
      .run("Mom's own soup", userId('Alex'), TODAY);

    const plan = new Map([[TODAY, ['Her new plan']]]);
    expect(applyMealPlan(db, TODAY, plan, userId('Sam'))).toEqual({ written: 0, cleared: 0 });
    expect(rows(db)).toEqual([{ day: TODAY, dish: 'Mom\'s own soup', via: 'phone', set_by: userId('Alex') }]);
  });
});
