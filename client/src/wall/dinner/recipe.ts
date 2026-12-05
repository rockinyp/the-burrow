/**
 * The recipe sheet's pure rules (2026-12-05, Tim's decisions): what a
 * recipe's JSON is on the wall, which steps carry a timer chip, and how the
 * sheet's words are built. DOM-free, so tests drive everything directly.
 *
 * THE SHEET ITSELF holds only session state: a step tapped done is drawn
 * struck through and remembered until the sheet closes (in-session
 * check-offs, Tim's call), and a timer chip starts the wall's own local
 * timer (`useTimersStartLocal`), which lives in the timers' machinery — the
 * header pill, the list, the done card, the ring from Bob's speaker — never
 * in the sheet.
 */

/** A recipe as the grocery panel door answers it (`/api/panel/m/grocery/recipe?day=`). */
export type PanelRecipe = {
  name: string;
  servings: string | null;
  prepMinutes: number | null;
  cookMinutes: number | null;
  ingredients: { quantity: string | null; name: string | null; note: string | null }[];
  steps: string[];
};

/** A day's answer from the recipe door: null means the sheet's own no-recipe words. */
export type RecipeAnswer = { recipe: PanelRecipe | null };

/**
 * From this many steps on, the steps lay out in two columns (the no-scroll
 * rule, Tim's: never a scrollbar on the wall). The recipe sheet's stress
 * test held twelve two-line steps; six and under read better in one column.
 */
export const RECIPE_STEP_COLUMNS_AT = 7;

/** A step's timer runs at least half a minute and at most a day, or it has no chip. */
const RECIPE_MIN_SECONDS = 30;
const RECIPE_MAX_SECONDS = 24 * 60 * 60;

/** A duration in a step's words: "20 minutes", "1½ hours", "10-15 minutes". */
const DURATION = /(\d+(?:\s*(?:[-–—]|\bto\b)\s*\d+)?)\s*(minutes?|mins?|hours?|hrs?)\b/i;

/**
 * The seconds a step's timer chip would run, or null when its words name no
 * duration. A range ("10-15 minutes") runs its lower bound: a kid's timer
 * should never be the reason dinner burns. Whole-hour words run the hour.
 */
export function stepDurationSeconds(text: string): number | null {
  const match = DURATION.exec(text);
  if (!match) return null;
  const first = Number((match[1]!.trim().match(/\d+/) ?? [NaN])[0]);
  if (!Number.isFinite(first) || first <= 0) return null;
  const hours = /^h/i.test(match[2]!);
  const seconds = hours ? first * 60 * 60 : first * 60;
  return seconds >= RECIPE_MIN_SECONDS && seconds <= RECIPE_MAX_SECONDS ? seconds : null;
}

/** The chip's words for a length: "20-minute", "1-hour", "45-minute". */
export function durationWords(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  return minutes % 60 === 0 ? `${minutes / 60}-hour` : `${minutes}-minute`;
}

/** The kicker above the dish: the servings when the recipe carries them, then the sheet's one instruction. */
export function recipeKicker(recipe: PanelRecipe | null): string {
  const serves = recipe?.servings ? `Serves ${recipe.servings} · ` : '';
  return `${serves}Tap a step when it’s done`;
}

/** One ingredient as the sheet draws it: the quantity first when there is one, the name, then the note quieter. */
export function ingredientLine(ingredient: { quantity: string | null; name: string | null; note: string | null }): {
  quantity: string | null;
  name: string;
  note: string | null;
} {
  return {
    quantity: ingredient.quantity,
    name: ingredient.name ?? '',
    note: ingredient.note,
  };
}
