/**
 * ANYLIST: THE MEAL PLAN MIRROR (server-side sync lane).
 *
 * Dana plans dinners in AnyList's meal plan tab, so the wall should read hers
 * rather than wait for a parent to retype them. This lane mirrors her plan
 * into `grocery_dinners` — the dinner card's one and only table — through the
 * same write the routes use (`writeDinnerLane`), never a parallel table.
 *
 * WHAT COUNTS AS PLACED. AnyList's meal-plan calendar carries two kinds of
 * event: one Dana placed on a day (its date is that day's UTC midnight) and
 * one that only defaulted to "now" when a recipe was added without a day
 * (its date is the moment of the tap, and they pile up on today for months).
 * Only exact UTC-midnight dates are her placements; everything else is
 * ignored, so today's staging pile never reads as tonight's dinner.
 *
 * A day with several placements is one joined line ("Meatloaf · Easy
 * Baklava"), at most DISH_MAX letters; a day with none says the wall's own
 * words ("No dinner planned for tonight."), which is an absent row, not a row.
 *
 * WHO OWNS A LINE. The mirror writes rows `via 'anylist'` and only ever
 * replaces or clears rows that are its own. A line typed on a parent's phone
 * or said to Pat is a person's own word and always stands: the sync leaves it
 * alone, and it leaves the wall again only by that same hand.
 *
 * CREDENTIALS live in the burrow `.env` (ANYLIST_USERNAME / ANYLIST_PASSWORD)
 * and are never printed. The client's token cache sits in `var/` with the
 * rest of the server's durable state. A failed read logs and waits for the
 * next tick; the panel is never blocked on it.
 */
import { join } from 'node:path';
import type { Actor } from '../../auth.ts';
import { audit } from '../../audit.ts';
import type { DB } from '../../db.ts';
import { now } from '../../lib/ids.ts';
import { DISH_MAX, dinnerWindow, dishText, houseDayOf, writeDinnerLane } from './dinner.ts';
import AnyList from 'anylist';

/** How often the mirror reads her plan: every fifteen minutes unless the env says otherwise. */
const DEFAULT_POLL_MS = 15 * 60 * 1000;

/** The agent the audit names: never a person, never the credentials. */
const SYNC_ACTOR = {
  kind: 'agent',
  id: 'anylist',
  name: 'AnyList',
  scopes: [],
} as const satisfies Actor;

/** The least of the client library the mapping reads: a placed or defaulted date, a title, or a recipe's name. */
export type MealPlanEvent = { date: Date; title?: string | null; recipe?: { name?: string | null } | null };

// ---------------------------------------------------------------- the mapping

/** A title the wall can draw: spaces collapsed, nothing pictographic or invisible, trimmed. */
export function cleanTitle(value: string): string {
  return value
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{1F1E6}-\u{1F1FF}]/gu, '')
    .replace(/[\p{Cc}\p{Cf}]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** True when a meal-plan event's date is a day Dana placed it on (its UTC midnight), not the moment of a tap. */
export function isPlaced(date: Date): boolean {
  return date.getUTCHours() === 0 && date.getUTCMinutes() === 0 && date.getUTCSeconds() === 0 && date.getUTCMilliseconds() === 0;
}

/**
 * The window's plan, by day: every placed event's clean title, in the order
 * she placed them. An event outside the window, undated or titled with
 * nothing the wall can draw does not appear at all.
 */
export function planDays(events: readonly MealPlanEvent[], window: readonly string[]): Map<string, string[]> {
  const wanted = new Set(window);
  const plan = new Map<string, string[]>();
  for (const event of events) {
    if (!(event.date instanceof Date) || !isPlaced(event.date)) continue;
    const day = event.date.toISOString().slice(0, 10);
    if (!wanted.has(day)) continue;
    // A placed recipe carries no title of its own: its name is the recipe's.
    const title = cleanTitle(String(event.title ?? event.recipe?.name ?? ''));
    if (!title) continue;
    const titles = plan.get(day) ?? [];
    if (!titles.includes(title)) titles.push(title);
    plan.set(day, titles);
  }
  return plan;
}

/** One day's line: its placements joined by a middle dot, at most DISH_MAX letters, never over a word. */
export function planLine(titles: readonly string[]): string {
  const line = titles.join(' · ');
  if ([...line].length <= DISH_MAX) return line;
  const letters = [...line].slice(0, DISH_MAX - 1);
  const cut = letters.lastIndexOf(' ');
  return (cut > 0 ? letters.slice(0, cut) : letters).join('').trimEnd() + '…';
}

// ---------------------------------------------------------------- the merge

/** What one pass changed: how many lines the mirror wrote or cleared. */
export type SyncOutcome = { written: number; cleared: number };

/**
 * Merges her plan into `grocery_dinners` for the whole window: a planned day
 * is written (unless a phone or voice line owns it), an unplanned day clears
 * only the mirror's own row, and every write is audited like a route's.
 */
export function applyMealPlan(db: DB, today: string, plan: ReadonlyMap<string, readonly string[]>, setBy: string): SyncOutcome {
  const outcome: SyncOutcome = { written: 0, cleared: 0 };
  for (const day of dinnerWindow(today)) {
    const titles = plan.get(day);
    const row = db.query<{ dish: string; via: string }, [string]>(
      'SELECT dish, via FROM grocery_dinners WHERE day = ?',
    ).get(day);
    if (!titles || titles.length === 0) {
      if (row?.via === 'anylist') {
        db.query('DELETE FROM grocery_dinners WHERE day = ?').run(day);
        audit(db, SYNC_ACTOR, 'grocery.dinner.sync', day, { via: 'anylist', cleared: true });
        outcome.cleared += 1;
      }
      continue;
    }
    if (row && row.via !== 'anylist') continue; // a person's own word stands
    let dish: string;
    try {
      dish = dishText(planLine(titles));
    } catch {
      continue; // a line the wall cannot draw is never written
    }
    if (row && row.via === 'anylist' && row.dish === dish) continue; // already hers, unchanged
    writeDinnerLane(db, { day, dish, via: 'anylist', set_by: setBy, set_at: now() },
      () => audit(db, SYNC_ACTOR, 'grocery.dinner.sync', day, { via: 'anylist' }));
    outcome.written += 1;
  }
  return outcome;
}

// ---------------------------------------------------------------- the lane

function envName(): string | null {
  const name = process.env.BURROW_ANYLIST_SET_BY;
  return name && name.trim() ? name.trim() : null;
}

/** Whose word the mirrored lines are: the env-named person, else the first enabled grown-up. */
function planSetter(db: DB): string | null {
  const name = envName();
  if (name) {
    const named = db.query<{ id: string }, [string]>(
      "SELECT id FROM users WHERE disabled_at IS NULL AND name = ?",
    ).get(name);
    if (named) return named.id;
  }
  const admin = db.query<{ id: string }, []>(
    "SELECT id FROM users WHERE disabled_at IS NULL AND role = 'admin' ORDER BY sort, name LIMIT 1",
  ).get();
  return admin?.id ?? null;
}

function pollMs(): number {
  const raw = Number(process.env.BURROW_ANYLIST_POLL_MS);
  return Number.isInteger(raw) && raw >= 30_000 ? raw : DEFAULT_POLL_MS;
}

/**
 * Starts the meal plan mirror: one read as the server comes up, then one every
 * poll. Dormant (a log line, no timer) without credentials or a person to
 * credit, and never under `bun test` — the live box runs with demo fallbacks
 * on for empty lanes, so demo mode is no reason to skip her real plan.
 */
export function startDinnerSync(db: DB): void {
  if (process.env.NODE_ENV === 'test') return;
  const email = process.env.ANYLIST_USERNAME;
  const password = process.env.ANYLIST_PASSWORD;
  if (!email || !password) {
    console.log('The meal plan mirror is dormant: no AnyList credentials in the environment');
    return;
  }
  const setBy = planSetter(db);
  if (!setBy) {
    console.log('The meal plan mirror is dormant: no person to credit the mirrored lines to');
    return;
  }
  const client = new AnyList({
    email,
    password,
    // The token cache is durable state: `var/` is the server's own bind mount.
    credentialsFile: join(import.meta.dir, '..', '..', '..', 'var', 'anylist-credentials'),
  });
  const run = async () => {
    try {
      await client.login(false);
      const events = await client.getMealPlanningCalendarEvents();
      const today = houseDayOf(new Date());
      const plan = planDays(events, dinnerWindow(today));
      const outcome = applyMealPlan(db, today, plan, setBy);
      if (outcome.written || outcome.cleared) {
        console.log(`The meal plan mirror wrote ${outcome.written} and cleared ${outcome.cleared} dinner lines`);
      }
    } catch (error) {
      console.error(`The AnyList meal plan mirror failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  void run();
  const handle = setInterval(() => void run(), pollMs());
  (handle as unknown as { unref?: () => void }).unref?.();
}
