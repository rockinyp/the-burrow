/**
 * Dinner on the wall (run ISA wall-kit F10, ISC-92, ISC-93):
 * the pure rules lane D10's components draw from, and lanes C (the Week page)
 * and F (the front page) may import.
 *
 * The grocery block's `dinner` carries today and the next seven days, every
 * day with its line or none and the day's cooks from the chore rotation; the
 * wall's one day rule (`todaysPanel`) has already withheld the field from a
 * panel held from another house day, so a line is looked up by the day it is
 * for and never carried from one day to the next. A day with no meal reads
 * NO_MEAL — the wall's own words, never silence.
 */
import type { PanelDinner } from '../../api.ts';

/** A day with no dinner planned: Tim's own words (2026-12-02). A day with several entries lists both — a meal beside a dessert. */
export const NO_MEAL = 'No dinner planned for tonight.';

/** The day's dinner line, or null when that day has none: a day with no dinner says NO_MEAL on the tonight cards. */
export function dinnerOn(dinner: readonly PanelDinner[] | null | undefined, day: string): string | null {
  if (!Array.isArray(dinner)) return null;
  const line = dinner.find((entry) => entry && entry.day === day)?.dish;
  return typeof line === 'string' && line.trim() ? line.trim() : null;
}

/** The day's cooks from the chore rotation, as the panel names them, or none. */
export function dinnerCook(dinner: readonly PanelDinner[] | null | undefined, day: string): PanelDinner['cook'] {
  if (!Array.isArray(dinner)) return undefined;
  const cook = dinner.find((entry) => entry && entry.day === day)?.cook;
  return cook && cook.length ? cook : undefined;
}

/**
 * The type sizes the home board's dinner steps through until the dish fits its
 * line, largest first (the approved mockup's 32 down to 24); a dish too long
 * even at 24 ends in an ellipsis.
 */
export const DISH_SIZES = [32, 30, 28, 26, 24] as const;
