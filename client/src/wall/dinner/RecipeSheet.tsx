/**
 * THE RECIPE SHEET (2026-12-05): the full screen a tap of the dinner line
 * opens, so the day's cook can follow Dana's recipe at the stove. The
 * approved mockup (recipe-sheet-v3, Tim's yes): the dish in the top bar
 * beside Back, the servings in the gold kicker (never the day — the board
 * behind already says it), the day's cooks as faces on the right, a running
 * timer between them, and one cream card — ingredients on the left, steps
 * on the right, tap a step to strike it through.
 *
 * NOTHING HERE SCROLLS (Tim's rule): past RECIPE_STEP_COLUMNS_AT steps the
 * steps lay out in two columns and their spacing tightens, as the school
 * sheet's two columns do; a recipe with no steps shows its ingredients
 * alone. Step check-offs are the page's own session (Tim's call): struck
 * through, remembered until the sheet closes, never written anywhere.
 *
 * A TIMER CHIP rides any step whose words name a duration ("bake for 20
 * minutes", recipe.ts): one tap starts the wall's own local timer
 * (`useTimersStartLocal`), so the header pill, the list, the done card and
 * the ring from Bob's speaker are the machinery the sheet already lives
 * among — the sheet keeps no clock of its own. The running pill between the
 * title and the faces shows the soonest running timer while one runs.
 *
 * The recipe itself is one read of the grocery panel door (`/recipe`), and
 * the wall holds its reload while the sheet is open (the busy hold, touched
 * by every checked step).
 */
import { useEffect, useState } from 'react';
import type { PanelDinner } from '../../api.ts';
import { call } from '../../api.ts';
import { useWallHold } from '../hold.ts';
import { PersonMark } from '../people/PersonMark.tsx';
import { useTimersFront, useTimersStartLocal } from '../timers/Timers.tsx';
import { dinnerCook, dinnerOn } from './dinner.ts';
import { openRecipeSheet } from './recipe-open.ts';
import {
  durationWords,
  ingredientLine,
  recipeKicker,
  RECIPE_STEP_COLUMNS_AT,
  stepDurationSeconds,
  type PanelRecipe,
  type RecipeAnswer,
} from './recipe.ts';
import './wall-recipe.css';

export const RECIPE_SHEET_READY: boolean = true;

/** The sheet's whole state, one place: reading, the sheet's no-recipe words, or a recipe. */
type RecipeState =
  | { kind: 'reading' }
  | { kind: 'none' }
  | { kind: 'recipe'; recipe: PanelRecipe };

export type RecipeSheetProps = {
  /** The day the sheet is for, YYYY-MM-DD (the header's house day). */
  day: string;
  /** The grocery dinner lane, for the dish and the day's cooks. */
  dinner: PanelDinner[] | undefined;
  onClose: () => void;
};

/** The recipe sheet, a layer over the stage (the memories viewer's own place, under Pat and the timers). */
export function RecipeSheet({ day, dinner, onClose }: RecipeSheetProps) {
  const dish = dinnerOn(dinner, day);
  const cook = dinnerCook(dinner, day);
  const [state, setState] = useState<RecipeState>({ kind: 'reading' });
  // A step tapped done: this sheet's own session (in-session check-offs, Tim's decision).
  const [done, setDone] = useState<ReadonlySet<number>>(() => new Set());
  const timers = useTimersFront();
  const startTimer = useTimersStartLocal();
  useWallHold(true, 'recipe sheet', done.size);

  useEffect(() => {
    let live = true;
    void call<RecipeAnswer>(`/api/panel/m/grocery/recipe?day=${encodeURIComponent(day)}`)
      .then((answer) => {
        if (!live) return;
        setState(answer.recipe ? { kind: 'recipe', recipe: answer.recipe } : { kind: 'none' });
      })
      .catch(() => {
        if (live) setState({ kind: 'none' });
      });
    return () => {
      live = false;
    };
  }, [day]);

  const recipe = state.kind === 'recipe' ? state.recipe : null;
  const steps = recipe?.steps ?? [];
  const ingredients = recipe?.ingredients ?? [];
  const twoColumns = steps.length >= RECIPE_STEP_COLUMNS_AT;
  const running = timers.running[0] ?? null;

  if (!dish) return null; // a day with no dinner never opens the sheet

  const toggle = (index: number) => {
    setDone((current) => {
      const next = new Set(current);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  };

  const chip = (index: number, text: string) => {
    const seconds = stepDurationSeconds(text);
    if (!seconds) return null;
    const ask = () => startTimer({ seconds, name: dish ? dish.slice(0, 80) : null });
    return (
      <button type="button" className="wall-recipe-chip" data-recipe="chip"
        aria-label={`Start a ${durationWords(seconds)} timer`} onClick={ask}>
        <i className="wall-recipe-chip-clock" aria-hidden="true" />
        {`Start a ${durationWords(seconds)} timer`}
      </button>
    );
  };

  return (
    <div className="wall-recipe" data-recipe="sheet" role="dialog" aria-modal="true" aria-label={`${dish}: the recipe`}>
      <div className="wall-recipe-top">
        <button type="button" className="wall-recipe-back" data-recipe="back" onClick={onClose}>
          ‹ Back to tonight
        </button>
        <div className="wall-recipe-title">
          <div className="wall-recipe-kicker">{recipeKicker(recipe)}</div>
          <h1 className="wall-recipe-dish">{recipe?.name || dish}</h1>
        </div>
        {running ? (
          <span className="wall-recipe-running" data-recipe="running">
            <i className="wall-recipe-chip-clock" aria-hidden="true" />
            {`${running.short} · ${running.clock}`}
          </span>
        ) : null}
        {cook?.length ? (
          <span className="wall-recipe-cooks" aria-label={`Cooked by ${cook.map((person) => person.name).join(', ')}`}>
            {cook.map((person) => (
              <span key={person.id} className="wall-recipe-cook">
                <PersonMark shape="avatar" id={person.id} glyph={person.glyph} />
              </span>
            ))}
          </span>
        ) : null}
      </div>
      <div className="wall-recipe-card" data-recipe="card">
        {state.kind === 'reading' ? (
          <p className="wall-recipe-wait" data-recipe="reading">Fetching the recipe…</p>
        ) : state.kind === 'none' ? (
          <p className="wall-recipe-wait" data-recipe="none">No recipe card for tonight’s dinner — it’s just the dish on the line.</p>
        ) : (
          <>
            <div className="wall-recipe-col" data-recipe="ingredients">
              <div className="wall-recipe-label">Ingredients</div>
              {ingredients.length ? (
                <ul className="wall-recipe-ings">
                  {ingredients.map((ingredient, index) => {
                    const line = ingredientLine(ingredient);
                    return (
                      <li key={index} className="wall-recipe-ing">
                        <i className="wall-recipe-ing-dot" aria-hidden="true" />
                        {line.quantity ? <span className="wall-recipe-ing-qty">{line.quantity}</span> : null}
                        <span className="wall-recipe-ing-name">{line.name}</span>
                        {line.note ? <span className="wall-recipe-ing-note">{line.note}</span> : null}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="wall-recipe-wait">No ingredients written for this one.</p>
              )}
            </div>
            <div className="wall-recipe-col" data-recipe="steps" data-two={twoColumns ? '' : undefined}>
              <div className="wall-recipe-label">Steps</div>
              {steps.length ? (
                <ol className="wall-recipe-steps">
                  {steps.map((text, index) => (
                    // The whole step row is the target (≥64px tall), one tap to strike it through, one more to take it back.
                    <li key={index} className="wall-recipe-step" data-done={done.has(index) ? '' : undefined}>
                      <button type="button" className="wall-recipe-step-tap"
                        aria-label={`Step ${index + 1}${done.has(index) ? ', done' : ''}: ${text}. Tap to ${done.has(index) ? 'take it back' : 'mark it done'}.`}
                        aria-pressed={done.has(index)} onClick={() => toggle(index)}>
                        <i className="wall-recipe-step-num" aria-hidden="true">{index + 1}</i>
                        <span className="wall-recipe-step-text">{text}</span>
                      </button>
                      {chip(index, text)}
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="wall-recipe-wait">No written steps — the ingredients are the whole recipe.</p>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** The one call the dinner line and the front page share: open the sheet on a day. */
export function recipeSheetOpener(day: () => string, dinner: () => PanelDinner[] | undefined): () => void {
  return () => openRecipeSheet({ day: day(), dinner: dinner() });
}
