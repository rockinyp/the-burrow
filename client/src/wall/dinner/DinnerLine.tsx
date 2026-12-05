/**
 * Tonight's dinner at the foot of the home board's Today card (run ISA
 * wall-kit F10, ISC-92, ISC-93): lane D10's file, inside the
 * Today card's dinner place (home/places.ts, WALL_PLACES.dinner). A day with
 * no meal planned reads the wall's own words (NO_MEAL, dinner.ts), per Tim
 * (2026-12-02) — the line never goes silent while the panel carries it.
 *
 * The approved mockup (beats-1-home.html): the dinner mark, DINNER in spaced
 * gold capitals, then the dish in the card's ink, fitted from 32 px down to 24
 * px on one line and, when it is still too long, set on two lines at 24 px, as
 * the mockup's own fitTitle does and its fullest state shows. The server takes
 * 120 letters at most (DISH_MAX, widened for AnyList's joined days — a meal
 * beside a dessert), which two lines hold, so a real dish is never cut; the
 * ellipsis is only the backstop past two lines. Before 2026-11-22 18:50 the
 * line cut a long dish at one line, which the pixel pass caught against the
 * mockup. The mark is the kit's painted `mark/dinner` for a cream card, drawn
 * by KitPicture in its 50 px box; when the kit holds no such picture the box
 * stays empty, never a glyph. The word DINNER says what the line is, so
 * nothing rests on the picture.
 *
 * The day's cooks from the chore rotation ride beside the dish as their faces
 * (PersonMark), never a typed name — the face is the family's own mark, and
 * the day's face is named for a reader who cannot see it.
 *
 * A day with a dish is a button: one tap opens the recipe sheet (the stage
 * owns it; recipe-open.ts is the seam). A day with no meal stays the plain
 * line it always was — NO_MEAL is never a door.
 */
import { useLayoutEffect, useRef } from 'react';
import type { PanelDinner } from '../../api.ts';
import { KitPicture } from '../kit/KitPicture.tsx';
import type { KitLists } from '../kit/kit.ts';
import { PersonMark } from '../people/PersonMark.tsx';
import { DISH_SIZES, NO_MEAL, dinnerCook, dinnerOn } from './dinner.ts';
import { openRecipeSheet } from './recipe-open.ts';
import './wall-dinner.css';

export const READY: boolean = true;

/** `day` is the header's house day, YYYY-MM-DD; `kit` is the kit's lists, a test's own in a test. */
export type DinnerLineProps = { dinner: PanelDinner[] | undefined; day: string; kit?: KitLists };

/**
 * Steps the dish's type down until it fits its line, measured after layout and again once the fonts are in.
 * A dish too long for one line at the smallest step goes on two lines (`data-lines="2"`, wall-dinner.css).
 */
function useDishFit(dish: React.RefObject<HTMLElement | null>, text: string | null) {
  useLayoutEffect(() => {
    const element = dish.current;
    if (!element) return;
    const fit = () => {
      element.removeAttribute('data-lines');
      for (const size of DISH_SIZES) {
        element.style.fontSize = `${size}px`;
        if (element.scrollWidth <= element.clientWidth + 1) return;
      }
      element.setAttribute('data-lines', '2');
    };
    fit();
    let live = true;
    void document.fonts?.ready.then(() => { if (live) fit(); });
    return () => { live = false; };
  }, [dish, text]);
}

export function DinnerLine({ dinner, day, kit }: DinnerLineProps) {
  const dish = dinnerOn(dinner, day);
  const cook = dinnerCook(dinner, day);
  const ref = useRef<HTMLElement>(null);
  useDishFit(ref, dish);
  if (!Array.isArray(dinner)) return null;
  // The line's one content, in the shape it always had.
  const content = (
    <>
      <span className="wall-dinner-mark" aria-hidden="true"><KitPicture place="mark" name="dinner" on="card" size={50} kit={kit} /></span>
      <span className="wall-dinner-word">Dinner</span>
      {cook?.length ? (
        <span className="wall-dinner-cooks" aria-label={`Cooked by ${cook.map((person) => person.name).join(', ')}`}>
          {cook.map((person) => <span key={person.id} className="wall-dinner-cook"><PersonMark shape="avatar" id={person.id} glyph={person.glyph} /></span>)}
        </span>
      ) : null}
      <b ref={ref} className="wall-dinner-dish" data-none={dish ? undefined : ''}>{dish ?? NO_MEAL}</b>
    </>
  );
  // A dish opens the recipe sheet; no meal planned stays the plain line.
  if (!dish) return <p className="wall-dinner" data-dinner={day}>{content}</p>;
  return (
    <button
      type="button"
      className="wall-dinner"
      data-dinner={day}
      data-dish=""
      aria-label={`Dinner: ${dish}. Tap for the recipe.`}
      onClick={() => openRecipeSheet({ day, dinner })}
    >
      {content}
    </button>
  );
}
