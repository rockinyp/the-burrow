/**
 * OPEN THE RECIPE SHEET: the dinner line on the home board's Today card and
 * the supper item on the front page both open the same full-screen sheet,
 * and neither knows where the sheet lives — the stage (WallPage.tsx) owns
 * it. This is the one seam between them: `openRecipeSheet` fires, the stage
 * subscribes, and there is nothing else in either direction. Pure and
 * DOM-free, so a test drives it directly (the feed bridge's own pattern).
 */
import type { PanelDinner } from '../../api.ts';

/** What the sheet opens on: the day it is for, and the dinner lane it reads. */
export type RecipeSheetOpen = { day: string; dinner: PanelDinner[] | undefined };

type Listener = (open: RecipeSheetOpen) => void;
const listeners = new Set<Listener>();

/** Ask the stage to open the recipe sheet on a day. */
export function openRecipeSheet(open: RecipeSheetOpen): void {
  for (const listen of [...listeners]) listen(open);
}

/** The stage's one subscription; returns the call that stops listening. */
export function subscribeRecipeSheet(listen: Listener): () => void {
  listeners.add(listen);
  return () => {
    listeners.delete(listen);
  };
}
