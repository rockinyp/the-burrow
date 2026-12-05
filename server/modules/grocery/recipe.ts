/**
 * THE RECIPE BEHIND A DINNER LINE (the wall's recipe sheet, 2026-12-05).
 *
 * Dana's meal plan (anylist.ts) names a day's dinner; the sheet the wall
 * opens on a tap of the dinner line reads the RECIPE behind that line here —
 * one read, on demand, never a table, never a sync lane. The sheet holds
 * nothing on the server: its step check-offs are the page's own session
 * (Tim's decision), so this file is a read and nothing else.
 *
 * WHAT IT ANSWERS. The grocery panel door's `/recipe` answers
 * `{ recipe: … | null }` for one day inside the dinner window. A placed event
 * (its date exactly that day's UTC midnight — the mirror's own rule,
 * `isPlaced`) whose recipe the account still carries answers the recipe's
 * name, servings, prep and cook times, its ingredients (quantity, name and
 * note each their own field) and its preparation steps, verbatim. A day with
 * no placed recipe — a free-text dinner, a day no recipe was named for, no
 * credentials at all, or a failed read — answers null, and the sheet says so
 * in its own words; a failed read is never cached.
 *
 * THE CLIENT is the same unofficial `anylist` package the mirror uses, held
 * in one module-lazy instance so the sheet's read and the mirror's poll
 * share the token cache (var/anylist-credentials). Credentials are read
 * from the environment and never printed. Under `bun test`
 * (NODE_ENV === 'test') or without credentials the answer is always null:
 * the wall shows its no-recipe words, never a hang or a login attempt.
 *
 * One read per five minutes per day is remembered, so a family tapping the
 * line one after another costs AnyList nothing.
 */
import { join } from 'node:path';
import AnyList from 'anylist';
import { isPlaced } from './anylist.ts';

/** One ingredient as the sheet draws it: each part its own field, never glued. */
export type RecipeIngredient = { quantity: string | null; name: string | null; note: string | null };

/** A recipe as the sheet draws it, verbatim from AnyList. */
export type RecipeView = {
  name: string;
  servings: string | null;
  prepMinutes: number | null;
  cookMinutes: number | null;
  ingredients: RecipeIngredient[];
  steps: string[];
};

/** How long one day's read is remembered: five minutes. */
const RECIPE_TTL_MS = 5 * 60 * 1000;

/** A day is YYYY-MM-DD and nothing else. */
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The least of a recipe the mapping reads (the package's own shape, narrowed). */
type AnyListRecipe = {
  identifier: string;
  name?: string | null;
  servings?: string | null;
  prepTime?: number | null;
  cookTime?: number | null;
  preparationSteps?: string[] | null;
  ingredients?: { name?: string | null; quantity?: string | null; note?: string | null }[] | null;
};

let client: AnyList | null = null;
let loggingIn: Promise<void> | null = null;

/** The one client, logged in once; null when this box cannot (a test, no credentials). */
async function theClient(): Promise<AnyList | null> {
  if (process.env.NODE_ENV === 'test') return null;
  const email = process.env.ANYLIST_USERNAME;
  const password = process.env.ANYLIST_PASSWORD;
  if (!email || !password) return null;
  if (!client) {
    client = new AnyList({
      email,
      password,
      // The token cache is durable state: `var/` is the server's own bind mount, the mirror's own path.
      credentialsFile: join(import.meta.dir, '..', '..', '..', 'var', 'anylist-credentials'),
    });
  }
  if (!loggingIn) {
    loggingIn = client.login(false).catch((error: unknown) => {
      loggingIn = null; // a failed login is tried again on the next read, never held
      throw error;
    });
  }
  await loggingIn;
  return client;
}

/** The recipe as the sheet draws it; every field narrowed, nothing carried untyped. */
function recipeView(recipe: AnyListRecipe): RecipeView {
  const word = (value: string | null | undefined): string | null =>
    typeof value === 'string' && value.trim() ? value.trim() : null;
  const minutes = (value: number | null | undefined): number | null =>
    typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
  return {
    name: word(recipe.name) ?? '',
    servings: word(recipe.servings),
    prepMinutes: minutes(recipe.prepTime),
    cookMinutes: minutes(recipe.cookTime),
    ingredients: (recipe.ingredients ?? []).map((ingredient) => ({
      quantity: word(ingredient.quantity),
      name: word(ingredient.name),
      note: word(ingredient.note),
    })),
    steps: (recipe.preparationSteps ?? []).filter((step): step is string => typeof step === 'string' && step.trim() !== ''),
  };
}

let cache: { day: string; at: number; recipe: RecipeView | null } | null = null;

/**
 * The recipe placed on a day, or null when there is none this box can read.
 * A malformed day, a free-text dinner, a failed read and a box with no
 * credentials all answer null the same way, so the sheet draws one state.
 */
export async function recipeForDay(day: string): Promise<RecipeView | null> {
  if (!DAY.test(day)) return null;
  const at = Date.now();
  if (cache && cache.day === day && at - cache.at < RECIPE_TTL_MS) return cache.recipe;
  let recipe: RecipeView | null = null;
  try {
    const anylist = await theClient();
    if (anylist) {
      const events = await anylist.getMealPlanningCalendarEvents();
      // The mirror's own rule (anylist.ts): only a day's exact UTC midnight is a meal Dana placed on that day.
      const placed = events
        .filter((event) => event.date instanceof Date && isPlaced(event.date) && event.date.toISOString().slice(0, 10) === day);
      const recipeId = placed.find((event) => typeof event.recipeId === 'string' && event.recipeId)?.recipeId ?? null;
      if (recipeId) {
        const recipes = (await anylist.getRecipes()) as AnyListRecipe[];
        const found = recipes.find((r) => r && r.identifier === recipeId);
        if (found) recipe = recipeView(found);
      }
    }
  } catch (error) {
    console.error(`The recipe sheet's read of AnyList failed: ${error instanceof Error ? error.message : String(error)}`);
    return null; // a failed read is never cached
  }
  cache = { day, at, recipe };
  return recipe;
}
